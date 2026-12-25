-- Büyük final (PC §3.3, §3.11, §4.3). Var olan quiz ve yarışmalarda açık gelir; açılmış oyunlar eskisi gibi biter.
ALTER TABLE quizzes ADD COLUMN grand_final boolean NOT NULL DEFAULT true;
ALTER TABLE competitions ADD COLUMN grand_final boolean NOT NULL DEFAULT true;
ALTER TABLE games ADD COLUMN grand_final boolean NOT NULL DEFAULT false;
-- Puanların salona kapandığı an; NULL = kapanmadı.
ALTER TABLE game_sessions ADD COLUMN scores_closed_at timestamptz;
ALTER TABLE game_sessions DROP CONSTRAINT chk_game_sessions_final_view;
ALTER TABLE game_sessions ADD CONSTRAINT chk_game_sessions_final_view CHECK (final_view IN ('curtain', 'race', 'third', 'second', 'first', 'podium', 'hardest', 'fastest', 'streak'));
