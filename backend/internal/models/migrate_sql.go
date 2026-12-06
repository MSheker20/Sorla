package models

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"sort"
	"strings"

	"gorm.io/gorm"
)

// Üretim şeması sürümlü SQL dosyalarıyla kurulur (ROADMAP Faz 5 E). Geliştirme ve testler Migrate
// (AutoMigrate) kullanır; iki yolun aynı şemayı ürettiğini eşdeğerlik testi korur. Model değişince
// yeni bir migrations/NNNN_*.sql dosyası eklenir.
//
//go:embed migrations/*.sql
var migrationFS embed.FS

// MigrateFor ortama göre şema kurar: üretimde MigrateSQL, aksi hâlde Migrate.
func MigrateFor(db *gorm.DB, production bool) error {
	if production {
		return MigrateSQL(db)
	}
	return Migrate(db)
}

// MigrateSQL uygulanmamış migration dosyalarını sırayla, tek transaction'da ve danışma kilidiyle
// uygular (aynı anda açılan iki süreç çakışmaz). Uygulananlar schema_migrations tablosuna yazılır.
func MigrateSQL(db *gorm.DB) error {
	sqlDB, err := db.DB()
	if err != nil {
		return fmt.Errorf("migrate: database handle: %w", err)
	}
	names, err := fs.Glob(migrationFS, "migrations/*.sql")
	if err != nil {
		return fmt.Errorf("migrate: list files: %w", err)
	}
	sort.Strings(names)

	ctx := context.Background()
	tx, err := sqlDB.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("migrate: begin: %w", err)
	}
	defer func() { _ = tx.Rollback() }() // Commit sonrası no-op

	if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext('sorla_schema_migrations'))`); err != nil {
		return fmt.Errorf("migrate: lock: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
		return fmt.Errorf("migrate: schema_migrations: %w", err)
	}
	applied, err := appliedVersions(ctx, tx)
	if err != nil {
		return err
	}
	for _, name := range names {
		version := strings.TrimSuffix(strings.TrimPrefix(name, "migrations/"), ".sql")
		if applied[version] {
			continue
		}
		body, err := migrationFS.ReadFile(name)
		if err != nil {
			return fmt.Errorf("migrate: read %s: %w", version, err)
		}
		// Argümansız Exec basit protokolle gider; dosyadaki çoklu ifadeler tek seferde çalışır.
		if _, err := tx.ExecContext(ctx, string(body)); err != nil {
			return fmt.Errorf("migrate: apply %s: %w", version, err)
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO schema_migrations (version) VALUES ($1)`, version); err != nil {
			return fmt.Errorf("migrate: record %s: %w", version, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("migrate: commit: %w", err)
	}
	return nil
}

func appliedVersions(ctx context.Context, tx *sql.Tx) (map[string]bool, error) {
	rows, err := tx.QueryContext(ctx, `SELECT version FROM schema_migrations`)
	if err != nil {
		return nil, fmt.Errorf("migrate: read applied: %w", err)
	}
	defer func() { _ = rows.Close() }()
	out := map[string]bool{}
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			return nil, fmt.Errorf("migrate: scan applied: %w", err)
		}
		out[v] = true
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("migrate: applied rows: %w", err)
	}
	return out, nil
}
