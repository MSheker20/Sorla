package models

import (
	"fmt"
	"strings"

	"gorm.io/gorm"
)

// Kısıt adları: repository benzersizlik ihlallerini bu adlarla ayırt eder.
const (
	ConstraintAnswerOneValid          = "answers_one_valid_per_team"
	ConstraintAnswerRequest           = "answers_session_request_key"
	ConstraintScoreIdempotency        = "score_events_idempotency_key_key"
	ConstraintScoreReverses           = "score_events_reverses_event_id_key"
	ConstraintTransitionRequest       = "session_transitions_session_request_key"
	ConstraintSessionOnePerGame       = "game_sessions_one_open_per_game"
	ConstraintGameOpenPerCompetition  = "games_one_open_per_competition"
	ConstraintGameOpenPerQuiz         = "games_one_open_per_quiz"
	ConstraintGamePIN                 = "games_open_pin_key"
	ConstraintGameTeamName            = "game_teams_game_name_key"
	ConstraintCompetitionTeamJoinCode = "competition_teams_join_code_key"
	ConstraintSessionStageFinished    = "game_sessions_one_finished_per_stage"
	ConstraintSQSessionQuestion       = "session_questions_session_question_key"
	ConstraintStageTeamUnique         = "stage_teams_stage_team_key"
	ConstraintVoteOneValid            = "versus_votes_one_valid_per_team"
	ConstraintVoteRequest             = "versus_votes_match_request_key"
	ConstraintQuizCopyRequest         = "quiz_copies_account_request_key"
)

// Migrate şemayı kurar: AutoMigrate + GORM etiketiyle ifade edilemeyen FK, CHECK,
// kısmi benzersiz indeks ve tetikleyiciler (PC §2, §3). İdempotenttir; tekrar çalıştırmak güvenlidir.
func Migrate(db *gorm.DB) error {
	// Dolu geliştirme veritabanında NOT NULL owner_id'yi AutoMigrate ekleyemez; önce doldurulur.
	if err := db.Exec(accountsPreMigrate).Error; err != nil {
		return fmt.Errorf("accounts pre-migrate: %w", err)
	}
	// Eski geliştirme veritabanında da kartları ve geçmişi SQL ile birlikte taşı.
	if db.Migrator().HasTable("quiz_teams") {
		if err := db.Transaction(func(tx *gorm.DB) error {
			files := []string{"0010_competition_teams.sql"}
			if !tx.Migrator().HasTable("competitions") {
				files = append([]string{"0009_competitions.sql"}, files...)
			}
			for _, file := range files {
				sql, err := migrationFS.ReadFile("migrations/" + file)
				if err != nil {
					return err
				}
				if err := tx.Exec(string(sql)).Error; err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			return fmt.Errorf("migrate competition teams: %w", err)
		}
	}
	// AutoMigrate eski geliştirme veritabanındaki sütunları kendiliğinden silmez.
	if db.Migrator().HasColumn("quizzes", "default_join_mode") {
		sql, err := migrationFS.ReadFile("migrations/0011_drop_default_join_mode.sql")
		if err != nil {
			return fmt.Errorf("read quiz migration: %w", err)
		}
		if err := db.Exec(string(sql)).Error; err != nil {
			return fmt.Errorf("migrate quizzes: %w", err)
		}
	}
	// Dolu tabloda varsayılansız NOT NULL sütunu AutoMigrate ekleyemez.
	for _, table := range []string{"quizzes", "competitions"} {
		if err := db.Exec(`ALTER TABLE IF EXISTS ` + table + ` ADD COLUMN IF NOT EXISTS grand_final boolean NOT NULL DEFAULT true`).Error; err != nil {
			return fmt.Errorf("pre-migrate %s: %w", table, err)
		}
	}
	// gen_random_uuid() PostgreSQL 13+ çekirdeğindedir; eklenti gerekmez.
	if err := db.AutoMigrate(All()...); err != nil {
		return fmt.Errorf("auto migrate: %w", err)
	}
	for _, stmt := range schemaExtras() {
		if err := db.Exec(stmt).Error; err != nil {
			return fmt.Errorf("schema extra %q: %w", firstLine(stmt), err)
		}
	}
	return nil
}

// accountsPreMigrate tek hesaplı eski şemayı çok hesaplıya taşır (S42; üretimde 0002_accounts.sql).
// Mevcut içerik ilk kullanıcıya atanır. Taze veritabanında ve ikinci çalıştırmada no-op'tur.
const accountsPreMigrate = `DO $$ BEGIN
IF to_regclass('quizzes') IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'quizzes' AND column_name = 'owner_id') THEN
  ALTER TABLE quizzes ADD COLUMN owner_id uuid;
  UPDATE quizzes SET owner_id = (SELECT id FROM users ORDER BY created_at, id LIMIT 1);
  ALTER TABLE themes ADD COLUMN owner_id uuid;
  UPDATE themes SET owner_id = (SELECT id FROM users ORDER BY created_at, id LIMIT 1);
  ALTER TABLE media_assets RENAME COLUMN uploaded_by TO owner_id;
  UPDATE media_assets SET owner_id = (SELECT id FROM users ORDER BY created_at, id LIMIT 1);
  ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS fk_media_assets_uploaded_by;
  DROP INDEX IF EXISTS users_single_row;
  DROP INDEX IF EXISTS themes_name_key;
  DROP INDEX IF EXISTS quizzes_updated_idx;
END IF;
END $$`

func firstLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, '\n'); i > 0 {
		return s[:i]
	}
	if len(s) > 80 {
		return s[:80]
	}
	return s
}

