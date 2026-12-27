package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// Bu dosya hatırlanan stüdyo cihazlarının sorgularıdır (PC §3.2e).

// CreateAdminSession cihazı yazar.
func (r *Repo) CreateAdminSession(s *models.AdminSession) error {
	if err := r.db.Create(s).Error; err != nil {
		return fmt.Errorf("create admin session: %w", err)
	}
	return nil
}

// CheckAdminSession cihaz hâlâ geçerliyse nil, değilse ErrNotFound döner.
func (r *Repo) CheckAdminSession(id, user uuid.UUID, tv int, now time.Time) error {
	var s models.AdminSession
	return notFound(r.db.Select("id").Where("id = ? AND user_id = ? AND token_version = ? AND expires_at > ?", id, user, tv, now).Take(&s).Error)
}

// UseAdminSession anahtarın cihazını kullanıldı sayar ve süresini uzatır (ilk girişten en çok maxAge sonrasına).
// Cihaz ya da hesap artık geçerli değilse ErrNotFound döner. Tek ifadedir: aynı anda açılan sekmeler çakışmaz.
func (r *Repo) UseAdminSession(hash string, now time.Time, idle, maxAge time.Duration) (*models.AdminSession, error) {
	var out []models.AdminSession
	err := r.db.Raw(`UPDATE admin_sessions s SET last_used_at = ?, expires_at = least(?::timestamptz, s.created_at + ? * interval '1 second')
FROM users u WHERE u.id = s.user_id AND s.token_hash = ? AND s.expires_at > ? AND s.token_version = u.token_version AND u.disabled_at IS NULL
RETURNING s.*`, now, now.Add(idle), int64(maxAge/time.Second), hash, now).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("use admin session: %w", err)
	}
	if len(out) == 0 {
		return nil, ErrNotFound
	}
	return &out[0], nil
}

// DeleteAdminSessionByHash anahtarın cihazını siler; yoksa sessizdir.
func (r *Repo) DeleteAdminSessionByHash(hash string) error {
	if err := r.db.Where("token_hash = ?", hash).Delete(&models.AdminSession{}).Error; err != nil {
		return fmt.Errorf("delete admin session: %w", err)
	}
	return nil
}

// DeleteAdminSession hesabın cihazını siler; başka hesabınki ya da yoksa ErrNotFound.
func (r *Repo) DeleteAdminSession(user, id uuid.UUID) error {
	res := r.db.Where("id = ? AND user_id = ?", id, user).Delete(&models.AdminSession{})
	if res.Error != nil {
		return fmt.Errorf("delete admin session: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

// ListAdminSessions hesabın geçerli cihazlarını son kullanıma göre döner.
func (r *Repo) ListAdminSessions(user uuid.UUID, now time.Time) ([]models.AdminSession, error) {
	var out []models.AdminSession
	err := r.db.Where("user_id = ? AND expires_at > ? AND token_version = (SELECT token_version FROM users WHERE id = ?)", user, now, user).
		Order(clause.OrderByColumn{Column: clause.Column{Name: "last_used_at"}, Desc: true}).Order("id").Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list admin sessions: %w", err)
	}
	return out, nil
}

// KeepOnlyAdminSession keep dışındaki cihazları siler ve keep'i yeni token_version'a taşır (keep uuid.Nil olabilir).
func (r *Repo) KeepOnlyAdminSession(user, keep uuid.UUID, tv int) error {
	if err := r.db.Where("user_id = ? AND id <> ?", user, keep).Delete(&models.AdminSession{}).Error; err != nil {
		return fmt.Errorf("drop admin sessions: %w", err)
	}
	if err := r.db.Model(&models.AdminSession{}).Where("user_id = ? AND id = ?", user, keep).Update("token_version", tv).Error; err != nil {
		return fmt.Errorf("keep admin session: %w", err)
	}
	return nil
}

// DeleteStaleAdminSessions süresi dolan ya da hesabı şifre sıfırlama/dondurma görmüş cihazları siler.
func (r *Repo) DeleteStaleAdminSessions(now time.Time) error {
	if err := r.db.Exec(`DELETE FROM admin_sessions s USING users u
WHERE u.id = s.user_id AND (s.expires_at <= ? OR s.token_version <> u.token_version)`, now).Error; err != nil {
		return fmt.Errorf("delete stale admin sessions: %w", err)
	}
	return nil
}
