package main

import (
	"errors"
	"fmt"
	"net/mail"
	"time"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

const (
	defaultAdminName = "Yönetici"
	adminNameMax     = 80
	emailMax         = 254
	adminPassMin     = 10  // PC §8.2: 10–128 karakter
	adminPassMax     = 128 // PC §8.2
	adminBcryptCost  = 12  // PC §3.2 / §9.2
)

// validateAdmin e-posta, ad ve şifreyi PC kurallarına göre doğrular. Hata mesajı şifreyi içermez.
func validateAdmin(email, name, password string) error {
	if len(email) > emailMax {
		return fmt.Errorf("SEED_ADMIN_EMAIL en çok %d karakter olmalı", emailMax)
	}
	addr, err := mail.ParseAddress(email)
	if err != nil || addr.Address != email {
		return errors.New("SEED_ADMIN_EMAIL geçerli bir e-posta değil")
	}
	if name != "" {
		if n := utf8.RuneCountInString(name); n < 1 || n > adminNameMax {
			return fmt.Errorf("SEED_ADMIN_NAME 1-%d karakter olmalı", adminNameMax)
		}
	}
	if n := utf8.RuneCountInString(password); n < adminPassMin || n > adminPassMax {
		return fmt.Errorf("SEED_ADMIN_PASSWORD %d-%d karakter olmalı", adminPassMin, adminPassMax)
	}
	return nil
}

// ensureAdmin tek yönetici hesabını oluşturur (PC §3.2, users_single_row). Herhangi bir kullanıcı
// zaten varsa dokunmaz ve created=false döner.
func ensureAdmin(db *gorm.DB, in adminEnv) (created bool, err error) {
	var n int64
	if err := db.Model(&models.User{}).Count(&n).Error; err != nil {
		return false, fmt.Errorf("yönetici sorgusu: %w", err)
	}
	if n > 0 {
		return false, nil
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(in.password), adminBcryptCost)
	if err != nil {
		return false, fmt.Errorf("şifre özeti: %w", err)
	}
	user := models.User{
		Email:        in.email,
		Name:         in.name,
		PasswordHash: string(hash),
		TokenVersion: 1,
	}
	if err := db.Create(&user).Error; err != nil {
		// Eşzamanlı bir çalıştırma hesabı az önce eklediyse dokunulmamış say.
		if repository.IsUniqueViolation(err, "users_single_row") || repository.IsUniqueViolation(err, "users_email_key") {
			return false, nil
		}
		return false, fmt.Errorf("yönetici kaydı: %w", err)
	}
	return true, nil
}

// resetAdminPassword tek yöneticinin şifresini değiştirir, token sürümünü artırır (verilmiş tüm
// JWT'ler düşer) ve başarısız giriş sayacı ile kilidi temizler. Hesap yoksa hata döner.
func resetAdminPassword(db *gorm.DB, in adminEnv) error {
	hash, err := bcrypt.GenerateFromPassword([]byte(in.password), adminBcryptCost)
	if err != nil {
		return fmt.Errorf("şifre özeti: %w", err)
	}
	res := db.Model(&models.User{}).Where("true").Updates(map[string]any{
		"password_hash":      string(hash),
		"token_version":      gorm.Expr("token_version + 1"),
		"failed_login_count": 0,
		"locked_until":       nil,
		"updated_at":         time.Now().UTC(),
	})
	if res.Error != nil {
		return fmt.Errorf("şifre güncelleme: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return errors.New("yönetici hesabı yok; önce -reset-admin-password olmadan çalıştırın")
	}
	return nil
}
