package repository

import (
	"os"
	"path/filepath"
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
	require.EqualValues(t, 35, n)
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
			require.False(t, db.Migrator().HasColumn("quizzes", "default_join_mode"))
			var grandFinal bool
			require.NoError(t, db.Raw(`SELECT grand_final FROM quizzes`).Row().Scan(&grandFinal))
			require.True(t, grandFinal, "var olan quizde büyük final açık gelir")
			for _, index := range []string{models.ConstraintGameOpenPerQuiz, models.ConstraintGameOpenPerCompetition} {
				var def string
				require.NoError(t, db.Raw(`SELECT pg_get_indexdef(?::regclass)`, index).Row().Scan(&def))
				require.Contains(t, def, "is_demo", "eski indeks yenilenir")
			}
			// Tek satır kuralı kalktı: ikinci hesap açılabilir.
			require.NoError(t, db.Exec(`INSERT INTO users (email, name, password_hash) VALUES ('b@x.test','B','h')`).Error)
		})
	}
}

func TestCompetitionTeamsMigration(t *testing.T) {
	db, err := openEmptyTestSchema("test_competition_backfill")
	require.NoError(t, err)
	paths, err := filepath.Glob("../models/migrations/000[1-9]_*.sql")
	require.NoError(t, err)
	require.Len(t, paths, 9)
	for _, path := range paths {
		sql, err := os.ReadFile(path)
		require.NoError(t, err)
		require.NoError(t, db.Exec(string(sql)).Error, path)
	}
	require.NoError(t, db.Exec(`
 INSERT INTO users (email,name,password_hash) VALUES ('teams@example.test','A','h');
 INSERT INTO quizzes(owner_id,title,description,players_enabled) SELECT id,'{"tr":"Quiz"}','{"tr":"D"}',false FROM users;
 INSERT INTO quiz_teams(quiz_id,position,name,color,shape,join_code) SELECT id,0,'{"tr":"A"}','team-1','circle','ABCDEFGH' FROM quizzes;
 INSERT INTO games(quiz_id,join_mode,status,title,content_locales,default_locale,answer_mode,players_enabled,started_at)
 SELECT id,'teams','finished',title,content_locales,default_locale,answer_mode,players_enabled,now() FROM quizzes;
 INSERT INTO game_teams(game_id,quiz_team_id,name,color,shape) SELECT g.id,t.id,t.name,t.color,t.shape FROM games g JOIN quiz_teams t ON g.quiz_id=t.quiz_id;
 `).Error)
	sql, err := os.ReadFile("../models/migrations/0010_competition_teams.sql")
	require.NoError(t, err)
	migrate := func() error { return db.Transaction(func(tx *gorm.DB) error { return tx.Exec(string(sql)).Error }) }
	var id string
	require.NoError(t, db.Raw("UPDATE games SET status='open' RETURNING id").Row().Scan(&id))
	// Açık hazır grup oyunu da taşınır (üretim deploy'u buna takılmıştı); quiz başına tek açık oyun olduğundan hızlı oyun bitmiş.
	require.NoError(t, db.Exec(`INSERT INTO games(quiz_id,join_mode,status,title,content_locales,default_locale,answer_mode,players_enabled,started_at)
 SELECT id,'open','finished',title,content_locales,default_locale,answer_mode,players_enabled,now() FROM quizzes`).Error)
	require.NoError(t, migrate())
	var n int
	require.NoError(t, db.Raw(`SELECT count(*) FROM competitions c JOIN competition_stages s ON s.competition_id=c.id
 JOIN quizzes q ON q.id=s.quiz_id JOIN competition_teams t ON t.competition_id=c.id
 JOIN games g ON g.competition_id=c.id JOIN game_teams gt ON gt.game_id=g.id AND gt.competition_team_id=t.id
 JOIN games quick ON quick.quiz_id=q.id AND quick.competition_id IS NULL
 WHERE s.position=0 AND s.question_count IS NULL AND c.owner_id=q.owner_id AND c.title=q.title AND c.description=q.description
 AND NOT c.players_enabled AND t.join_code='ABCDEFGH' AND g.id=? AND g.quiz_id IS NULL AND g.status='open'`, id).Row().Scan(&n))
	require.Equal(t, 1, n)
}

