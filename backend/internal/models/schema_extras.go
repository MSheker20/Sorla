package models

import (
	"fmt"
	"strings"

	"gorm.io/gorm"
)

// Kısıt adları: repository benzersizlik ihlallerini bu adlarla ayırt eder.
const (
	ConstraintAnswerOneValid       = "answers_one_valid_per_team"
	ConstraintAnswerRequest        = "answers_session_request_key"
	ConstraintScoreIdempotency     = "score_events_idempotency_key_key"
	ConstraintScoreReverses        = "score_events_reverses_event_id_key"
	ConstraintTransitionRequest    = "session_transitions_session_request_key"
	ConstraintSessionOnePerComp    = "game_sessions_one_open_per_competition"
	ConstraintSessionStageFinished = "game_sessions_one_finished_per_stage"
	ConstraintSQSessionQuestion    = "session_questions_session_question_key"
	ConstraintStageTeamUnique      = "stage_teams_stage_team_key"
)

// Migrate şemayı kurar: AutoMigrate + GORM etiketiyle ifade edilemeyen FK, CHECK,
// kısmi benzersiz indeks ve tetikleyiciler (PC §2, §3). İdempotenttir; tekrar çalıştırmak güvenlidir.
func Migrate(db *gorm.DB) error {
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

func schemaExtras() []string {
	modes := []string{ModePlayers, ModeHost, ModeBoth}
	s := []string{
		// score_events.seq: BIGSERIAL, global ekleme sırası.
		`ALTER TABLE score_events ADD COLUMN IF NOT EXISTS seq BIGSERIAL NOT NULL`,
		`ALTER TABLE competitions ALTER COLUMN players_enabled SET DEFAULT true`,
		`ALTER TABLE game_sessions ADD COLUMN IF NOT EXISTS rev BIGINT NOT NULL DEFAULT 1`,

		// --- users
		`CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email)`,
		check("users", "ui_locale", "ui_locale IS NULL OR "+inList("ui_locale", LocaleTR, LocaleEN)),

		// --- media_assets
		check("media_assets", "kind", inList("kind", "image", "audio", "font")),
		`CREATE UNIQUE INDEX IF NOT EXISTS media_assets_storage_key_key ON media_assets (storage_key)`,
		`CREATE INDEX IF NOT EXISTS media_assets_sha256_idx ON media_assets (sha256)`,
		fk("media_assets", "uploaded_by", "users", "SET NULL"),

		// --- themes
		`CREATE UNIQUE INDEX IF NOT EXISTS themes_name_key ON themes (name)`,
		check("theme_assets", "kind", inList("kind", "logo", "background_image", "font_regular", "font_bold",
			"sound_join", "sound_question", "sound_start", "sound_tick", "sound_tick_end", "sound_lock",
			"sound_answer", "sound_correct", "sound_wrong", "sound_board", "sound_stage", "sound_final", "sound_offline")),
		`CREATE UNIQUE INDEX IF NOT EXISTS theme_assets_theme_kind_key ON theme_assets (theme_id, kind)`,
		fk("theme_assets", "theme_id", "themes", "CASCADE"),
		fk("theme_assets", "media_asset_id", "media_assets", "RESTRICT"),

		// --- competitions
		check("competitions", "status", inList("status", CompetitionDraft, CompetitionReady, CompetitionLive, CompetitionFinished, CompetitionArchived)),
		check("competitions", "content_locales", "cardinality(content_locales) BETWEEN 1 AND 2 AND content_locales <@ ARRAY['tr','en']::text[]"),
		check("competitions", "default_locale", inList("default_locale", LocaleTR, LocaleEN)+" AND default_locale = ANY(content_locales)"),
		check("competitions", "answer_mode", inList("answer_mode", modes...)),
		fk("competitions", "theme_id", "themes", "SET NULL"),
		fk("competitions", "created_by", "users", "SET NULL"),
		`CREATE INDEX IF NOT EXISTS competitions_status_updated_idx ON competitions (status, updated_at DESC)`,

		// --- stages
		fk("stages", "competition_id", "competitions", "CASCADE"),
		`CREATE UNIQUE INDEX IF NOT EXISTS stages_competition_position_key ON stages (competition_id, position)`,
		check("stages", "answer_mode", "answer_mode IS NULL OR "+inList("answer_mode", modes...)),
		check("stages", "advance_count", "advance_count IS NULL OR advance_count >= 1"),
		check("stages", "status", inList("status", StagePending, StageLive, StageCompleted)),

		// --- teams
		fk("teams", "competition_id", "competitions", "CASCADE"),
		fk("teams", "logo_asset_id", "media_assets", "RESTRICT"),
		check("teams", "color", inList("color", teamColors()...)),
		check("teams", "shape", inList("shape", "circle", "square", "triangle", "diamond", "plus", "star", "triangle_down", "cross", "pentagon", "half_disc")),
		check("teams", "fill", inList("fill", "solid", "ring")),
		`CREATE UNIQUE INDEX IF NOT EXISTS teams_join_code_key ON teams (join_code)`,
		`CREATE INDEX IF NOT EXISTS teams_competition_idx ON teams (competition_id)`,

		// --- stage_teams
		fk("stage_teams", "stage_id", "stages", "CASCADE"),
		fk("stage_teams", "team_id", "teams", "CASCADE"),
		check("stage_teams", "status", inList("status", StageTeamActive, StageTeamWithdrawn, StageTeamAdvanced, StageTeamEliminated)),
		check("stage_teams", "entry", inList("entry", EntryManual, EntryAdvanced)),
		check("stage_teams", "withdrawn_by", "withdrawn_by IS NULL OR "+inList("withdrawn_by", ActorHost, ActorAdmin)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintStageTeamUnique + ` ON stage_teams (stage_id, team_id)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS stage_teams_stage_position_key ON stage_teams (stage_id, position)`,
		`CREATE INDEX IF NOT EXISTS stage_teams_team_idx ON stage_teams (team_id)`,

		// --- questions
		fk("questions", "stage_id", "stages", "CASCADE"),
		fk("questions", "audio_asset_id", "media_assets", "RESTRICT"),
		fk("questions", "image_asset_id", "media_assets", "RESTRICT"),
		`CREATE UNIQUE INDEX IF NOT EXISTS questions_stage_position_key ON questions (stage_id, position)`,
		check("questions", "type", inList("type", "multiple_choice")),
		check("questions", "time_limit_sec", "time_limit_sec BETWEEN 5 AND 300"),
		check("questions", "points", "points BETWEEN 1 AND 10000"),
		check("questions", "answer_mode", "answer_mode IS NULL OR "+inList("answer_mode", modes...)),

		// --- options
		fk("options", "question_id", "questions", "CASCADE"),
		fk("options", "audio_asset_id", "media_assets", "RESTRICT"),
		check("options", "position", "position BETWEEN 0 AND 5"),
		`CREATE UNIQUE INDEX IF NOT EXISTS options_question_position_key ON options (question_id, position)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS options_one_correct_per_question ON options (question_id) WHERE is_correct`,

		// --- host_pin_attempts
		fk("host_pin_attempts", "competition_id", "competitions", "CASCADE"),

		// --- host_sessions
		fk("host_sessions", "competition_id", "competitions", "CASCADE"),
		`CREATE UNIQUE INDEX IF NOT EXISTS host_sessions_token_hash_key ON host_sessions (token_hash)`,

		// --- game_sessions
		fk("game_sessions", "competition_id", "competitions", "CASCADE"),
		fk("game_sessions", "stage_id", "stages", "CASCADE"),
		fk("game_sessions", "created_by_host_session", "host_sessions", "SET NULL"),
		check("game_sessions", "status", inList("status", StatusLobby, StatusQuestionShown, StatusAnswering, StatusPaused,
			StatusLocked, StatusRevealed, StatusScoreboard, StatusStageResults, StatusFinished, StatusAborted)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintSessionOnePerComp + ` ON game_sessions (competition_id) WHERE status NOT IN ('finished','aborted')`,
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintSessionStageFinished + ` ON game_sessions (stage_id) WHERE status = 'finished'`,
		`CREATE INDEX IF NOT EXISTS game_sessions_status_idx ON game_sessions (status)`,

		// --- session_questions
		fk("session_questions", "session_id", "game_sessions", "CASCADE"),
		fk("session_questions", "question_id", "questions", "RESTRICT"),
		check("session_questions", "status", inList("status", SQShown, SQAnswering, SQLocked, SQRevealed, SQSkipped, SQVoided)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintSQSessionQuestion + ` ON session_questions (session_id, question_id)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS session_questions_session_ordinal_key ON session_questions (session_id, ordinal)`,
		`CREATE INDEX IF NOT EXISTS session_questions_question_idx ON session_questions (question_id)`,
		// current_sq_id FK'sı session_questions oluştuktan sonra eklenir (döngüsel referans).
		fk("game_sessions", "current_sq_id", "session_questions", ""),

		// --- answers
		fk("answers", "session_id", "game_sessions", "CASCADE"),
		fk("answers", "sq_id", "session_questions", "CASCADE"),
		fk("answers", "team_id", "teams", "RESTRICT"),
		fk("answers", "option_id", "options", "RESTRICT"),
		check("answers", "source", inList("source", SourcePlayer, SourceHost)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintAnswerOneValid + ` ON answers (sq_id, team_id) WHERE voided_at IS NULL`,
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintAnswerRequest + ` ON answers (session_id, request_id)`,
		`CREATE INDEX IF NOT EXISTS answers_sq_voided_idx ON answers (sq_id, voided_at)`,

		// --- score_events
		fk("score_events", "session_id", "game_sessions", "CASCADE"),
		fk("score_events", "stage_id", "stages", "CASCADE"),
		fk("score_events", "team_id", "teams", "RESTRICT"),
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
		fk("player_devices", "team_id", "teams", "CASCADE"),
		fk("player_devices", "competition_id", "competitions", "CASCADE"),
		`CREATE UNIQUE INDEX IF NOT EXISTS player_devices_token_hash_key ON player_devices (token_hash)`,
		`CREATE INDEX IF NOT EXISTS player_devices_team_idx ON player_devices (team_id)`,

		// --- display_keys
		fk("display_keys", "competition_id", "competitions", "CASCADE"),
		`CREATE UNIQUE INDEX IF NOT EXISTS display_keys_key_hash_key ON display_keys (key_hash)`,
		check("display_keys", "created_by_type", "created_by_type IS NULL OR "+inList("created_by_type", ActorAdmin, ActorHost)),

		// --- session_transitions
		fk("session_transitions", "session_id", "game_sessions", "CASCADE"),
		check("session_transitions", "actor_type", "actor_type IS NULL OR "+inList("actor_type", ActorHost, ActorSystem, ActorAdmin)),
		`CREATE UNIQUE INDEX IF NOT EXISTS ` + ConstraintTransitionRequest + ` ON session_transitions (session_id, request_id)`,
		`CREATE INDEX IF NOT EXISTS session_transitions_session_idx ON session_transitions (session_id, version_after)`,
	}
	return s
}
