-- Eşitlik turu (PC §3.8, §3.12, §6.6): havuz soruları etapsızdır; tur sorusu eşit kümeyi dondurur.
ALTER TABLE game_questions ALTER COLUMN stage_id DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS game_questions_pool_position_key ON game_questions (game_id, position) WHERE stage_id IS NULL;
ALTER TABLE session_questions ADD COLUMN IF NOT EXISTS tiebreak_team_ids uuid[];
