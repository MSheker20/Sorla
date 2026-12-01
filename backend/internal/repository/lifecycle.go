package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
)

// Bu dosya yarışma yaşam döngüsü (readiness, durum geçişi, kopyalama) sorgularıdır (PC §3.3, §8.3).
// İş kuralı içermez.

// Toplu okuma üst sınırları: etap ≤ 10, soru ≤ 200/etap, şık ≤ 6/soru, grup ≤ 40, etap-grup ≤ 40×10.
const (
	maxCompetitionQuestions  = 10 * 200
	maxCompetitionOptions    = maxCompetitionQuestions * 6
	maxCompetitionStageTeams = 40 * 10
)

// CountSessionsByCompetition yarışmanın tüm oturumlarını (durumdan bağımsız) sayar.
func (r *Repo) CountSessionsByCompetition(competitionID uuid.UUID) (int64, error) {
	var n int64
	if err := r.db.Model(&models.GameSession{}).Where("competition_id = ?", competitionID).Count(&n).Error; err != nil {
		return 0, fmt.Errorf("count sessions by competition: %w", err)
	}
	return n, nil
}

// ListQuestionsByCompetition yarışmanın tüm sorularını (etap konumu, soru konumu) sırasıyla döner.
func (r *Repo) ListQuestionsByCompetition(competitionID uuid.UUID) ([]models.Question, error) {
	var out []models.Question
	err := r.db.Joins("JOIN stages s ON s.id = questions.stage_id").Where("s.competition_id = ?", competitionID).
		Order("s.position, questions.position").Limit(maxCompetitionQuestions).Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list questions by competition: %w", err)
	}
	return out, nil
}

// ListOptionsByCompetition yarışmanın tüm şıklarını (soru, konum) sırasıyla döner.
func (r *Repo) ListOptionsByCompetition(competitionID uuid.UUID) ([]models.Option, error) {
	var out []models.Option
	err := r.db.Joins("JOIN questions q ON q.id = options.question_id JOIN stages s ON s.id = q.stage_id").
		Where("s.competition_id = ?", competitionID).Order("options.question_id, options.position").
		Limit(maxCompetitionOptions).Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list options by competition: %w", err)
	}
	return out, nil
}

// ListStageTeamsByCompetition yarışmanın tüm etap-grup kayıtlarını (etap, konum) sırasıyla döner.
func (r *Repo) ListStageTeamsByCompetition(competitionID uuid.UUID) ([]models.StageTeam, error) {
	var out []models.StageTeam
	err := r.db.Joins("JOIN stages s ON s.id = stage_teams.stage_id").Where("s.competition_id = ?", competitionID).
		Order("stage_teams.stage_id, stage_teams.position").Limit(maxCompetitionStageTeams).Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list stage teams by competition: %w", err)
	}
	return out, nil
}

// CreateStages etapları yazar.
func (r *Repo) CreateStages(rows []models.Stage) error { return createAll(r, rows) }

// CreateTeams grupları yazar (join_code çakışması IsUniqueViolation ile ayırt edilir).
func (r *Repo) CreateTeams(rows []models.Team) error { return createAll(r, rows) }

// CreateQuestions soruları yazar.
func (r *Repo) CreateQuestions(rows []models.Question) error { return createAll(r, rows) }

// CreateOptions şıkları yazar.
func (r *Repo) CreateOptions(rows []models.Option) error { return createAll(r, rows) }

func createAll[T any](r *Repo, rows []T) error {
	if len(rows) == 0 {
		return nil
	}
	if err := r.db.CreateInBatches(&rows, 500).Error; err != nil {
		return fmt.Errorf("create rows: %w", err)
	}
	return nil
}

// TouchCompetitionContent içerik değişince updated_at'i ilerletir ve `ready` yarışmayı `draft`'a
// düşürür (PC §3.3: içerik değişince readiness yeniden sağlanmalı). Yarışmanın yeni durumunu döner.
func (r *Repo) TouchCompetitionContent(id uuid.UUID, now time.Time) (string, error) {
	var status string
	err := r.db.Raw(`UPDATE competitions SET updated_at = ?, status = CASE WHEN status = 'ready' THEN 'draft' ELSE status END WHERE id = ? RETURNING status`,
		now, id).Scan(&status).Error
	if err != nil {
		return "", fmt.Errorf("touch competition content: %w", err)
	}
	return status, nil
}
