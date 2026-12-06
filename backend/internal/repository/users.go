package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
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

// CreateUser yöneticiyi yazar (tek satır; ikinci satır users_single_row ile reddedilir).
func (r *Repo) CreateUser(u *models.User) error {
	return r.db.Create(u).Error
}

// FindSoleUser tek yönetici hesabını döner.
func (r *Repo) FindSoleUser() (*models.User, error) {
	var u models.User
	if err := r.db.Take(&u).Error; err != nil {
		return nil, notFound(err)
	}
	return &u, nil
}

// ResetPassword parolayı yazar, token_version'ı artırır ve giriş kilidini temizler (seed).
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