// addConstraint kısıtı yalnızca yoksa ekleyen idempotent DO bloğu üretir.
func addConstraint(table, name, def string) string {
	return fmt.Sprintf(`DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '%s' AND conrelid = '%s'::regclass) THEN
  ALTER TABLE %s ADD CONSTRAINT %s %s;
END IF;
END $$`, name, table, table, name, def)
}

func fk(table, column, refTable, onDelete string) string {
	name := fmt.Sprintf("fk_%s_%s", table, column)
	def := fmt.Sprintf("FOREIGN KEY (%s) REFERENCES %s(id)", column, refTable)
	if onDelete != "" {
		def += " ON DELETE " + onDelete
	}
	return addConstraint(table, name, def)
}

func check(table, name, expr string) string {
	return addConstraint(table, "chk_"+table+"_"+name, "CHECK ("+expr+")")
}

// videoIDCheck YouTube kimliği biçimi; videoRangeCheck isteğe bağlı oynatma aralığı (saniye, ≤ 24 saat).
const (
	videoIDCheck    = `video_id IS NULL OR video_id ~ '^[A-Za-z0-9_-]{11}$'`
	videoRangeCheck = `(video_start_sec IS NULL OR video_start_sec BETWEEN 0 AND 86400) AND ` +
		`(video_end_sec IS NULL OR video_end_sec BETWEEN 1 AND 86400) AND ` +
		`(video_start_sec IS NULL OR video_end_sec IS NULL OR video_end_sec > video_start_sec)`
	audioRangeCheck = `(audio_start_sec IS NULL OR audio_start_sec BETWEEN 0 AND 86400) AND ` +
		`(audio_end_sec IS NULL OR audio_end_sec BETWEEN 1 AND 86400) AND ` +
		`(audio_start_sec IS NULL OR audio_end_sec IS NULL OR audio_end_sec > audio_start_sec)`
)

func inList(col string, vals ...string) string {
	q := make([]string, len(vals))
	for i, v := range vals {
		q[i] = "'" + v + "'"
	}
	return col + " IN (" + strings.Join(q, ",") + ")"
}

func teamColors() []string {
	out := make([]string, 0, 20)
	for i := 1; i <= 20; i++ {
		out = append(out, fmt.Sprintf("team-%d", i))
	}
	return out
}

// teamShapes DESIGN.md §3.1.4'teki 10 temel şekil, aynı sırayla.
var teamShapes = []string{"circle", "square", "triangle", "diamond", "plus", "star", "triangle_down", "cross", "pentagon", "half_disc"}

