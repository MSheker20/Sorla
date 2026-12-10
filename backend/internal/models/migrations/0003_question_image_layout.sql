-- Display'de soru görselinin yeri: side (sorunun yanında) | below (soru üstte, görsel altta).
ALTER TABLE questions ADD COLUMN image_layout varchar(8) NOT NULL DEFAULT 'side';
ALTER TABLE questions ADD CONSTRAINT chk_questions_image_layout CHECK (image_layout IN ('side', 'below'));
ALTER TABLE game_questions ADD COLUMN image_layout varchar(8) NOT NULL DEFAULT 'side';
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_image_layout CHECK (image_layout IN ('side', 'below'));
