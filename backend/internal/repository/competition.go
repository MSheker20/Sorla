package repository

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// StageNames etap adlarıdır (sırayla); adı boş etapta quiz başlığı durur.
type StageNames []models.LocalizedText

// Scan jsonb_agg sonucunu okur.
func (n *StageNames) Scan(src any) error {
	var b []byte
	switch v := src.(type) {
	case []byte:
		b = v
	case string:
		b = []byte(v)
	default:
		return fmt.Errorf("stage names scan: unsupported type %T", src)
	}
	return json.Unmarshal(b, n)
}

type CompetitionRow struct {
	models.Competition `gorm:"embedded"`
	StageCount         int
	StageNames         StageNames `gorm:"type:jsonb"`
	OpenGameID         *uuid.UUID
	LastPlayedAt       *time.Time
}

const competitionSelect = `competitions.*,
 (SELECT count(*) FROM competition_stages WHERE competition_id = competitions.id) AS stage_count,
 (SELECT coalesce(jsonb_agg(coalesce(s.title, q.title) ORDER BY s.position), '[]') FROM competition_stages s JOIN quizzes q ON q.id = s.quiz_id WHERE s.competition_id = competitions.id) AS stage_names,
 (SELECT id FROM games WHERE competition_id = competitions.id AND status = 'open' AND NOT is_demo) AS open_game_id,
 (SELECT max(started_at) FROM games WHERE competition_id = competitions.id AND NOT is_demo) AS last_played_at`

func (r *Repo) ListCompetitions(owner uuid.UUID, search string, at *time.Time, id *uuid.UUID, limit int) ([]CompetitionRow, error) {
	q := r.db.Model(&models.Competition{}).Select(competitionSelect).Where("owner_id = ?", owner)
	if search != "" {
		like := "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(search) + "%"
		q = q.Where("EXISTS (SELECT 1 FROM jsonb_each_text(competitions.title) t WHERE t.value ILIKE ?)", like)
	}
	if at != nil && id != nil {
		q = q.Where("updated_at < ? OR (updated_at = ? AND id > ?)", *at, *at, *id)
	}
	var rows []CompetitionRow
	if err := q.Order("updated_at DESC, id").Limit(limit).Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("list competitions: %w", err)
	}
	return rows, nil
}

func (r *Repo) FindCompetition(id uuid.UUID) (*CompetitionRow, error) {
	var row CompetitionRow
	if err := r.db.Model(&models.Competition{}).Select(competitionSelect).Where("id = ?", id).Take(&row).Error; err != nil {
		return nil, notFound(err)
	}
	return &row, nil
}

func (r *Repo) LockCompetition(id uuid.UUID) (*models.Competition, error) {
	var c models.Competition
	if err := r.db.Clauses(clause.Locking{Strength: "NO KEY UPDATE"}).Where("id = ?", id).Take(&c).Error; err != nil {
		return nil, notFound(err)
	}
	return &c, nil
}

func (r *Repo) CreateCompetition(c *models.Competition) error { return r.db.Create(c).Error }

func (r *Repo) UpdateCompetition(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.Competition{}).Where("id = ?", id).Updates(fields).Error
}

func (r *Repo) PurgeCompetition(id uuid.UUID) error {
	if err := r.purgeGames("competition_id = ?", id); err != nil {
		return err
	}
	return r.db.Where("id = ?", id).Delete(&models.Competition{}).Error
}

func (r *Repo) CompetitionStages(id uuid.UUID) ([]models.CompetitionStage, error) {
	var rows []models.CompetitionStage
	if err := r.db.Where("competition_id = ?", id).Order("position").Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("list competition stages: %w", err)
	}
	return rows, nil
}

func (r *Repo) ReplaceCompetitionStages(id uuid.UUID, stages []models.CompetitionStage, now time.Time) error {
	if err := r.db.Where("competition_id = ?", id).Delete(&models.CompetitionStage{}).Error; err != nil {
		return err
	}
	if err := CreateRows(r, stages); err != nil {
		return err
	}
	return r.UpdateCompetition(id, map[string]any{"updated_at": now})
}

