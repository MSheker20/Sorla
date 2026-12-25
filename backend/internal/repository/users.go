package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Bu dosya yönetici hesaplarının sorgularıdır (PC §3.2, §8.2).

// FindUserByEmail e-postadan (küçük harfe çevrilmiş) kullanıcıyı döner.
func (r *Repo) FindUserByEmail(email string) (*models.User, error) {
	var u models.User
	if err := r.db.Where("email = ?", email).Take(&u).Error; err != nil {
		return nil, notFound(err)
	}
	return &u, nil
}

// FindUserByID kimlikten kullanıcıyı döner.
func (r *Repo) FindUserByID(id uuid.UUID) (*models.User, error) {
	var u models.User
	if err := r.db.Where("id = ?", id).Take(&u).Error; err != nil {
		return nil, notFound(err)
	}
	return &u, nil
}

// LockUserByID satırı FOR UPDATE ile kilitleyerek döner (transaction içinde).
func (r *Repo) LockUserByID(id uuid.UUID) (*models.User, error) {
	var u models.User
	if err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Take(&u).Error; err != nil {
		return nil, notFound(err)
	}
	return &u, nil
}

// CreateUser hesabı yazar; aynı e-posta users_email_key ile reddedilir (S42).
func (r *Repo) CreateUser(u *models.User) error {
	return r.db.Create(u).Error
}

// ResetPassword parolayı yazar, token_version'ı artırır ve giriş kilidini temizler.
func (r *Repo) ResetPassword(id uuid.UUID, hash string, now time.Time) error {
	return r.db.Exec(`UPDATE users SET password_hash = ?, token_version = token_version + 1,
failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?`, hash, now, id).Error
}

// SetPasswordAndBumpVersion parola özetini yazar ve token_version'ı artırır; yeni sürümü döner.
func (r *Repo) SetPasswordAndBumpVersion(id uuid.UUID, hash string, now time.Time) (int, error) {
	var tv int
	err := r.db.Raw(`UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = ?
		WHERE id = ? RETURNING token_version`, hash, now, id).Scan(&tv).Error
	if err != nil {
		return 0, fmt.Errorf("set password: %w", err)
	}
	if tv == 0 {
		return 0, ErrNotFound
	}
	return tv, nil
}

// BumpTokenVersion token_version'ı artırır; yeni sürümü döner.
func (r *Repo) BumpTokenVersion(id uuid.UUID, now time.Time) (int, error) {
	var tv int
	err := r.db.Raw(`UPDATE users SET token_version = token_version + 1, updated_at = ?
		WHERE id = ? RETURNING token_version`, now, id).Scan(&tv).Error
	if err != nil {
		return 0, fmt.Errorf("bump token version: %w", err)
	}
	if tv == 0 {
		return 0, ErrNotFound
	}
	return tv, nil
}

// TouchLogin son giriş zamanını yazar.
func (r *Repo) TouchLogin(id uuid.UUID, now time.Time) error {
	return r.db.Model(&models.User{}).Where("id = ?", id).Update("last_login_at", now).Error
}

// SetUserDisabled hesabı dondurur (token_version artar, oturumlar düşer) ya da açar.
func (r *Repo) SetUserDisabled(id uuid.UUID, disabled bool, now time.Time) error {
	fields := map[string]any{"disabled_at": nil, "updated_at": now}
	if disabled {
		fields["disabled_at"], fields["token_version"] = now, gorm.Expr("token_version + 1")
	}
	return r.db.Model(&models.User{}).Where("id = ?", id).Updates(fields).Error
}

// SetPlatformOwner site sahibi işaretini id'ye taşır; önce eskisi kalkar (users_one_platform_owner).
func (r *Repo) SetPlatformOwner(id uuid.UUID, now time.Time) error {
	if err := r.db.Exec(`UPDATE users SET is_platform_owner = false, updated_at = ? WHERE is_platform_owner`, now).Error; err != nil {
		return err
	}
	return r.db.Exec(`UPDATE users SET is_platform_owner = true, updated_at = ? WHERE id = ?`, now, id).Error
}

// AccountRow hesap listesi satırıdır.
type AccountRow struct {
	ID          uuid.UUID
	Email       string
	Name        string
	CreatedAt   time.Time
	LastLoginAt *time.Time
	DisabledAt  *time.Time
	Quizzes     int
}

// ListAccounts bütün hesapları açılış sırasıyla döner.
func (r *Repo) ListAccounts() ([]AccountRow, error) {
	var rows []AccountRow
	err := r.db.Raw(`SELECT u.id, u.email, u.name, u.created_at, u.last_login_at, u.disabled_at,
  (SELECT count(*) FROM quizzes q WHERE q.owner_id = u.id) AS quizzes
FROM users u ORDER BY u.created_at, u.email`).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list accounts: %w", err)
	}
	return rows, nil
}

// AddPlatformEvent hesap işlemini değişmez kayda ekler (PC §3.2a).
func (r *Repo) AddPlatformEvent(e *models.PlatformEvent) error {
	return r.db.Create(e).Error
}
