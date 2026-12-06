package repository

import (
	"fmt"
	"net/url"
	"os"
	"regexp"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// DefaultTestDatabaseURL docker compose `test-db` servisinin adresidir.
const DefaultTestDatabaseURL = "postgres://sorla:sorla_test@localhost:55432/sorla_test?sslmode=disable"

var schemaName = regexp.MustCompile(`^[a-z][a-z0-9_]{0,40}$`)

// OpenIsolatedTestDB YALNIZCA testler içindir: TEST_DATABASE_URL (yoksa compose test-db)
// veritabanına bağlanır, adı `_test` ile bitmeyen veritabanını reddeder, verilen şemayı sıfırdan
// kurar (paketler paralel çalışabilsin diye her paket kendi şemasını kullanır) ve Migrate çalıştırır.
func OpenIsolatedTestDB(schema string) (*gorm.DB, error) {
	db, err := openEmptyTestSchema(schema)
	if err != nil {
		return nil, err
	}
	if err := models.Migrate(db); err != nil {
		return nil, err
	}
	return db, nil
}

// openEmptyTestSchema verilen şemayı boş olarak yeniden kurar ve search_path'i ona ayarlı bağlantı açar.
func openEmptyTestSchema(schema string) (*gorm.DB, error) {
	if !schemaName.MatchString(schema) {
		return nil, fmt.Errorf("invalid test schema name %q", schema)
	}
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		dsn = DefaultTestDatabaseURL
	}
	if err := RequireTestDatabase(dsn); err != nil {
		return nil, err
	}
	admin, err := Open(dsn)
	if err != nil {
		return nil, err
	}
	if err := admin.Exec(`DROP SCHEMA IF EXISTS ` + schema + ` CASCADE`).Error; err != nil {
		return nil, fmt.Errorf("drop test schema: %w", err)
	}
	if err := admin.Exec(`CREATE SCHEMA ` + schema).Error; err != nil {
		return nil, fmt.Errorf("create test schema: %w", err)
	}
	sqlDB, err := admin.DB()
	if err != nil {
		return nil, fmt.Errorf("admin connection handle: %w", err)
	}
	if err := sqlDB.Close(); err != nil {
		return nil, fmt.Errorf("close admin connection: %w", err)
	}
	u, err := url.Parse(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse test dsn: %w", err)
	}
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	return Open(u.String())
}

// CreateTestOwner YALNIZCA testler içindir: içerik fikstürlerine sahip olacak rastgele e-postalı bir
// hesap açar (S42; quizzes.owner_id zorunlu).
func CreateTestOwner(db *gorm.DB) (uuid.UUID, error) {
	u := models.User{Email: "owner-" + uuid.NewString() + "@example.test", Name: "Owner", PasswordHash: "x", TokenVersion: 1}
	if err := db.Create(&u).Error; err != nil {
		return uuid.Nil, fmt.Errorf("create test owner: %w", err)
	}
	return u.ID, nil
}
