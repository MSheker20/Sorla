// Package repository GORM sorgularını barındırır. İş kuralı içermez; servis katmanı
// transaction sınırını InTx ile belirler.
package repository

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// ErrNotFound kayıt bulunamadığında döner.
var ErrNotFound = errors.New("repository: not found")

// Store veritabanı bağlantısını sarar.
type Store struct {
	db *gorm.DB
}

// New Store üretir.
func New(db *gorm.DB) *Store { return &Store{db: db} }

// DB alttaki bağlantıyı döner (yalnızca migrasyon ve testler için).
func (s *Store) DB() *gorm.DB { return s.db }

// Open DSN ile GORM bağlantısı açar (SQL logu kapalı; gövde/değer loglanmaz).
func Open(dsn string) (*gorm.DB, error) {
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{
		Logger:                                   logger.Discard,
		DisableForeignKeyConstraintWhenMigrating: true,
		NowFunc:                                  func() time.Time { return time.Now().UTC() },
	})
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	var sqlDB *sql.DB
	sqlDB, err = db.DB()
	if err != nil {
		return nil, fmt.Errorf("database handle: %w", err)
	}
	sqlDB.SetMaxOpenConns(25)
	sqlDB.SetMaxIdleConns(5)
	sqlDB.SetConnMaxLifetime(time.Hour)
	return db, nil
}

// RequireTestDatabase DSN'deki veritabanı adı `_test` ile bitmiyorsa hata döner
// (CODING_RULES §8.5). Testler bağlanmadan önce çağırır.
func RequireTestDatabase(dsn string) error {
	u, err := url.Parse(dsn)
	if err != nil {
		return fmt.Errorf("parse test dsn: %w", err)
	}
	name := strings.TrimPrefix(u.Path, "/")
	if name == "" || !strings.HasSuffix(name, "_test") {
		return fmt.Errorf("test database name %q must end with _test", name)
	}
	return nil
}

// Repo bir bağlantı ya da transaction üzerinde sorgu metotlarını taşır.
type Repo struct {
	db *gorm.DB
}

// Repo transaction dışı sorgular için Repo döner.
func (s *Store) Repo(ctx context.Context) *Repo {
	return &Repo{db: s.db.WithContext(ctx)}
}

// InTx fn'i tek transaction içinde çalıştırır; fn hata dönerse geri alınır.
func (s *Store) InTx(ctx context.Context, fn func(r *Repo) error) error {
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(&Repo{db: tx})
	})
}

// IsUniqueViolation err'in verilen adlı benzersizlik kısıtının ihlali olup olmadığını döner.
// constraint boşsa herhangi bir benzersizlik ihlali eşleşir.
func IsUniqueViolation(err error, constraint string) bool {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return false
	}
	return pgErr.Code == "23505" && (constraint == "" || pgErr.ConstraintName == constraint)
}

func notFound(err error) error {
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrNotFound
	}
	return err
}
