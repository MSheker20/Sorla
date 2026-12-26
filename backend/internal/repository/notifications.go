package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// AddNotification hesabın bildirimini yazar.
func (r *Repo) AddNotification(n *models.AccountNotification) error {
	if err := r.db.Create(n).Error; err != nil {
		return fmt.Errorf("add notification: %w", err)
	}
	return nil
}

// ListNotifications hesabın bildirimlerini yeniden eskiye döner; before 0 ise baştan.
func (r *Repo) ListNotifications(user uuid.UUID, before int64, limit int) ([]models.AccountNotification, error) {
	q := r.db.Where("user_id = ?", user)
	if before > 0 {
		q = q.Where("id < ?", before)
	}
	var out []models.AccountNotification
	if err := q.Order("id DESC").Limit(limit).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list notifications: %w", err)
	}
	return out, nil
}

// CountUnreadNotifications hesabın okunmamış bildirim sayısıdır.
func (r *Repo) CountUnreadNotifications(user uuid.UUID) (int64, error) {
	var n int64
	if err := r.db.Model(&models.AccountNotification{}).Where("user_id = ? AND read_at IS NULL", user).Count(&n).Error; err != nil {
		return 0, fmt.Errorf("count unread notifications: %w", err)
	}
	return n, nil
}

// MarkNotificationsRead hesabın upTo dahil okunmamış bildirimlerini okundu yapar.
func (r *Repo) MarkNotificationsRead(user uuid.UUID, upTo int64, now time.Time) error {
	if err := r.db.Model(&models.AccountNotification{}).Where("user_id = ? AND id <= ? AND read_at IS NULL", user, upTo).
		Update("read_at", now).Error; err != nil {
		return fmt.Errorf("mark notifications read: %w", err)
	}
	return nil
}

// TakeExpiredOverrides hesabın süresi dolmuş istisnalarını silip döner.
func (r *Repo) TakeExpiredOverrides(user uuid.UUID, now time.Time) ([]models.AccountOverride, error) {
	var gone []models.AccountOverride
	if err := r.db.Clauses(clause.Returning{}).Where("user_id = ? AND expires_at <= ?", user, now).Delete(&gone).Error; err != nil {
		return nil, fmt.Errorf("take expired overrides: %w", err)
	}
	return gone, nil
}

// AddCopiedNotification quiz_copied bildirimini yazar; aynı quiz'in okunmamış satırı varsa sayısını artırır. Satır yeni
// kimlik alır: üste çıkar ve eski up_to_id ile gelen "okundu" görülmemiş artışı yutmaz.
func (r *Repo) AddCopiedNotification(n *models.AccountNotification) error {
	if err := r.db.Exec(`INSERT INTO account_notifications AS a (user_id, kind, data, created_at) VALUES (?, ?, ?, ?)
ON CONFLICT (user_id, (data ->> 'quiz_id')) WHERE kind = 'quiz_copied' AND read_at IS NULL
DO UPDATE SET id = EXCLUDED.id, created_at = EXCLUDED.created_at,
  data = jsonb_set(EXCLUDED.data, '{count}', to_jsonb((a.data ->> 'count')::int + 1))`, n.UserID, models.NotifyQuizCopied, n.Data, n.CreatedAt).Error; err != nil {
		return fmt.Errorf("add copied notification: %w", err)
	}
	return nil
}
