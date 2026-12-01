package repository

import (
	"fmt"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// Bu dosya stüdyo içerik CRUD'unun sorgularıdır (PC §8.3–§8.5). İş kuralı içermez.

// ---- yarışma

// CompetitionListRow liste satırıdır: yarışma + etap/grup sayıları.
type CompetitionListRow struct {
	models.Competition `gorm:"embedded"`
	StageCount         int
	TeamCount          int
}

// ListCompetitions yarışmaları updated_at DESC, id DESC sırasıyla döner. afterTime/afterID verilirse
// o (updated_at, id) çiftinden sonraki satırlar gelir (imleç).
func (r *Repo) ListCompetitions(status string, afterTime *time.Time, afterID *uuid.UUID, limit int) ([]CompetitionListRow, error) {
	q := r.db.Model(&models.Competition{}).Select(`competitions.*,
(SELECT count(*) FROM stages s WHERE s.competition_id = competitions.id) AS stage_count,
(SELECT count(*) FROM teams t WHERE t.competition_id = competitions.id) AS team_count`)
	if status != "" {
		q = q.Where("competitions.status = ?", status)
	}
	if afterTime != nil && afterID != nil {
		q = q.Where("(competitions.updated_at, competitions.id) < (?, ?)", *afterTime, *afterID)
	}
	var out []CompetitionListRow
	if err := q.Order("competitions.updated_at DESC, competitions.id DESC").Limit(limit).Scan(&out).Error; err != nil {
		return nil, fmt.Errorf("list competitions: %w", err)
	}
	return out, nil
}

// CreateCompetition yarışmayı yazar.
func (r *Repo) CreateCompetition(c *models.Competition) error { return r.db.Create(c).Error }

// TouchCompetition içerik değişince updated_at'i ilerletir (liste sırası).
func (r *Repo) TouchCompetition(id uuid.UUID, now time.Time) error {
	return r.db.Model(&models.Competition{}).Where("id = ?", id).Update("updated_at", now).Error
}

// ThemeExists tema kaydı var mı.
func (r *Repo) ThemeExists(id uuid.UUID) (bool, error) {
	var n int64
	if err := r.db.Model(&models.Theme{}).Where("id = ?", id).Count(&n).Error; err != nil {
		return false, fmt.Errorf("theme exists: %w", err)
	}
	return n > 0, nil
}

// MissingDefaultCount varsayılan dilde zorunlu metni boş olan kayıtların sayısıdır
// (yarışma başlığı, etap başlığı, grup adı, soru metni, şık metni; PC §3.1).
func (r *Repo) MissingDefaultCount(competitionID uuid.UUID, locale string) (int, error) {
	var n int
	err := r.db.Raw(`SELECT
 (SELECT count(*) FROM competitions c WHERE c.id = ? AND coalesce(btrim(c.title ->> ?::text), '') = '')
+(SELECT count(*) FROM stages s WHERE s.competition_id = ? AND coalesce(btrim(s.title ->> ?::text), '') = '')
+(SELECT count(*) FROM teams t WHERE t.competition_id = ? AND coalesce(btrim(t.name ->> ?::text), '') = '')
+(SELECT count(*) FROM questions q JOIN stages s ON s.id = q.stage_id
    WHERE s.competition_id = ? AND coalesce(btrim(q.text ->> ?::text), '') = '')
+(SELECT count(*) FROM options o JOIN questions q ON q.id = o.question_id JOIN stages s ON s.id = q.stage_id
    WHERE s.competition_id = ? AND coalesce(btrim(o.text ->> ?::text), '') = '')`,
		competitionID, locale, competitionID, locale, competitionID, locale, competitionID, locale, competitionID, locale).Scan(&n).Error
	if err != nil {
		return 0, fmt.Errorf("missing default count: %w", err)
	}
	return n, nil
}

// ---- medya

// MediaKinds medya kimliklerinin türlerini döner; var olmayan kimlikler haritada yoktur.
func (r *Repo) MediaKinds(ids []uuid.UUID) (map[uuid.UUID]string, error) {
	out := map[uuid.UUID]string{}
	if len(ids) == 0 {
		return out, nil
	}
	var rows []struct {
		ID   uuid.UUID
		Kind string
	}
	if err := r.db.Model(&models.MediaAsset{}).Select("id, kind").Where("id IN ?", ids).Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("media kinds: %w", err)
	}
	for _, row := range rows {
		out[row.ID] = row.Kind
	}
	return out, nil
}

