-- Soru tipleri: doğru/yanlış ve değer tahmini.
ALTER TABLE questions DROP CONSTRAINT chk_questions_type;
ALTER TABLE questions ADD CONSTRAINT chk_questions_type CHECK (type IN ('multiple_choice','true_false','numeric'));
ALTER TABLE game_questions DROP CONSTRAINT chk_game_questions_type;
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_type CHECK (type IN ('multiple_choice','true_false','numeric'));

-- Değer tahmini: doğru değer sorudadır; cevap şık ya da sayıdır; tahmin sorusunun oturumunda doğru şık yoktur.
ALTER TABLE questions ADD COLUMN correct_value double precision;
ALTER TABLE game_questions ADD COLUMN correct_value double precision;
ALTER TABLE questions ADD CONSTRAINT chk_questions_correct_value CHECK ((type = 'numeric') = (correct_value IS NOT NULL));
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_correct_value CHECK ((type = 'numeric') = (correct_value IS NOT NULL));
ALTER TABLE session_questions ALTER COLUMN correct_option_id DROP NOT NULL;
ALTER TABLE answers ALTER COLUMN option_id DROP NOT NULL;
ALTER TABLE answers ADD COLUMN numeric_value double precision;
ALTER TABLE answers ADD CONSTRAINT chk_answers_choice CHECK ((option_id IS NULL) <> (numeric_value IS NULL));
