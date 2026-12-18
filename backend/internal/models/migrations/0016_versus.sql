-- "O mu bu mu" oylaması (PC §3.8b): yeni soru tipi, girişler, eşleşmeler ve oylar.
ALTER TABLE questions DROP CONSTRAINT chk_questions_type;
ALTER TABLE questions ADD CONSTRAINT chk_questions_type CHECK (type IN ('multiple_choice','true_false','numeric','versus'));
ALTER TABLE game_questions DROP CONSTRAINT chk_game_questions_type;
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_type CHECK (type IN ('multiple_choice','true_false','numeric','versus'));
ALTER TABLE questions ADD COLUMN shuffle_entries boolean NOT NULL DEFAULT false, ADD COLUMN live_tally boolean NOT NULL DEFAULT false;
ALTER TABLE game_questions ADD COLUMN shuffle_entries boolean NOT NULL DEFAULT false, ADD COLUMN live_tally boolean NOT NULL DEFAULT false;

CREATE TABLE question_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id uuid NOT NULL CONSTRAINT fk_question_entries_question_id REFERENCES questions(id) ON DELETE CASCADE,
  position smallint NOT NULL CONSTRAINT chk_question_entries_position CHECK (position BETWEEN 0 AND 15),
  text jsonb NOT NULL,
  image_asset_id uuid CONSTRAINT fk_question_entries_image_asset_id REFERENCES media_assets(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX question_entries_question_position_key ON question_entries (question_id, position);

CREATE TABLE game_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_question_id uuid NOT NULL CONSTRAINT fk_game_entries_game_question_id REFERENCES game_questions(id) ON DELETE CASCADE,
  position smallint NOT NULL CONSTRAINT chk_game_entries_position CHECK (position BETWEEN 0 AND 15),
  text jsonb NOT NULL,
  image_asset_id uuid CONSTRAINT fk_game_entries_image_asset_id REFERENCES media_assets(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX game_entries_question_position_key ON game_entries (game_question_id, position);
CREATE INDEX game_entries_image_idx ON game_entries (image_asset_id) WHERE image_asset_id IS NOT NULL;

CREATE TABLE versus_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sq_id uuid NOT NULL CONSTRAINT fk_versus_matches_sq_id REFERENCES session_questions(id) ON DELETE CASCADE,
  round smallint NOT NULL,
  slot smallint NOT NULL,
  entry_a_id uuid CONSTRAINT fk_versus_matches_entry_a_id REFERENCES game_entries(id) ON DELETE RESTRICT,
  entry_b_id uuid CONSTRAINT fk_versus_matches_entry_b_id REFERENCES game_entries(id) ON DELETE RESTRICT,
  winner_entry_id uuid CONSTRAINT fk_versus_matches_winner_entry_id REFERENCES game_entries(id) ON DELETE RESTRICT,
  decided_by varchar(8) CONSTRAINT chk_versus_matches_decided_by CHECK (decided_by IS NULL OR decided_by IN ('votes','coin','host','bye')),
  status varchar(8) NOT NULL DEFAULT 'pending' CONSTRAINT chk_versus_matches_status CHECK (status IN ('pending','open','closed','decided')),
  opened_at timestamptz,
  closed_at timestamptz,
  revote_used boolean NOT NULL DEFAULT false,
  CONSTRAINT chk_versus_matches_round CHECK (round BETWEEN 1 AND 4 AND slot BETWEEN 0 AND 7),
  CONSTRAINT chk_versus_matches_decided CHECK ((status = 'decided') = (winner_entry_id IS NOT NULL) AND (status = 'decided') = (decided_by IS NOT NULL))
);
CREATE UNIQUE INDEX versus_matches_sq_round_slot_key ON versus_matches (sq_id, round, slot);

CREATE TABLE versus_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL CONSTRAINT fk_versus_votes_match_id REFERENCES versus_matches(id) ON DELETE CASCADE,
  team_id uuid NOT NULL CONSTRAINT fk_versus_votes_team_id REFERENCES game_teams(id) ON DELETE RESTRICT,
  entry_id uuid NOT NULL CONSTRAINT fk_versus_votes_entry_id REFERENCES game_entries(id) ON DELETE RESTRICT,
  source varchar(8) NOT NULL CONSTRAINT chk_versus_votes_source CHECK (source IN ('player','host')),
  request_id uuid NOT NULL,
  accepted_at timestamptz NOT NULL,
  voided_at timestamptz
);
CREATE UNIQUE INDEX versus_votes_one_valid_per_team ON versus_votes (match_id, team_id) WHERE voided_at IS NULL;
CREATE UNIQUE INDEX versus_votes_match_request_key ON versus_votes (match_id, request_id);
CREATE INDEX versus_votes_team_idx ON versus_votes (team_id);

ALTER TABLE game_sessions ADD COLUMN current_match_id uuid CONSTRAINT fk_game_sessions_current_match_id REFERENCES versus_matches(id) ON DELETE SET NULL;
