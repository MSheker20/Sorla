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

// ListUsers tüm yöneticileri e-postaya göre sıralı döner (tek kiracı; sayısı küçüktür).
func (r *Repo) ListUsers() ([]models.User, error) {
	var out []models.User
	if err := r.db.Order("email ASC").Limit(500).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list users: %w", err)
	}
	return out, nil
}

// CreateUser yöneticiyi yazar (e-posta çakışması IsUniqueViolation ile ayırt edilir).
func (r *Repo) CreateUser(u *models.User) error {
	return r.db.Create(u).Error
}

// LockAllUserIDs tüm kullanıcı satırlarını kilitler ve sayısını döner (son yönetici yarışı için).
func (r *Repo) LockAllUserIDs() (int, error) {
	var ids []uuid.UUID
	if err := r.db.Model(&models.User{}).Clauses(clause.Locking{Strength: "UPDATE"}).Order("id").Pluck("id", &ids).Error; err != nil {
		return 0, fmt.Errorf("lock users: %w", err)
	}
	return len(ids), nil
}

// DeleteUser kullanıcıyı siler.
func (r *Repo) DeleteUser(id uuid.UUID) error {
	return r.db.Where("id = ?", id).Delete(&models.User{}).Error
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
