package repository

import (
	"os"
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// TestMigrateSQLMatchesAutoMigrate üretimdeki SQL migration'larının geliştirmedeki AutoMigrate ile
// aynı şemayı kurduğunu doğrular. Model değişip yeni migration yazılmazsa bu test kırılır.
func TestMigrateSQLMatchesAutoMigrate(t *testing.T) {
	sqlDB, err := openEmptyTestSchema("test_migrate_sql")
	require.NoError(t, err)
	require.NoError(t, models.MigrateSQL(sqlDB))
	require.NoError(t, models.MigrateSQL(sqlDB), "ikinci çalıştırma no-op olmalı")

	auto := schemaShape(t, testDB, "test_repository")
	got := schemaShape(t, sqlDB, "test_migrate_sql")
	require.Equal(t, auto, got)

	var n int64
	require.NoError(t, sqlDB.Raw(`SELECT count(*) FROM schema_migrations`).Scan(&n).Error)
	require.EqualValues(t, 3, n)
}

// schemaShape şemanın sütun, indeks, kısıt, fonksiyon ve tetikleyici tanımlarını şema adından bağımsız döker.
func schemaShape(t *testing.T, db *gorm.DB, schema string) map[string][]string {
	t.Helper()
	queries := map[string]string{
		"columns": `SELECT table_name||'.'||column_name||' '||data_type||' '||is_nullable||' '||coalesce(column_default,'')
			FROM information_schema.columns WHERE table_schema = $1 AND table_name <> 'schema_migrations' ORDER BY 1`,
		"indexes": `SELECT replace(indexdef, $1||'.', '') FROM pg_indexes
			WHERE schemaname = $1 AND tablename <> 'schema_migrations' ORDER BY 1`,
		"constraints": `SELECT c.conrelid::regclass::text||' '||c.conname||' '||pg_get_constraintdef(c.oid)
			FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
			WHERE n.nspname = $1 AND c.conrelid::regclass::text NOT LIKE '%schema_migrations' ORDER BY 1`,
		"functions": `SELECT p.proname||' '||md5(p.prosrc) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
			WHERE n.nspname = $1 ORDER BY 1`,
		"triggers": `SELECT t.tgname||' '||replace(pg_get_triggerdef(t.oid), $1||'.', '') FROM pg_trigger t
			JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
			WHERE n.nspname = $1 AND NOT t.tgisinternal ORDER BY 1`,
	}
	out := map[string][]string{}
	for k, q := range queries {
		var rows []string
		require.NoError(t, db.Raw(q, schema).Scan(&rows).Error, k)
		require.NotEmpty(t, rows, k)
		for i, r := range rows {
			rows[i] = deparseNoise.Replace(r)
		}
		out[k] = rows
	}
	return out
}

// deparseNoise pg_dump'tan geri okunan IN (...) dizilerinin eleman başına cast'li yazımını
// kaynaktaki yazımla aynı metne indirger (anlam aynı, ayrıştırma metni farklı).
var deparseNoise = strings.NewReplacer("::character varying", "", "::text[]", "", "::text", "", "(", "", ")", "")

// TestAccountsMigrationBackfill tek hesaplı (0001) dolu bir veritabanının çok hesaplı şemaya iki yolla
// da (üretim: 0002_accounts.sql, geliştirme: Migrate) içerik kaybetmeden ve ilk hesaba atanarak
// geçtiğini doğrular (S42).
func TestAccountsMigrationBackfill(t *testing.T) {
	baseline, err := os.ReadFile("../models/migrations/0001_baseline.sql")
	require.NoError(t, err)
	for _, tc := range []struct {
		schema string
		prep   string
		run    func(*gorm.DB) error
	}{
		{"test_accounts_sql", `CREATE TABLE schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
INSERT INTO schema_migrations (version) VALUES ('0001_baseline')`, models.MigrateSQL},
		{"test_accounts_dev", `SELECT 1`, models.Migrate},
	} {
		t.Run(tc.schema, func(t *testing.T) {
			db, err := openEmptyTestSchema(tc.schema)
			require.NoError(t, err)
			require.NoError(t, db.Exec(string(baseline)).Error)
			require.NoError(t, db.Exec(tc.prep).Error)
			var uid string
			require.NoError(t, db.Raw(`INSERT INTO users (email, name, password_hash) VALUES ('a@x.test','A','h') RETURNING id`).Row().Scan(&uid))
			require.NoError(t, db.Exec(`INSERT INTO quizzes (title) VALUES ('{"tr":"Q"}');
INSERT INTO themes (name, colors) VALUES ('T', '{}');
INSERT INTO media_assets (kind, mime, storage_key, size_bytes, sha256, original_name, uploaded_by)
  VALUES ('image', 'image/png', 'k', 1, repeat('a', 64), 'x', NULL)`).Error)

			require.NoError(t, tc.run(db))
			require.NoError(t, tc.run(db), "ikinci çalıştırma no-op olmalı")

			for _, table := range []string{"quizzes", "themes", "media_assets"} {
				var owners []string
				require.NoError(t, db.Raw(`SELECT owner_id::text FROM `+table).Scan(&owners).Error)
				require.Equal(t, []string{uid}, owners, table)
			}
			// Tek satır kuralı kalktı: ikinci hesap açılabilir.
			require.NoError(t, db.Exec(`INSERT INTO users (email, name, password_hash) VALUES ('b@x.test','B','h')`).Error)
		})
	}
}
