package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// LockFeedback yazımı sıraya sokar: bekleyen sayısı transaction bitene dek değişmez.
func (r *Repo) LockFeedback() error {
	if err := r.db.Exec(`SELECT pg_advisory_xact_lock(hashtext('sorla_feedback'))`).Error; err != nil {
		return fmt.Errorf("lock feedback: %w", err)
	}
	return nil
}

// CountOpenFeedback bekleyen geri bildirim sayısıdır.
func (r *Repo) CountOpenFeedback() (int64, error) {
	var n int64
	if err := r.db.Model(&models.FeedbackMessage{}).Where("resolved_at IS NULL").Count(&n).Error; err != nil {
		return 0, fmt.Errorf("count feedback: %w", err)
	}
	return n, nil
}

// AddFeedback geri bildirimi yazar.
func (r *Repo) AddFeedback(m *models.FeedbackMessage) error {
	if err := r.db.Create(m).Error; err != nil {
		return fmt.Errorf("add feedback: %w", err)
	}
	return nil
}

// FeedbackRow geri bildirim ve yazan hesabın adıdır.
type FeedbackRow struct {
	models.FeedbackMessage
	AccountName string
}

// ListFeedback bekleyenleri yeniden eskiye, ardından en son çözülen resolvedLimit kaydı döner.
func (r *Repo) ListFeedback(resolvedLimit int) ([]FeedbackRow, error) {
	var rows []FeedbackRow
	err := r.db.Raw(`SELECT f.*, u.name AS account_name FROM (
  (SELECT * FROM feedback_messages WHERE resolved_at IS NULL)
  UNION ALL
  (SELECT * FROM feedback_messages WHERE resolved_at IS NOT NULL ORDER BY resolved_at DESC, id LIMIT ?)
) f JOIN users u ON u.id = f.user_id
ORDER BY f.resolved_at DESC NULLS FIRST, f.created_at DESC, f.id`, resolvedLimit).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list feedback: %w", err)
	}
	return rows, nil
}

// ResolveFeedback bekleyen kaydı çözüldü yapıp döner; yoksa ya da zaten çözülmüşse ErrNotFound.
func (r *Repo) ResolveFeedback(id uuid.UUID, now time.Time) (*models.FeedbackMessage, error) {
	var out []models.FeedbackMessage
	if err := r.db.Model(&out).Clauses(clause.Returning{}).Where("id = ? AND resolved_at IS NULL", id).Update("resolved_at", now).Error; err != nil {
		return nil, fmt.Errorf("resolve feedback: %w", err)
	}
	if len(out) == 0 {
		return nil, ErrNotFound
	}
	return &out[0], nil
}

// DeleteFeedback kaydı siler; yoksa ErrNotFound.
func (r *Repo) DeleteFeedback(id uuid.UUID) error {
	res := r.db.Where("id = ?", id).Delete(&models.FeedbackMessage{})
	if res.Error != nil {
		return fmt.Errorf("delete feedback: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}
