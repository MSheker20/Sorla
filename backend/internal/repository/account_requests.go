package repository

import (
	"fmt"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// LockAccountRequests istek yazımını sıraya sokar: bekleyen sayısı transaction bitene dek değişmez.
func (r *Repo) LockAccountRequests() error {
	if err := r.db.Exec(`SELECT pg_advisory_xact_lock(hashtext('sorla_account_requests'))`).Error; err != nil {
		return fmt.Errorf("lock account requests: %w", err)
	}
	return nil
}

// CountAccountRequests bekleyen istek sayısıdır.
func (r *Repo) CountAccountRequests() (int64, error) {
	var n int64
	if err := r.db.Model(&models.AccountRequest{}).Count(&n).Error; err != nil {
		return 0, fmt.Errorf("count account requests: %w", err)
	}
	return n, nil
}

// AddAccountRequest isteği yazar; aynı e-postanın bekleyen isteği varsa ona dokunmaz ve false döner.
func (r *Repo) AddAccountRequest(a *models.AccountRequest) (bool, error) {
	res := r.db.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "email"}}, DoNothing: true}).Create(a)
	if res.Error != nil {
		return false, fmt.Errorf("add account request: %w", res.Error)
	}
	return res.RowsAffected == 1, nil
}

// AccountRequestRow bekleyen istektir; EmailTaken o e-postayla hesap olduğunu söyler.
type AccountRequestRow struct {
	models.AccountRequest
	EmailTaken bool
}

// ListAccountRequests bekleyen istekleri eskiden yeniye döner.
func (r *Repo) ListAccountRequests() ([]AccountRequestRow, error) {
	var rows []AccountRequestRow
	err := r.db.Raw(`SELECT a.*, EXISTS (SELECT 1 FROM users u WHERE u.email = a.email) AS email_taken
FROM account_requests a ORDER BY a.created_at, a.id`).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list account requests: %w", err)
	}
	return rows, nil
}

// TakeAccountRequest isteği silip döner; yoksa ErrNotFound. Eşzamanlı çağrılardan yalnız biri satırı alır.
func (r *Repo) TakeAccountRequest(id uuid.UUID) (*models.AccountRequest, error) {
	var gone []models.AccountRequest
	if err := r.db.Clauses(clause.Returning{}).Where("id = ?", id).Delete(&gone).Error; err != nil {
		return nil, fmt.Errorf("take account request: %w", err)
	}
	if len(gone) == 0 {
		return nil, ErrNotFound
	}
	return &gone[0], nil
}
