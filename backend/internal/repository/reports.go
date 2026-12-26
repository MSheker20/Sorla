package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// Bu dosya Keşfet bildirimlerinin (quiz_reports) sorgularıdır.

// AddQuizReport bildirimi yazar; hesabın bu quiz için açık bildirimi varsa dokunmaz ve false döner.
func (r *Repo) AddQuizReport(q *models.QuizReport) (bool, error) {
	res := r.db.Clauses(clause.OnConflict{DoNothing: true}).Create(q)
	if res.Error != nil {
		return false, fmt.Errorf("add quiz report: %w", res.Error)
	}
	return res.RowsAffected > 0, nil
}

// HasQuizReports quiz'in açık ya da kapanmış bildirimi olup olmadığını döner.
func (r *Repo) HasQuizReports(quiz uuid.UUID) (bool, error) {
	var ok bool
	if err := r.db.Raw(`SELECT EXISTS (SELECT 1 FROM quiz_reports WHERE quiz_id = ?)`, quiz).Scan(&ok).Error; err != nil {
		return false, fmt.Errorf("has quiz reports: %w", err)
	}
	return ok, nil
}

// LastReportedTitle quiz'in son bildirim anındaki başlığıdır; bildirimi yoksa ErrNotFound.
func (r *Repo) LastReportedTitle(quiz uuid.UUID) (models.LocalizedText, error) {
	var q models.QuizReport
	if err := r.db.Select("quiz_title").Where("quiz_id = ?", quiz).Order("created_at DESC, id DESC").Take(&q).Error; err != nil {
		return nil, notFound(err)
	}
	return q.QuizTitle, nil
}

// CloseQuizReports quiz'in açık bildirimlerini kapatır ve kapananları döner.
func (r *Repo) CloseQuizReports(quiz, by uuid.UUID, outcome string, now time.Time) ([]models.QuizReport, error) {
	var out []models.QuizReport
	if err := r.db.Raw(`UPDATE quiz_reports SET closed_at = ?, closed_by = ?, outcome = ? WHERE quiz_id = ? AND closed_at IS NULL RETURNING *`,
		now, by, outcome, quiz).Scan(&out).Error; err != nil {
		return nil, fmt.Errorf("close quiz reports: %w", err)
	}
	return out, nil
}

// ReportedQuizRow bildirim listesinin öğesidir; ReportCount ve LastAt istenen durumdaki bildirimlerindir.
type ReportedQuizRow struct {
	ID            uuid.UUID
	OwnerID       uuid.UUID
	AccountName   string
	Visible       bool
	Locked        bool
	ReportCount   int
	LastAt        time.Time
	DefaultLocale string
	// CurrentTitle yalnız quiz paylaşılmış ya da kilitliyken doludur: özel quiz silinemez, adı da okunmaz.
	CurrentTitle        models.LocalizedText `gorm:"type:jsonb"`
	ShareSuspendedUntil *time.Time           // sahibinin süreli paylaşma kısıtlaması
}

func reportStatus(closed bool) string {
	if closed {
		return "closed_at IS NOT NULL"
	}
	return "closed_at IS NULL"
}

// ListReportedQuizzes açık ya da kapanmış bildirimi olan quiz'leri son bildirime göre yeniden eskiye döner.
func (r *Repo) ListReportedQuizzes(closed bool, afterTime *time.Time, afterID *uuid.UUID, now time.Time, limit int) ([]ReportedQuizRow, error) {
	args := map[string]any{"now": now, "limit": limit}
	where := ""
	if afterTime != nil && afterID != nil {
		where = "WHERE (a.last_at, quizzes.id) < (@at, @id)"
		args["at"], args["id"] = *afterTime, *afterID
	}
	var out []ReportedQuizRow
	err := r.db.Raw(`SELECT quizzes.id, quizzes.owner_id, users.name AS account_name, (`+exploreVisible+`) AS visible, quizzes.removed_at IS NOT NULL AS locked,
  a.report_count, a.last_at, quizzes.default_locale,
  CASE WHEN quizzes.visibility = 'public' OR quizzes.removed_at IS NOT NULL THEN quizzes.title END AS current_title,
  (SELECT o.expires_at FROM account_overrides o WHERE o.user_id = users.id AND o.capability = 'share' AND o.value = 0 AND o.expires_at > @now) AS share_suspended_until
FROM (SELECT quiz_id, count(*) AS report_count, max(created_at) AS last_at FROM quiz_reports WHERE `+reportStatus(closed)+` GROUP BY quiz_id) a
JOIN quizzes ON quizzes.id = a.quiz_id JOIN users ON users.id = quizzes.owner_id `+where+`
ORDER BY a.last_at DESC, quizzes.id DESC LIMIT @limit`, args).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list reported quizzes: %w", err)
	}
	return out, nil
}

// QuizReportRow bildirim ve bildirenin adıdır; adı yalnız site sahibi görür.
type QuizReportRow struct {
	models.QuizReport `gorm:"embedded"`
	ReporterName      string
}

// LatestQuizReports quiz başına en yeni perQuiz bildirimi yeniden eskiye döner.
func (r *Repo) LatestQuizReports(quizzes []uuid.UUID, closed bool, perQuiz int) (map[uuid.UUID][]QuizReportRow, error) {
	out := map[uuid.UUID][]QuizReportRow{}
	if len(quizzes) == 0 {
		return out, nil
	}
	var rows []QuizReportRow
	err := r.db.Raw(`SELECT x.*, users.name AS reporter_name FROM (
  SELECT q.*, row_number() OVER (PARTITION BY quiz_id ORDER BY created_at DESC, id DESC) AS n FROM quiz_reports q WHERE quiz_id IN ? AND `+reportStatus(closed)+`
) x JOIN users ON users.id = x.reporter_id WHERE x.n <= ? ORDER BY x.quiz_id, x.n`, quizzes, perQuiz).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("latest quiz reports: %w", err)
	}
	for _, row := range rows {
		out[row.QuizID] = append(out[row.QuizID], row)
	}
	return out, nil
}