// ---- etap

// StageListRow etap + soru/grup sayılarıdır.
type StageListRow struct {
	models.Stage  `gorm:"embedded"`
	QuestionCount int
	TeamCount     int
}

// ListStagesWithCounts yarışmanın etaplarını konum sırasıyla sayılarla döner.
func (r *Repo) ListStagesWithCounts(competitionID uuid.UUID) ([]StageListRow, error) {
	var out []StageListRow
	err := r.db.Model(&models.Stage{}).Select(`stages.*,
(SELECT count(*) FROM questions q WHERE q.stage_id = stages.id) AS question_count,
(SELECT count(*) FROM stage_teams st WHERE st.stage_id = stages.id) AS team_count`).
		Where("stages.competition_id = ?", competitionID).Order("stages.position").Limit(100).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list stages: %w", err)
	}
	return out, nil
}

// CreateStage etabı yazar.
func (r *Repo) CreateStage(s *models.Stage) error { return r.db.Create(s).Error }

// DeleteStage etabı siler (sorular, şıklar ve etap grupları CASCADE).
func (r *Repo) DeleteStage(id uuid.UUID) error {
	return r.db.Where("id = ?", id).Delete(&models.Stage{}).Error
}

// CountSessionsByStage etabın tüm oturumlarını (durumdan bağımsız) sayar.
func (r *Repo) CountSessionsByStage(stageID uuid.UUID) (int64, error) {
	var n int64
	err := r.db.Model(&models.GameSession{}).Where("stage_id = ?", stageID).Count(&n).Error
	return n, err
}

// FindOpenSessionOfStage etabın açık (finished/aborted olmayan) oturumunu döner.
func (r *Repo) FindOpenSessionOfStage(stageID uuid.UUID) (*models.GameSession, error) {
	var s models.GameSession
	err := r.db.Where("stage_id = ? AND status NOT IN ('finished','aborted')", stageID).Take(&s).Error
	if err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// SetStagePositions etapların konumlarını ids sırasına göre yazar (0'dan). Benzersiz indeksin
// ara durumda çakışmaması için önce hepsi negatife alınır.
func (r *Repo) SetStagePositions(competitionID uuid.UUID, ids []uuid.UUID) error {
	if err := r.db.Exec(`UPDATE stages SET position = -position - 1 WHERE competition_id = ?`, competitionID).Error; err != nil {
		return fmt.Errorf("stage positions phase 1: %w", err)
	}
	return r.writePositions("stages", ids)
}

// ---- grup

// CreateTeam grubu yazar (join_code çakışması IsUniqueViolation ile ayırt edilir).
func (r *Repo) CreateTeam(t *models.Team) error { return r.db.Create(t).Error }

// CountTeams yarışmadaki grup sayısını döner.
func (r *Repo) CountTeams(competitionID uuid.UUID) (int64, error) {
	var n int64
	err := r.db.Model(&models.Team{}).Where("competition_id = ?", competitionID).Count(&n).Error
	return n, err
}

// DeleteTeam grubu siler (etap kayıtları ve cihazlar CASCADE).
func (r *Repo) DeleteTeam(id uuid.UUID) error {
	return r.db.Where("id = ?", id).Delete(&models.Team{}).Error
}

// TeamHistoryCount grubun cevap ve puan olayı kayıtlarının toplamını döner.
func (r *Repo) TeamHistoryCount(teamID uuid.UUID) (int64, error) {
	var n int64
	err := r.db.Raw(`SELECT (SELECT count(*) FROM answers WHERE team_id = ?) + (SELECT count(*) FROM score_events WHERE team_id = ?)`,
		teamID, teamID).Scan(&n).Error
	return n, err
}

// ListTeamStageTeams grubun tüm etap kayıtlarını döner.
func (r *Repo) ListTeamStageTeams(teamID uuid.UUID) ([]models.StageTeam, error) {
	var out []models.StageTeam
	if err := r.db.Where("team_id = ?", teamID).Order("stage_id").Limit(100).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list team stage teams: %w", err)
	}
	return out, nil
}

