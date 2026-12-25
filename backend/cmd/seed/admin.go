package main

import (
	"context"
	"errors"
	"fmt"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"gorm.io/gorm"
)

const defaultAdminName = "Yönetici"

// ensureAdmin ilk hesabı oluşturur (S42). Herhangi bir hesap zaten varsa dokunmaz ve created=false
// döner; sonraki hesaplar `account create` ile açılır.
func ensureAdmin(db *gorm.DB, in adminEnv) (created bool, err error) {
	var n int64
	if err := db.Model(&models.User{}).Count(&n).Error; err != nil {
		return false, fmt.Errorf("yönetici sorgusu: %w", err)
	}
	if n > 0 {
		return false, nil
	}
	_, err = services.NewAccounts(repository.New(db), nil).Create(context.Background(), services.CommandActor,
		services.NewAccount{Email: in.email, Name: in.name, Password: in.password})
	// Eşzamanlı bir çalıştırma hesabı az önce eklediyse dokunulmamış say.
	if errors.Is(err, services.ErrEmailTaken) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("yönetici kaydı: %w", accountError(err))
	}
	return true, nil
}

// resetAdminPassword SEED_ADMIN_EMAIL hesabının şifresini değiştirir, token sürümünü artırır (verilmiş tüm
// JWT'ler düşer) ve başarısız giriş sayacı ile kilidi temizler. Hesap yoksa hata döner.
func resetAdminPassword(db *gorm.DB, in adminEnv) error {
	ctx := context.Background()
	accounts := services.NewAccounts(repository.New(db), nil)
	u, err := accounts.FindByEmail(ctx, in.email)
	if errors.Is(err, services.ErrNotFound) {
		return errors.New("bu e-postayla hesap yok; önce -reset-admin-password olmadan çalıştırın")
	}
	if err != nil {
		return err
	}
	return accountError(accounts.ResetPassword(ctx, services.CommandActor, u.ID, in.password))
}
