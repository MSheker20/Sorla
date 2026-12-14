LOCK TABLE games, quiz_teams IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE open_ids text;
BEGIN
  SELECT string_agg(id::text, ', ' ORDER BY id) INTO open_ids
  FROM games WHERE join_mode = 'teams' AND status = 'open';
  IF open_ids IS NOT NULL THEN
    RAISE EXCEPTION 'Finish open team games before migration: %', open_ids;
  END IF;
END $$;

-- Son kartı silinmiş quiz'lerin de bitmiş oyunlarını koru.
CREATE TEMP TABLE competition_backfill ON COMMIT DROP AS
SELECT quiz_id, gen_random_uuid() AS competition_id FROM (
  SELECT quiz_id FROM quiz_teams
  UNION SELECT quiz_id FROM games WHERE join_mode = 'teams' AND quiz_id IS NOT NULL
) sources;

INSERT INTO competitions (id, owner_id, title, description, content_locales, default_locale,
                          answer_mode, players_enabled, theme_id, cover_asset_id)
SELECT b.competition_id, q.owner_id, q.title, q.description, q.content_locales, q.default_locale,
       q.answer_mode, q.players_enabled, q.theme_id, q.cover_asset_id
FROM competition_backfill b JOIN quizzes q ON q.id = b.quiz_id;

INSERT INTO competition_stages (competition_id, position, quiz_id)
SELECT competition_id, 0, quiz_id FROM competition_backfill;

UPDATE games g SET competition_id = b.competition_id, quiz_id = NULL
FROM competition_backfill b WHERE g.quiz_id = b.quiz_id AND g.join_mode = 'teams';
ALTER TABLE games ADD CONSTRAINT chk_games_source_mode CHECK (
  (quiz_id IS NOT NULL AND join_mode = 'open') OR (competition_id IS NOT NULL AND join_mode = 'teams'));

ALTER TABLE quiz_teams DROP CONSTRAINT fk_quiz_teams_quiz_id;
ALTER TABLE quiz_teams RENAME TO competition_teams;
ALTER TABLE competition_teams RENAME COLUMN quiz_id TO competition_id;
UPDATE competition_teams t SET competition_id = b.competition_id
FROM competition_backfill b WHERE t.competition_id = b.quiz_id;
ALTER TABLE competition_teams ADD CONSTRAINT fk_competition_teams_competition_id
  FOREIGN KEY (competition_id) REFERENCES competitions(id) ON DELETE CASCADE;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_pkey TO competition_teams_pkey;
ALTER TABLE competition_teams RENAME CONSTRAINT fk_quiz_teams_logo_asset_id TO fk_competition_teams_logo_asset_id;
ALTER TABLE competition_teams RENAME CONSTRAINT chk_quiz_teams_color TO chk_competition_teams_color;
ALTER TABLE competition_teams RENAME CONSTRAINT chk_quiz_teams_shape TO chk_competition_teams_shape;
ALTER TABLE competition_teams RENAME CONSTRAINT chk_quiz_teams_fill TO chk_competition_teams_fill;
ALTER INDEX quiz_teams_join_code_key RENAME TO competition_teams_join_code_key;
ALTER INDEX quiz_teams_quiz_position_key RENAME TO competition_teams_competition_position_key;
-- PostgreSQL 18+ NOT NULL kısıtlarını adla tutar; tablo adı değişince eski adlar kalır.
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_color_not_null TO competition_teams_color_not_null;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_created_at_not_null TO competition_teams_created_at_not_null;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_fill_not_null TO competition_teams_fill_not_null;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_id_not_null TO competition_teams_id_not_null;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_join_code_not_null TO competition_teams_join_code_not_null;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_join_code_rotated_at_not_null TO competition_teams_join_code_rotated_at_not_null;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_name_not_null TO competition_teams_name_not_null;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_position_not_null TO competition_teams_position_not_null;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_shape_not_null TO competition_teams_shape_not_null;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_updated_at_not_null TO competition_teams_updated_at_not_null;
ALTER TABLE competition_teams RENAME CONSTRAINT quiz_teams_quiz_id_not_null TO competition_teams_competition_id_not_null;

ALTER TABLE game_teams RENAME COLUMN quiz_team_id TO competition_team_id;
ALTER TABLE game_teams RENAME CONSTRAINT fk_game_teams_quiz_team_id TO fk_game_teams_competition_team_id;
ALTER INDEX game_teams_quiz_team_idx RENAME TO game_teams_competition_team_idx;