func schemaExtras() []string {
	modes := []string{ModePlayers, ModeHost, ModeBoth}
	s := []string{
		// score_events.seq: BIGSERIAL, global ekleme sırası.
		`ALTER TABLE score_events ADD COLUMN IF NOT EXISTS seq BIGSERIAL NOT NULL`,
		`ALTER TABLE quizzes ALTER COLUMN players_enabled SET DEFAULT true`,
		`ALTER TABLE quizzes ALTER COLUMN grand_final SET DEFAULT true`,
		`ALTER TABLE game_sessions ADD COLUMN IF NOT EXISTS rev BIGINT NOT NULL DEFAULT 1`,

		// --- users
		`CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email)`,
		check("users", "ui_locale", "ui_locale IS NULL OR "+inList("ui_locale", LocaleTR, LocaleEN)),

		`CREATE UNIQUE INDEX IF NOT EXISTS users_one_platform_owner ON users (is_platform_owner) WHERE is_platform_owner`,

		check("users", "duty", inList("duty", Duties...)),
		check("users", "plan", inList("plan", Plans...)),

		// --- account_overrides
		fk("account_overrides", "user_id", "users", "CASCADE"),
		fk("account_overrides", "created_by", "users", "RESTRICT"),
		check("account_overrides", "capability", inList("capability", AccountCapabilities...)),
		check("account_overrides", "value", "CASE WHEN value IS NULL THEN capability = 'open_games' WHEN capability IN ('explore','share') THEN value IN (0,1) ELSE value >= 0 END"),
		`CREATE UNIQUE INDEX IF NOT EXISTS account_overrides_one_per_kind ON account_overrides (user_id, capability, (expires_at IS NULL))`,

		// --- account_notifications
		fk("account_notifications", "user_id", "users", "CASCADE"),
		`CREATE INDEX IF NOT EXISTS account_notifications_user_idx ON account_notifications (user_id, id DESC)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS account_notifications_quiz_copied_key ON account_notifications (user_id, (data ->> 'quiz_id')) WHERE kind = '` + NotifyQuizCopied + `' AND read_at IS NULL`,

		// --- site_settings
		check("site_settings", "single", "id = 1"),
		check("site_settings", "media_quota", "media_quota_mb >= 0"),

		// --- platform_events
		fk("platform_events", "actor_id", "users", "RESTRICT"),
		fk("platform_events", "account_id", "users", "RESTRICT"),
		check("platform_events", "source", inList("source", PlatformSourcePanel, PlatformSourceCommand, PlatformSourceLink)),
		check("platform_events", "actor", "(source = 'panel') = (actor_id IS NOT NULL)"),
		// Hesap silme olmadığından puan olaylarındaki silme istisnası burada yoktur.
		`CREATE OR REPLACE FUNCTION sorla_platform_events_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'platform_events is append-only (%)', TG_OP USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql`,
		`CREATE OR REPLACE TRIGGER platform_events_immutable BEFORE UPDATE OR DELETE ON platform_events
FOR EACH ROW EXECUTE FUNCTION sorla_platform_events_immutable()`,
		`CREATE OR REPLACE TRIGGER platform_events_no_truncate BEFORE TRUNCATE ON platform_events
FOR EACH STATEMENT EXECUTE FUNCTION sorla_platform_events_immutable()`,

		// --- account_links
		fk("account_links", "user_id", "users", "CASCADE"),
		`CREATE UNIQUE INDEX IF NOT EXISTS account_links_link_hash_key ON account_links (link_hash)`,

		// --- admin_sessions
		fk("admin_sessions", "user_id", "users", "CASCADE"),
		`CREATE UNIQUE INDEX IF NOT EXISTS admin_sessions_token_hash_key ON admin_sessions (token_hash)`,
		`CREATE INDEX IF NOT EXISTS admin_sessions_user_idx ON admin_sessions (user_id)`,

		// --- account_requests
		check("account_requests", "place", inList("place", AccountPlaces...)),
		check("account_requests", "locale", inList("locale", LocaleTR, LocaleEN)),
		`CREATE UNIQUE INDEX IF NOT EXISTS account_requests_email_key ON account_requests (email)`,

		// --- feedback_messages
		fk("feedback_messages", "user_id", "users", "CASCADE"),
		check("feedback_messages", "kind", inList("kind", FeedbackKinds...)),
		`CREATE INDEX IF NOT EXISTS feedback_messages_user_idx ON feedback_messages (user_id)`,
		`CREATE INDEX IF NOT EXISTS feedback_messages_open_idx ON feedback_messages (created_at) WHERE resolved_at IS NULL`,

		// --- media_assets
		check("media_assets", "kind", inList("kind", "image", "audio", "font")),
		`CREATE UNIQUE INDEX IF NOT EXISTS media_assets_storage_key_key ON media_assets (storage_key)`,
		`CREATE INDEX IF NOT EXISTS media_assets_sha256_idx ON media_assets (sha256)`,
		fk("media_assets", "owner_id", "users", "RESTRICT"),
		`CREATE INDEX IF NOT EXISTS media_assets_owner_idx ON media_assets (owner_id, created_at DESC, id DESC)`,

		// --- themes
		// Tema adı hesap içinde benzersizdir; sistem temaları (owner_id NULL) kendi aralarında.
		`CREATE UNIQUE INDEX IF NOT EXISTS themes_name_key ON themes (owner_id, name) NULLS NOT DISTINCT`,
		fk("themes", "owner_id", "users", "RESTRICT"),
		check("themes", "style", inList("style", ThemeStyles...)),
		check("theme_assets", "kind", inList("kind", "logo", "background_image", "font_regular", "font_bold",
			"sound_join", "sound_question", "sound_start", "sound_tick", "sound_tick_end", "sound_lock",
			"sound_answer", "sound_correct", "sound_wrong", "sound_board", "sound_stage", "sound_final", "sound_offline")),
		`CREATE UNIQUE INDEX IF NOT EXISTS theme_assets_theme_kind_key ON theme_assets (theme_id, kind)`,
		fk("theme_assets", "theme_id", "themes", "CASCADE"),
		fk("theme_assets", "media_asset_id", "media_assets", "RESTRICT"),

		// --- quizzes
		check("quizzes", "content_locales", "cardinality(content_locales) BETWEEN 1 AND 2 AND content_locales <@ ARRAY['tr','en']::text[]"),
		check("quizzes", "default_locale", inList("default_locale", LocaleTR, LocaleEN)+" AND default_locale = ANY(content_locales)"),
		check("quizzes", "answer_mode", inList("answer_mode", modes...)),
		fk("quizzes", "theme_id", "themes", "SET NULL"),
		fk("quizzes", "cover_asset_id", "media_assets", "RESTRICT"),
		fk("quizzes", "owner_id", "users", "RESTRICT"),
		`CREATE INDEX IF NOT EXISTS quizzes_owner_updated_idx ON quizzes (owner_id, updated_at DESC, id DESC)`,
		fk("quizzes", "removed_by", "users", "RESTRICT"),
		check("quizzes", "visibility", inList("visibility", VisibilityPrivate, VisibilityPublic)),
		check("quizzes", "category", inList("category", QuizCategories...)),
		check("quizzes", "audience", inList("audience", QuizAudiences...)),
		check("quizzes", "removed_reason", inList("removed_reason", RemovalReasons...)),
		check("quizzes", "public", "visibility <> 'public' OR (category IS NOT NULL AND audience IS NOT NULL AND shared_at IS NOT NULL AND removed_at IS NULL AND NOT is_demo)"),
		`CREATE INDEX IF NOT EXISTS quizzes_public_shared_idx ON quizzes (shared_at DESC, id DESC) WHERE visibility = 'public'`,

		// --- quiz_copies
		fk("quiz_copies", "source_quiz_id", "quizzes", "CASCADE"),
		fk("quiz_copies", "account_id", "users", "RESTRICT"),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintQuizCopyRequest + ` ON quiz_copies (account_id, request_id)`,
		`CREATE INDEX IF NOT EXISTS quiz_copies_source_idx ON quiz_copies (source_quiz_id, account_id)`,

		// --- quiz_reports
		fk("quiz_reports", "quiz_id", "quizzes", "CASCADE"),
		fk("quiz_reports", "reporter_id", "users", "RESTRICT"),
		fk("quiz_reports", "closed_by", "users", "RESTRICT"),
		check("quiz_reports", "reason", inList("reason", RemovalReasons...)),
		check("quiz_reports", "closed", "(closed_at IS NULL AND closed_by IS NULL AND outcome IS NULL) OR (closed_at IS NOT NULL AND closed_by IS NOT NULL AND outcome IS NOT NULL AND "+inList("outcome", ReportDismissed, ReportRemoved)+")"),
		`CREATE UNIQUE INDEX IF NOT EXISTS quiz_reports_open_key ON quiz_reports (quiz_id, reporter_id) WHERE closed_at IS NULL`,
		`CREATE INDEX IF NOT EXISTS quiz_reports_quiz_idx ON quiz_reports (quiz_id, created_at DESC, id DESC)`,

		// --- competition_teams
		fk("competition_teams", "competition_id", "competitions", "CASCADE"),
		fk("competition_teams", "logo_asset_id", "media_assets", "RESTRICT"),
		check("competition_teams", "color", inList("color", teamColors()...)),
		check("competition_teams", "shape", inList("shape", teamShapes...)),
		check("competition_teams", "fill", inList("fill", "solid", "ring")),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintCompetitionTeamJoinCode + ` ON competition_teams (join_code)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS competition_teams_competition_position_key ON competition_teams (competition_id, position)`,

		// --- competitions
		`ALTER TABLE competitions ALTER COLUMN players_enabled SET DEFAULT true`,
		`ALTER TABLE competitions ALTER COLUMN grand_final SET DEFAULT true`,
		fk("competitions", "owner_id", "users", "RESTRICT"),
		fk("competitions", "theme_id", "themes", "SET NULL"),
		fk("competitions", "cover_asset_id", "media_assets", "RESTRICT"),
		fk("competitions", "tiebreak_quiz_id", "quizzes", "RESTRICT"),
		check("competitions", "content_locales", "cardinality(content_locales) BETWEEN 1 AND 2 AND content_locales <@ ARRAY['tr','en']::text[]"),
		check("competitions", "default_locale", inList("default_locale", LocaleTR, LocaleEN)+" AND default_locale = ANY(content_locales)"),
		check("competitions", "answer_mode", inList("answer_mode", modes...)),
		`CREATE INDEX IF NOT EXISTS competitions_owner_updated_idx ON competitions (owner_id, updated_at DESC, id)`,

		// --- competition_stages
		fk("competition_stages", "competition_id", "competitions", "CASCADE"),
		fk("competition_stages", "quiz_id", "quizzes", "RESTRICT"),
		check("competition_stages", "answer_mode", "answer_mode IS NULL OR "+inList("answer_mode", modes...)),
		check("competition_stages", "question_count", "question_count IS NULL OR question_count >= 1"),
		check("competition_stages", "advance_count", "advance_count IS NULL OR advance_count >= 1"),
		check("competition_stages", "carry_points", "NOT carry_points OR advance_count IS NOT NULL"),
		`CREATE UNIQUE INDEX IF NOT EXISTS competition_stages_competition_position_key ON competition_stages (competition_id, position)`,
		`CREATE INDEX IF NOT EXISTS competition_stages_quiz_idx ON competition_stages (quiz_id)`,

		// --- games
		fk("games", "competition_id", "competitions", "CASCADE"),
		fk("games", "demo_owner_id", "users", "RESTRICT"),
		check("games", "demo_owner", "demo_owner_id IS NULL OR is_demo"),
		check("games", "source_mode", "(quiz_id IS NOT NULL AND join_mode = 'open') OR (competition_id IS NOT NULL AND join_mode = 'teams')"),
		check("games", "source", "(quiz_id IS NULL) <> (competition_id IS NULL)"),
		// Eski geliştirme veritabanındaki indeksler demoyu ayırmaz: yeniden kurulmak üzere silinir.
		`DO $$ BEGIN
IF pg_get_indexdef(to_regclass('` + ConstraintGameOpenPerQuiz + `')) NOT LIKE '%is_demo%' THEN
  DROP INDEX ` + ConstraintGameOpenPerQuiz + `, ` + ConstraintGameOpenPerCompetition + `;
END IF;
END $$`,
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintGameOpenPerCompetition + ` ON games (competition_id) WHERE status = 'open' AND NOT is_demo`,
		`CREATE INDEX IF NOT EXISTS games_competition_started_idx ON games (competition_id, started_at DESC)`,
		fk("games", "quiz_id", "quizzes", "CASCADE"),
		fk("games", "theme_id", "themes", "SET NULL"),
		check("games", "join_mode", inList("join_mode", JoinOpen, JoinTeams)),
		check("games", "status", inList("status", GameOpen, GameFinished)),
		check("games", "max_teams", "max_teams BETWEEN 2 AND 100"),
		check("games", "pin", "(join_mode = 'teams' AND pin IS NULL) OR (join_mode = 'open' AND (status <> 'open' OR pin ~ '^[0-9]{6}$'))"),
		check("games", "answer_mode", inList("answer_mode", modes...)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintGameOpenPerQuiz + ` ON games (quiz_id) WHERE status = 'open' AND NOT is_demo`,
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintGamePIN + ` ON games (pin) WHERE status = 'open'`,
		`CREATE INDEX IF NOT EXISTS games_quiz_started_idx ON games (quiz_id, started_at DESC)`,

		// --- game_stages
		fk("game_stages", "game_id", "games", "CASCADE"),
		`CREATE UNIQUE INDEX IF NOT EXISTS game_stages_game_position_key ON game_stages (game_id, position)`,
		check("game_stages", "answer_mode", "answer_mode IS NULL OR "+inList("answer_mode", modes...)),
		check("game_stages", "advance_count", "advance_count IS NULL OR advance_count >= 1"),
		check("game_stages", "status", inList("status", StagePending, StageLive, StageCompleted)),

		// --- game_teams
		fk("game_teams", "game_id", "games", "CASCADE"),
		fk("game_teams", "competition_team_id", "competition_teams", "SET NULL"),
		fk("game_teams", "logo_asset_id", "media_assets", "RESTRICT"),
		check("game_teams", "color", inList("color", teamColors()...)),
		check("game_teams", "shape", inList("shape", teamShapes...)),
		check("game_teams", "fill", inList("fill", "solid", "ring")),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintGameTeamName + ` ON game_teams (game_id, name_key) WHERE name_key IS NOT NULL`,
		`CREATE INDEX IF NOT EXISTS game_teams_game_idx ON game_teams (game_id)`,
		`CREATE INDEX IF NOT EXISTS game_teams_competition_team_idx ON game_teams (competition_team_id)`,

		// --- stage_teams
		fk("stage_teams", "stage_id", "game_stages", "CASCADE"),
		fk("stage_teams", "team_id", "game_teams", "CASCADE"),
		check("stage_teams", "status", inList("status", StageTeamActive, StageTeamWithdrawn, StageTeamAdvanced, StageTeamEliminated)),
		check("stage_teams", "entry", inList("entry", EntryManual, EntryAdvanced)),
		check("stage_teams", "withdrawn_by", "withdrawn_by IS NULL OR "+inList("withdrawn_by", ActorHost, ActorAdmin)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintStageTeamUnique + ` ON stage_teams (stage_id, team_id)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS stage_teams_stage_position_key ON stage_teams (stage_id, position)`,
		`CREATE INDEX IF NOT EXISTS stage_teams_team_idx ON stage_teams (team_id)`,

		// --- questions
		fk("questions", "quiz_id", "quizzes", "CASCADE"),
		fk("questions", "audio_asset_id", "media_assets", "RESTRICT"),
		fk("questions", "image_asset_id", "media_assets", "RESTRICT"),
		fk("questions", "theme_id", "themes", "SET NULL"),
		`CREATE UNIQUE INDEX IF NOT EXISTS questions_quiz_position_key ON questions (quiz_id, position)`,
		// Tip listesi genişledi: eski geliştirme şemasındaki kısıt yeniden kurulur (üretimde 0016).
		`DO $$ BEGIN
IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_questions_type'
  AND conrelid = 'questions'::regclass AND pg_get_constraintdef(oid) NOT LIKE '%versus%') THEN
  ALTER TABLE questions DROP CONSTRAINT chk_questions_type;
END IF;
END $$`,
		check("questions", "type", inList("type", "multiple_choice", "true_false", "numeric", "versus")),
		// Süre sınırı 1 saate çıktı: eski geliştirme şemasındaki kısıt yeniden kurulur (üretimde 0019).
		`DO $$ BEGIN
IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_questions_time_limit_sec'
  AND conrelid = 'questions'::regclass AND pg_get_constraintdef(oid) NOT LIKE '%3600%') THEN
  ALTER TABLE questions DROP CONSTRAINT chk_questions_time_limit_sec;
END IF;
END $$`,
		check("questions", "time_limit_sec", "time_limit_sec BETWEEN 5 AND 3600"),
		check("questions", "points", "points BETWEEN 1 AND 10000"),
		check("questions", "correct_value", "(type = 'numeric') = (correct_value IS NOT NULL)"),
		check("questions", "answer_mode", "answer_mode IS NULL OR "+inList("answer_mode", modes...)),
		// media yerleşimi sonradan eklendi: eski geliştirme şemasındaki kısıt yeniden kurulur (üretimde 0013).
		`DO $$ BEGIN
IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_questions_image_layout'
  AND conrelid = 'questions'::regclass AND pg_get_constraintdef(oid) NOT LIKE '%media%') THEN
  ALTER TABLE questions DROP CONSTRAINT chk_questions_image_layout;
END IF;
END $$`,
		check("questions", "image_layout", inList("image_layout", "side", "below", "media")),
		check("questions", "text_size", inList("text_size", "normal", "large", "huge")),
		check("questions", "font", inList("font", "theme", "system", "nunito", "lexend", "lora", "fredoka")),
		check("questions", "video_id", videoIDCheck),
		check("questions", "media", "video_id IS NULL OR image_asset_id IS NULL"),
		check("questions", "video_range", videoRangeCheck),
		check("questions", "audio_range", audioRangeCheck),

		// --- options
		fk("options", "question_id", "questions", "CASCADE"),
		fk("options", "audio_asset_id", "media_assets", "RESTRICT"),
		check("options", "position", "position BETWEEN 0 AND 5"),
		check("options", "audio_range", audioRangeCheck),
		`CREATE UNIQUE INDEX IF NOT EXISTS options_question_position_key ON options (question_id, position)`,
		// Birden çok doğru şık serbest (önceden tekti; eski şemada kaldırılır, üretimde 0006).
		`DROP INDEX IF EXISTS options_one_correct_per_question`,

		// --- game_questions
		fk("game_questions", "game_id", "games", "CASCADE"),
		fk("game_questions", "stage_id", "game_stages", "CASCADE"),
		fk("game_questions", "source_question_id", "questions", "SET NULL"),
		fk("game_questions", "audio_asset_id", "media_assets", "RESTRICT"),
		fk("game_questions", "image_asset_id", "media_assets", "RESTRICT"),
		fk("game_questions", "theme_id", "themes", "SET NULL"),
		`CREATE UNIQUE INDEX IF NOT EXISTS game_questions_stage_position_key ON game_questions (stage_id, position)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS game_questions_pool_position_key ON game_questions (game_id, position) WHERE stage_id IS NULL`,
		// Tip listesi genişledi: eski geliştirme şemasındaki kısıt yeniden kurulur (üretimde 0016).
		`DO $$ BEGIN
IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_game_questions_type'
  AND conrelid = 'game_questions'::regclass AND pg_get_constraintdef(oid) NOT LIKE '%versus%') THEN
  ALTER TABLE game_questions DROP CONSTRAINT chk_game_questions_type;
END IF;
END $$`,
		check("game_questions", "type", inList("type", "multiple_choice", "true_false", "numeric", "versus")),
		check("game_questions", "answer_mode", "answer_mode IS NULL OR "+inList("answer_mode", modes...)),
		// media yerleşimi sonradan eklendi: eski geliştirme şemasındaki kısıt yeniden kurulur (üretimde 0013).
		`DO $$ BEGIN
IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_game_questions_image_layout'
  AND conrelid = 'game_questions'::regclass AND pg_get_constraintdef(oid) NOT LIKE '%media%') THEN
  ALTER TABLE game_questions DROP CONSTRAINT chk_game_questions_image_layout;
END IF;
END $$`,
		check("game_questions", "image_layout", inList("image_layout", "side", "below", "media")),
		check("game_questions", "text_size", inList("text_size", "normal", "large", "huge")),
		check("game_questions", "font", inList("font", "theme", "system", "nunito", "lexend", "lora", "fredoka")),
		check("game_questions", "correct_value", "(type = 'numeric') = (correct_value IS NOT NULL)"),
		check("game_questions", "video_id", videoIDCheck),
		check("game_questions", "media", "video_id IS NULL OR image_asset_id IS NULL"),
		check("game_questions", "video_range", videoRangeCheck),
		check("game_questions", "audio_range", audioRangeCheck),

		// --- game_options
		fk("game_options", "game_question_id", "game_questions", "CASCADE"),
		fk("game_options", "audio_asset_id", "media_assets", "RESTRICT"),
		check("game_options", "position", "position BETWEEN 0 AND 5"),
		check("game_options", "audio_range", audioRangeCheck),
		`CREATE UNIQUE INDEX IF NOT EXISTS game_options_question_position_key ON game_options (game_question_id, position)`,
		// Birden çok doğru şık serbest (önceden tekti; eski şemada kaldırılır, üretimde 0006).
		`DROP INDEX IF EXISTS game_options_one_correct_per_question`,

		// --- host_sessions
		fk("host_sessions", "game_id", "games", "CASCADE"),
		check("host_sessions", "origin", inList("origin", OriginAdmin, OriginPairing)),
		fk("host_sessions", "paired_by", "host_sessions", "SET NULL"),
		`CREATE INDEX IF NOT EXISTS host_sessions_game_idx ON host_sessions (game_id)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS host_sessions_token_hash_key ON host_sessions (token_hash)`,

		// --- game_sessions
		fk("game_sessions", "game_id", "games", "CASCADE"),
		fk("game_sessions", "stage_id", "game_stages", "CASCADE"),
		fk("game_sessions", "created_by_host_session", "host_sessions", "SET NULL"),
		// slide_shown sonradan eklendi: eski geliştirme şemasındaki kısıt yeniden kurulur (üretimde 0005).
		`DO $$ BEGIN
IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_game_sessions_status'
  AND conrelid = 'game_sessions'::regclass AND pg_get_constraintdef(oid) NOT LIKE '%slide_shown%') THEN
  ALTER TABLE game_sessions DROP CONSTRAINT chk_game_sessions_status;
END IF;
END $$`,
		check("game_sessions", "status", inList("status", StatusLobby, StatusQuestionShown, StatusSlideShown, StatusAnswering, StatusPaused,
			StatusLocked, StatusRevealed, StatusScoreboard, StatusStageResults, StatusFinished, StatusAborted)),
		check("game_sessions", "audio_track", "audio_track IS NULL OR audio_track BETWEEN 0 AND 6"),
		check("game_sessions", "zoom", inList("zoom", ZoomNone, ZoomText, ZoomMedia)),
		// Büyük final adımları sonradan eklendi (üretimde 0027).
		`DO $$ BEGIN
IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_game_sessions_final_view'
  AND conrelid = 'game_sessions'::regclass AND pg_get_constraintdef(oid) NOT LIKE '%curtain%') THEN
  ALTER TABLE game_sessions DROP CONSTRAINT chk_game_sessions_final_view;
END IF;
END $$`,
		check("game_sessions", "final_view", inList("final_view", FinalCurtain, FinalRace, FinalThird, FinalSecond, FinalFirst,
			FinalPodium, FinalHardest, FinalFastest, FinalStreak)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintSessionOnePerGame + ` ON game_sessions (game_id) WHERE status NOT IN ('finished','aborted')`,
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintSessionStageFinished + ` ON game_sessions (stage_id) WHERE status = 'finished'`,
		`CREATE INDEX IF NOT EXISTS game_sessions_status_idx ON game_sessions (status)`,

		// --- ara slaytlar
		fk("quiz_slides", "quiz_id", "quizzes", "CASCADE"),
		fk("quiz_slides", "after_question_id", "questions", "SET NULL"),
		fk("quiz_slides", "image_asset_id", "media_assets", "RESTRICT"),
		fk("quiz_slides", "theme_id", "themes", "SET NULL"),
		check("quiz_slides", "video_id", videoIDCheck),
		check("quiz_slides", "media", "video_id IS NULL OR image_asset_id IS NULL"),
		check("quiz_slides", "video_range", videoRangeCheck),
		`CREATE INDEX IF NOT EXISTS quiz_slides_quiz_idx ON quiz_slides (quiz_id)`,
		fk("game_slides", "game_id", "games", "CASCADE"),
		fk("game_slides", "stage_id", "game_stages", "CASCADE"),
		fk("game_slides", "after_game_question_id", "game_questions", "CASCADE"),
		fk("game_slides", "image_asset_id", "media_assets", "RESTRICT"),
		fk("game_slides", "theme_id", "themes", "SET NULL"),
		check("game_slides", "video_id", videoIDCheck),
		check("game_slides", "media", "video_id IS NULL OR image_asset_id IS NULL"),
		check("game_slides", "video_range", videoRangeCheck),
		`CREATE INDEX IF NOT EXISTS game_slides_stage_idx ON game_slides (stage_id)`,
		fk("session_slides", "session_id", "game_sessions", "CASCADE"),
		fk("session_slides", "game_slide_id", "game_slides", "CASCADE"),
		fk("game_sessions", "current_slide_id", "game_slides", "SET NULL"),

		// --- session_questions
		fk("session_questions", "session_id", "game_sessions", "CASCADE"),
		fk("session_questions", "game_question_id", "game_questions", "RESTRICT"),
		check("session_questions", "status", inList("status", SQShown, SQAnswering, SQLocked, SQRevealed, SQSkipped, SQVoided)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintSQSessionQuestion + ` ON session_questions (session_id, game_question_id)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS session_questions_session_ordinal_key ON session_questions (session_id, ordinal)`,
		`CREATE INDEX IF NOT EXISTS session_questions_question_idx ON session_questions (game_question_id)`,
		// current_sq_id FK'sı session_questions oluştuktan sonra eklenir (döngüsel referans).
		fk("game_sessions", "current_sq_id", "session_questions", ""),

		// --- answers
		fk("answers", "session_id", "game_sessions", "CASCADE"),
		fk("answers", "sq_id", "session_questions", "CASCADE"),
		fk("answers", "team_id", "game_teams", "RESTRICT"),
		fk("answers", "option_id", "game_options", "RESTRICT"),
		check("answers", "source", inList("source", SourcePlayer, SourceHost)),
		check("answers", "choice", "(option_id IS NULL) <> (numeric_value IS NULL)"),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintAnswerOneValid + ` ON answers (sq_id, team_id) WHERE voided_at IS NULL`,
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintAnswerRequest + ` ON answers (session_id, request_id)`,
		`CREATE INDEX IF NOT EXISTS answers_sq_voided_idx ON answers (sq_id, voided_at)`,

		// --- "O mu bu mu" (PC §3.8b, üretimde 0016)
		fk("question_entries", "question_id", "questions", "CASCADE"),
		fk("question_entries", "image_asset_id", "media_assets", "RESTRICT"),
		check("question_entries", "position", "position BETWEEN 0 AND 15"),
		`CREATE UNIQUE INDEX IF NOT EXISTS question_entries_question_position_key ON question_entries (question_id, position)`,
		fk("game_entries", "game_question_id", "game_questions", "CASCADE"),
		fk("game_entries", "image_asset_id", "media_assets", "RESTRICT"),
		check("game_entries", "position", "position BETWEEN 0 AND 15"),
		`CREATE UNIQUE INDEX IF NOT EXISTS game_entries_question_position_key ON game_entries (game_question_id, position)`,
		`CREATE INDEX IF NOT EXISTS game_entries_image_idx ON game_entries (image_asset_id) WHERE image_asset_id IS NOT NULL`,
		fk("versus_matches", "sq_id", "session_questions", "CASCADE"),
		fk("versus_matches", "entry_a_id", "game_entries", "RESTRICT"),
		fk("versus_matches", "entry_b_id", "game_entries", "RESTRICT"),
		fk("versus_matches", "winner_entry_id", "game_entries", "RESTRICT"),
		check("versus_matches", "round", "round BETWEEN 1 AND 4 AND slot BETWEEN 0 AND 7"),
		check("versus_matches", "status", inList("status", MatchPending, MatchOpen, MatchClosed, MatchDecided)),
		check("versus_matches", "decided_by", "decided_by IS NULL OR "+inList("decided_by", DecidedVotes, DecidedCoin, DecidedHost, DecidedBye)),
		check("versus_matches", "decided", "(status = 'decided') = (winner_entry_id IS NOT NULL) AND (status = 'decided') = (decided_by IS NOT NULL)"),
		`CREATE UNIQUE INDEX IF NOT EXISTS versus_matches_sq_round_slot_key ON versus_matches (sq_id, round, slot)`,
		fk("game_sessions", "current_match_id", "versus_matches", "SET NULL"),
		fk("versus_votes", "match_id", "versus_matches", "CASCADE"),
		fk("versus_votes", "team_id", "game_teams", "RESTRICT"),
		fk("versus_votes", "entry_id", "game_entries", "RESTRICT"),
		check("versus_votes", "source", inList("source", SourcePlayer, SourceHost)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintVoteOneValid + ` ON versus_votes (match_id, team_id) WHERE voided_at IS NULL`,
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintVoteRequest + ` ON versus_votes (match_id, request_id)`,
		`CREATE INDEX IF NOT EXISTS versus_votes_team_idx ON versus_votes (team_id)`,

		// --- score_events
		fk("score_events", "session_id", "game_sessions", "CASCADE"),
		fk("score_events", "stage_id", "game_stages", "CASCADE"),
		fk("score_events", "team_id", "game_teams", "RESTRICT"),
		fk("score_events", "sq_id", "session_questions", ""),
		fk("score_events", "reverses_event_id", "score_events", ""),
		`CREATE UNIQUE INDEX IF NOT EXISTS score_events_seq_key ON score_events (seq)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintScoreReverses + ` ON score_events (reverses_event_id)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintScoreIdempotency + ` ON score_events (idempotency_key)`,
		check("score_events", "kind", inList("kind", ScoreKindAnswer, ScoreKindManual, ScoreKindReversal, ScoreKindCarryIn)),
		check("score_events", "delta", "delta <> 0 AND delta BETWEEN -100000 AND 100000"),
		check("score_events", "reversal_ref", "kind <> 'reversal' OR reverses_event_id IS NOT NULL"),
		check("score_events", "reason", "kind NOT IN ('manual','reversal') OR (reason IS NOT NULL AND char_length(reason) BETWEEN 1 AND 200)"),
		check("score_events", "actor_type", inList("actor_type", ActorSystem, ActorHost, ActorAdmin)),
		`CREATE INDEX IF NOT EXISTS score_events_session_team_idx ON score_events (session_id, team_id)`,
		`CREATE INDEX IF NOT EXISTS score_events_stage_team_idx ON score_events (stage_id, team_id)`,
		`CREATE INDEX IF NOT EXISTS score_events_sq_idx ON score_events (sq_id)`,
		// Değişmezlik (PC §3.14): UPDATE her koşulda, DELETE yalnızca sorla.allow_purge = 'on'
		// değilse reddedilir. TRUNCATE de aynı bayrağa bağlanır (satır tetikleyicisini atlatmasın diye).
		`CREATE OR REPLACE FUNCTION sorla_score_events_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') AND current_setting('sorla.allow_purge', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'score_events is append-only (%)', TG_OP USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql`,
		`CREATE OR REPLACE TRIGGER score_events_immutable BEFORE UPDATE OR DELETE ON score_events
FOR EACH ROW EXECUTE FUNCTION sorla_score_events_immutable()`,
		`CREATE OR REPLACE TRIGGER score_events_no_truncate BEFORE TRUNCATE ON score_events
FOR EACH STATEMENT EXECUTE FUNCTION sorla_score_events_immutable()`,

		// --- player_devices
		fk("player_devices", "team_id", "game_teams", "CASCADE"),
		fk("player_devices", "game_id", "games", "CASCADE"),
		`CREATE UNIQUE INDEX IF NOT EXISTS player_devices_token_hash_key ON player_devices (token_hash)`,
		`CREATE INDEX IF NOT EXISTS player_devices_team_idx ON player_devices (team_id)`,

		// --- access_tickets
		fk("access_tickets", "game_id", "games", "CASCADE"),
		fk("access_tickets", "created_by_host_session", "host_sessions", "CASCADE"),
		check("access_tickets", "kind", inList("kind", TicketDisplay, TicketHostPair)),
		`CREATE UNIQUE INDEX IF NOT EXISTS access_tickets_ticket_hash_key ON access_tickets (ticket_hash)`,
		`CREATE INDEX IF NOT EXISTS access_tickets_host_idx ON access_tickets (created_by_host_session, kind)`,

		// --- display_sessions
		fk("display_sessions", "game_id", "games", "CASCADE"),
		fk("display_sessions", "created_by_host_session", "host_sessions", "SET NULL"),
		`CREATE UNIQUE INDEX IF NOT EXISTS display_sessions_token_hash_key ON display_sessions (token_hash)`,

		// --- session_transitions
		fk("session_transitions", "session_id", "game_sessions", "CASCADE"),
		check("session_transitions", "actor_type", "actor_type IS NULL OR "+inList("actor_type", ActorHost, ActorSystem, ActorAdmin)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintTransitionRequest + ` ON session_transitions (session_id, request_id)`,
		`CREATE INDEX IF NOT EXISTS session_transitions_session_idx ON session_transitions (session_id, version_after)`,

		// --- sorgu index'leri (0008): canlı durumda son oturum, display listesi, idempotency araması,
		// grup silme kontrolü ve oyunla büyüyen tablolarda medya kullanım sayımı.
		`CREATE INDEX IF NOT EXISTS game_sessions_game_created_idx ON game_sessions (game_id, created_at DESC, id DESC)`,
		`CREATE INDEX IF NOT EXISTS game_sessions_stage_idx ON game_sessions (stage_id)`,
		`CREATE INDEX IF NOT EXISTS display_sessions_game_idx ON display_sessions (game_id)`,
		`CREATE INDEX IF NOT EXISTS session_transitions_request_idx ON session_transitions (request_id)`,
		`CREATE INDEX IF NOT EXISTS answers_team_idx ON answers (team_id)`,
		`CREATE INDEX IF NOT EXISTS game_questions_audio_idx ON game_questions (audio_asset_id) WHERE audio_asset_id IS NOT NULL`,
		`CREATE INDEX IF NOT EXISTS game_questions_image_idx ON game_questions (image_asset_id) WHERE image_asset_id IS NOT NULL`,
		`CREATE INDEX IF NOT EXISTS game_options_audio_idx ON game_options (audio_asset_id) WHERE audio_asset_id IS NOT NULL`,
		`CREATE INDEX IF NOT EXISTS game_slides_image_idx ON game_slides (image_asset_id) WHERE image_asset_id IS NOT NULL`,
		`CREATE INDEX IF NOT EXISTS game_teams_logo_idx ON game_teams (logo_asset_id) WHERE logo_asset_id IS NOT NULL`,
	}
	return s
}