// LockStages etap satırlarını kimlik sırasıyla FOR UPDATE kilitler (ölü kilit önlemi).
func (r *Repo) LockStages(ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	var locked []uuid.UUID
	err := r.db.Model(&models.Stage{}).Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("id IN ?", ids).Order("id").Pluck("id", &locked).Error
	if err != nil {
		return fmt.Errorf("lock stages: %w", err)
	}
	return nil
}

// ReplaceStageTeamPositions verilen etap kayıtlarını (stIDs[i] → positions[i]) yeni konumlara yazar.
// Verilmeyen satırların (ör. withdrawn) konumları korunur; çağıran çakışmayan konumlar seçer.
func (r *Repo) ReplaceStageTeamPositions(stageID uuid.UUID, stIDs []uuid.UUID, positions []int16) error {
	if len(stIDs) == 0 {
		return nil
	}
	if err := r.db.Exec(`UPDATE stage_teams SET position = -position - 1 WHERE id IN ?`, stIDs).Error; err != nil {
		return fmt.Errorf("stage team positions phase 1: %w", err)
	}
	var sb strings.Builder
	args := make([]any, 0, len(stIDs)*2+1)
	for i, id := range stIDs {
		if i > 0 {
			sb.WriteString(",")
		}
		sb.WriteString("(?::uuid, ?::smallint)")
		args = append(args, id, positions[i])
	}
	args = append(args, stageID)
	err := r.db.Exec(`UPDATE stage_teams SET position = v.pos FROM (VALUES `+sb.String()+`) AS v(id, pos)
WHERE stage_teams.id = v.id AND stage_teams.stage_id = ?`, args...).Error
	if err != nil {
		return fmt.Errorf("stage team positions phase 2: %w", err)
	}
	return nil
}

// InsertStageTeams etap kayıtlarını yazar.
func (r *Repo) InsertStageTeams(rows []models.StageTeam) error {
	if len(rows) == 0 {
		return nil
	}
	return r.db.Create(&rows).Error
}

// DeleteStageTeams verilen etap kayıtlarını siler.
func (r *Repo) DeleteStageTeams(ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	return r.db.Where("id IN ?", ids).Delete(&models.StageTeam{}).Error
}

// ---- soru

// QuestionListRow bir sorunun şıkları ve oynanmışlık bilgisidir.
type QuestionListRow struct {
	Question models.Question
	Options  []models.Option
	Played   bool
}

// ListOptionsByQuestions soruların şıklarını (soru, konum) sırasıyla toplu döner.
func (r *Repo) ListOptionsByQuestions(ids []uuid.UUID) (map[uuid.UUID][]models.Option, error) {
	out := map[uuid.UUID][]models.Option{}
	if len(ids) == 0 {
		return out, nil
	}
	var opts []models.Option
	if err := r.db.Where("question_id IN ?", ids).Order("question_id, position").Limit(6 * len(ids)).Find(&opts).Error; err != nil {
		return nil, fmt.Errorf("list options by questions: %w", err)
	}
	for _, o := range opts {
		out[o.QuestionID] = append(out[o.QuestionID], o)
	}
	return out, nil
}

// PlayedQuestions verilen sorulardan herhangi bir oturumda SessionQuestion kaydı olanları döner.
func (r *Repo) PlayedQuestions(ids []uuid.UUID) (map[uuid.UUID]bool, error) {
	out := map[uuid.UUID]bool{}
	if len(ids) == 0 {
		return out, nil
	}
	var played []uuid.UUID
	if err := r.db.Model(&models.SessionQuestion{}).Where("question_id IN ?", ids).Distinct().Pluck("question_id", &played).Error; err != nil {
		return nil, fmt.Errorf("played questions: %w", err)
	}
	for _, id := range played {
		out[id] = true
	}
	return out, nil
}

