package main

import (
	"errors"
	"fmt"
	"net/mail"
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

// ensureAdmin ilk yöneticiyi oluşturur. E-posta zaten kayıtlıysa dokunmaz ve created=false döner.
func ensureAdmin(db *gorm.DB, in adminEnv) (created bool, err error) {
	var n int64
	if err := db.Model(&models.User{}).Where("email = ?", in.email).Count(&n).Error; err != nil {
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
		// Eşzamanlı bir çalıştırma aynı e-postayı az önce eklediyse dokunulmamış say.
		if repository.IsUniqueViolation(err, "users_email_key") {
			return false, nil
		}
		return false, fmt.Errorf("yönetici kaydı: %w", err)
	}
	return true, nil
}
