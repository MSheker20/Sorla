-- Canlı demo hesabın kendi quiz'i ve yarışmasıyla da açılır (PC §3.3, S52): gizlilik oyunun kendisinde durur.
ALTER TABLE games ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
UPDATE games SET is_demo = true WHERE quiz_id IN (SELECT id FROM quizzes WHERE is_demo);
-- Demo, aynı kaynağın açık gerçek oyununa engel olmaz.
DROP INDEX games_one_open_per_quiz;
CREATE UNIQUE INDEX games_one_open_per_quiz ON games (quiz_id) WHERE status = 'open' AND NOT is_demo;
DROP INDEX games_one_open_per_competition;
CREATE UNIQUE INDEX games_one_open_per_competition ON games (competition_id) WHERE status = 'open' AND NOT is_demo;