// LockQuestion soru satırını FOR UPDATE ile kilitler (düzenleme/silme ile gösterim yarışı).
func (r *Repo) LockQuestion(id uuid.UUID) (*models.Question, error) {
	var q models.Question
	if err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Take(&q).Error; err != nil {
		return nil, notFound(err)
	}
	return &q, nil
}

// LockQuestionShare soru satırını FOR SHARE ile kilitler: oturum soruyu gösterirken (snapshot)
// yönetici düzenlemesi ile serileştirilir.
func (r *Repo) LockQuestionShare(id uuid.UUID) error {
	var ids []uuid.UUID
	err := r.db.Model(&models.Question{}).Clauses(clause.Locking{Strength: "SHARE"}).Where("id = ?", id).Pluck("id", &ids).Error
	if err != nil {
		return fmt.Errorf("lock question share: %w", err)
	}
	return nil
}

// CreateQuestion soruyu yazar.
func (r *Repo) CreateQuestion(q *models.Question) error { return r.db.Create(q).Error }

// UpdateQuestion soru alanlarını yazar.
func (r *Repo) UpdateQuestion(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.Question{}).Where("id = ?", id).Updates(fields).Error
}

// DeleteQuestion soruyu siler (şıklar CASCADE).
func (r *Repo) DeleteQuestion(id uuid.UUID) error {
	return r.db.Where("id = ?", id).Delete(&models.Question{}).Error
}

// NextQuestionPosition etapta sıradaki boş konumu döner.
func (r *Repo) NextQuestionPosition(stageID uuid.UUID) (int16, error) {
	var n int
	err := r.db.Raw(`SELECT COALESCE(MAX(position) + 1, 0) FROM questions WHERE stage_id = ?`, stageID).Scan(&n).Error
	return int16(n), err
}

// SetQuestionPositions etap sorularının konumlarını ids sırasına göre yazar (0'dan).
func (r *Repo) SetQuestionPositions(stageID uuid.UUID, ids []uuid.UUID) error {
	if err := r.db.Exec(`UPDATE questions SET position = -position - 1 WHERE stage_id = ?`, stageID).Error; err != nil {
		return fmt.Errorf("question positions phase 1: %w", err)
	}
	return r.writePositions("questions", ids)
}

// ReplaceOptions sorunun tüm şıklarını siler ve verilenleri yazar. Mevcut kimlikler ve
// created_at korunur; konum benzersiz indeksi ve 0–5 CHECK'i ara durum çakışmasına izin vermediği
// için güncelleme yerine silip aynı kimlikle yeniden yazılır.
func (r *Repo) ReplaceOptions(questionID uuid.UUID, opts []models.Option) error {
	if err := r.db.Where("question_id = ?", questionID).Delete(&models.Option{}).Error; err != nil {
		return fmt.Errorf("delete options: %w", err)
	}
	if len(opts) == 0 {
		return nil
	}
	if err := r.db.Create(&opts).Error; err != nil {
		return fmt.Errorf("insert options: %w", err)
	}
	return nil
}

// writePositions ids sırasıyla table.position = 0..n-1 yazar (faz 1'den sonra çağrılır).
func (r *Repo) writePositions(table string, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	var sb strings.Builder
	args := make([]any, 0, len(ids)*2)
	for i, id := range ids {
		if i > 0 {
			sb.WriteString(",")
		}
		sb.WriteString("(?::uuid, ?::smallint)")
		args = append(args, id, int16(i))
	}
	// table yalnızca bu dosyadaki sabit çağrılardan gelir (kullanıcı girdisi değil).
	err := r.db.Exec(`UPDATE `+table+` SET position = v.pos FROM (VALUES `+sb.String()+`) AS v(id, pos) WHERE `+table+`.id = v.id`, args...).Error
	if err != nil {
		return fmt.Errorf("write %s positions: %w", table, err)
	}
	return nil
}