// TestAccountCapabilitiesMigration dolu veritabanında var olan hesapların üye ve standard olduğunu, istisna
// kısıtlarının tuttuğunu ve eski sürümün (yeni sütunları bilmeyen) hesap açabildiğini doğrular.
func TestAccountCapabilitiesMigration(t *testing.T) {
	db, err := openEmptyTestSchema("test_capabilities")
	require.NoError(t, err)
	paths, err := filepath.Glob("../models/migrations/*.sql")
	require.NoError(t, err)
	require.NoError(t, db.Exec(`CREATE TABLE schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`).Error)
	for _, path := range paths {
		version := strings.TrimSuffix(filepath.Base(path), ".sql")
		if version >= "0030" {
			break
		}
		sql, err := os.ReadFile(path)
		require.NoError(t, err)
		require.NoError(t, db.Exec(string(sql)).Error, path)
		require.NoError(t, db.Exec(`INSERT INTO schema_migrations (version) VALUES (?)`, version).Error)
	}
	const oldInsert = `INSERT INTO users (email, name, password_hash, is_platform_owner) VALUES (?, 'A', 'h', ?)`
	require.NoError(t, db.Exec(oldInsert, "a@x.test", true).Error)
	require.NoError(t, db.Exec(oldInsert, "b@x.test", false).Error)
	require.NoError(t, db.Exec(`INSERT INTO quizzes (owner_id, title) SELECT id, '{"tr":"Q"}' FROM users`).Error)
	require.NoError(t, db.Exec(`INSERT INTO games (quiz_id, join_mode, status, pin, title, content_locales, default_locale, answer_mode, players_enabled, started_at)
 SELECT id, 'open', 'open', lpad((row_number() OVER ())::text, 6, '0'), title, content_locales, default_locale, answer_mode, players_enabled, now() FROM quizzes`).Error)

	require.NoError(t, models.MigrateSQL(db))
	require.NoError(t, db.Exec(oldInsert, "c@x.test", false).Error, "geri alınan sürüm hesap açabilir")
	var got []string
	require.NoError(t, db.Raw(`SELECT duty || ' ' || plan || ' ' || is_platform_owner FROM users ORDER BY email`).Scan(&got).Error)
	require.Equal(t, []string{"member standard true", "member standard false", "member standard false"}, got)

	var caps []int
	require.NoError(t, db.Raw(`SELECT max_teams FROM games`).Scan(&caps).Error)
	require.Equal(t, []int{100, 100}, caps, "süren oyunun sınırı değişmez")

	put := func(capability string, value any, expires string) error {
		return db.Exec(`INSERT INTO account_overrides (user_id, capability, value, expires_at, created_by)
 SELECT id, ?, ?, ?::timestamptz, id FROM users WHERE email = 'a@x.test'`, capability, value, gorm.Expr(expires)).Error
	}
	require.NoError(t, put("open_games", nil, "NULL"))
	require.NoError(t, put("open_games", 1, "now()"))
	require.Error(t, put("open_games", 2, "NULL"), "ikinci kalıcı")
	require.Error(t, put("open_games", 2, "now()"), "ikinci süreli")
	require.Error(t, put("share", nil, "NULL"))
	require.Error(t, put("share", 2, "NULL"))
	require.Error(t, put("media_quota_mb", -1, "NULL"))
	require.Error(t, put("bilinmeyen", 1, "NULL"))
	require.Error(t, db.Exec(`UPDATE users SET plan = 'x'`).Error)
	require.Error(t, db.Exec(`UPDATE users SET duty = 'owner'`).Error)
}
