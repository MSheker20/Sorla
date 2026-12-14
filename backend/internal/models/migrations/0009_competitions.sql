CREATE TABLE competitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  title jsonb NOT NULL,
  description jsonb,
  content_locales text[] NOT NULL DEFAULT '{tr}',
  default_locale varchar(5) NOT NULL DEFAULT 'tr',
  answer_mode varchar(8) NOT NULL DEFAULT 'players',
  players_enabled boolean NOT NULL DEFAULT true,
  theme_id uuid,
  cover_asset_id uuid,
  tiebreak_quiz_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE competition_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL,
  position smallint NOT NULL,
  quiz_id uuid NOT NULL,
  title jsonb,
  question_count integer,
  advance_count smallint,
  carry_points boolean NOT NULL DEFAULT false,
  answer_mode varchar(8),
  scoring_rule varchar(40) NOT NULL DEFAULT 'fixed'
);

ALTER TABLE games ALTER COLUMN quiz_id DROP NOT NULL, ADD COLUMN competition_id uuid;
ALTER TABLE competitions ADD CONSTRAINT fk_competitions_owner_id FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE competitions ADD CONSTRAINT fk_competitions_theme_id FOREIGN KEY (theme_id) REFERENCES themes(id) ON DELETE SET NULL;
ALTER TABLE competitions ADD CONSTRAINT fk_competitions_cover_asset_id FOREIGN KEY (cover_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;
ALTER TABLE competitions ADD CONSTRAINT fk_competitions_tiebreak_quiz_id FOREIGN KEY (tiebreak_quiz_id) REFERENCES quizzes(id) ON DELETE RESTRICT;
ALTER TABLE competitions ADD CONSTRAINT chk_competitions_content_locales CHECK (cardinality(content_locales) BETWEEN 1 AND 2 AND content_locales <@ ARRAY['tr','en']::text[]);
ALTER TABLE competitions ADD CONSTRAINT chk_competitions_default_locale CHECK (default_locale IN ('tr','en') AND default_locale = ANY(content_locales));
ALTER TABLE competitions ADD CONSTRAINT chk_competitions_answer_mode CHECK (answer_mode IN ('players','host','both'));
CREATE INDEX competitions_owner_updated_idx ON competitions (owner_id, updated_at DESC, id);
ALTER TABLE competition_stages ADD CONSTRAINT fk_competition_stages_competition_id FOREIGN KEY (competition_id) REFERENCES competitions(id) ON DELETE CASCADE;
ALTER TABLE competition_stages ADD CONSTRAINT fk_competition_stages_quiz_id FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE RESTRICT;
ALTER TABLE competition_stages ADD CONSTRAINT chk_competition_stages_answer_mode CHECK (answer_mode IS NULL OR answer_mode IN ('players','host','both'));
ALTER TABLE competition_stages ADD CONSTRAINT chk_competition_stages_question_count CHECK (question_count IS NULL OR question_count >= 1);
ALTER TABLE competition_stages ADD CONSTRAINT chk_competition_stages_advance_count CHECK (advance_count IS NULL OR advance_count >= 1);
ALTER TABLE competition_stages ADD CONSTRAINT chk_competition_stages_carry_points CHECK (NOT carry_points OR advance_count IS NOT NULL);
CREATE UNIQUE INDEX competition_stages_competition_position_key ON competition_stages (competition_id, position);
CREATE INDEX competition_stages_quiz_idx ON competition_stages (quiz_id);
ALTER TABLE games ADD CONSTRAINT fk_games_competition_id FOREIGN KEY (competition_id) REFERENCES competitions(id) ON DELETE CASCADE;
ALTER TABLE games ADD CONSTRAINT chk_games_source CHECK ((quiz_id IS NULL) <> (competition_id IS NULL));
CREATE UNIQUE INDEX games_one_open_per_competition ON games (competition_id) WHERE status = 'open';
CREATE INDEX games_competition_started_idx ON games (competition_id, started_at DESC);