// Quiz düzenleme ve silme işlemlerine karşı sabit sırada kilitle.
func (r *Repo) LockOwnedQuizzes(owner uuid.UUID, ids []uuid.UUID) ([]uuid.UUID, error) {
	var found []uuid.UUID
	err := r.db.Model(&models.Quiz{}).Clauses(clause.Locking{Strength: "SHARE"}).Where("owner_id = ? AND id IN ? AND NOT is_demo", owner, ids).Order("id").Pluck("id", &found).Error
	return found, err
}

func (r *Repo) QuizQuestionCounts(ids []uuid.UUID) (map[uuid.UUID]int, error) {
	var rows []struct {
		QuizID uuid.UUID
		Total  int
	}
	if err := r.db.Model(&models.Question{}).Select("quiz_id, count(*) AS total").Where("quiz_id IN ?", ids).Group("quiz_id").Scan(&rows).Error; err != nil {
		return nil, err
	}
	counts := make(map[uuid.UUID]int, len(rows))
	for _, row := range rows {
		counts[row.QuizID] = row.Total
	}
	return counts, nil
}

type CompetitionRef struct {
	ID    uuid.UUID            `json:"id"`
	Title models.LocalizedText `gorm:"type:jsonb" json:"title"`
}

func (r *Repo) CompetitionsUsingQuiz(owner, id uuid.UUID) ([]CompetitionRef, error) {
	var refs []CompetitionRef
	err := r.db.Model(&models.Competition{}).Select("id, title").Where("owner_id = ?", owner).
		Where("tiebreak_quiz_id = ? OR id IN (SELECT competition_id FROM competition_stages WHERE quiz_id = ?)", id, id).
		Order("updated_at DESC, id").Scan(&refs).Error
	return refs, err
}

func (r *Repo) TouchCompetition(id uuid.UUID, now time.Time) error {
	return r.UpdateCompetition(id, map[string]any{"updated_at": now})
}

// FindOpenGameOfCompetition yarışmanın açık oyununu döner (canlı demo sayılmaz).
func (r *Repo) FindOpenGameOfCompetition(id uuid.UUID) (*models.Game, error) {
	var game models.Game
	if err := r.db.Where("competition_id = ? AND status = ? AND NOT is_demo", id, models.GameOpen).Take(&game).Error; err != nil {
		return nil, notFound(err)
	}
	return &game, nil
}

// ListJoinableGames grup kartının geçtiği açık oyunlardır: önce gerçek oyun, sonra canlı demo.
func (r *Repo) ListJoinableGames(competitionID uuid.UUID) ([]models.Game, error) {
	var games []models.Game
	err := r.db.Where("competition_id = ? AND status = ?", competitionID, models.GameOpen).Order("is_demo, started_at DESC").Find(&games).Error
	return games, err
}

// StageQuizzes açılışta tüm kaynakları tek sorguda, sabit sırada kilitler.
func (r *Repo) StageQuizzes(owner uuid.UUID, ids []uuid.UUID, lock bool) ([]models.Quiz, error) {
	var rows []models.Quiz
	query := r.db.Where("owner_id = ? AND id IN ?", owner, ids).Order("id")
	if lock {
		query = query.Clauses(clause.Locking{Strength: "NO KEY UPDATE"})
	}
	if err := query.Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("load stage quizzes: %w", err)
	}
	return rows, nil
}

func (r *Repo) StageContent(ids []uuid.UUID) ([]models.Question, []models.QuizSlide, error) {
	var questions []models.Question
	var slides []models.QuizSlide
	if err := r.db.Where("quiz_id IN ?", ids).Order("quiz_id, position").Find(&questions).Error; err != nil {
		return nil, nil, fmt.Errorf("load stage questions: %w", err)
	}
	if err := r.db.Where("quiz_id IN ?", ids).Order("quiz_id, position, created_at, id").Find(&slides).Error; err != nil {
		return nil, nil, fmt.Errorf("load stage slides: %w", err)
	}
	return questions, slides, nil
}
