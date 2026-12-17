-- Soru boyutu, "medya önde" yerleşimi ve canlı büyütme (PC §3.8, §3.11, §4.3 set_zoom).
ALTER TABLE questions ADD COLUMN text_size varchar(8) NOT NULL DEFAULT 'normal';
ALTER TABLE questions ADD CONSTRAINT chk_questions_text_size CHECK (text_size IN ('normal', 'large', 'huge'));
ALTER TABLE questions DROP CONSTRAINT chk_questions_image_layout;
ALTER TABLE questions ADD CONSTRAINT chk_questions_image_layout CHECK (image_layout IN ('side', 'below', 'media'));
ALTER TABLE game_questions ADD COLUMN text_size varchar(8) NOT NULL DEFAULT 'normal';
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_text_size CHECK (text_size IN ('normal', 'large', 'huge'));
ALTER TABLE game_questions DROP CONSTRAINT chk_game_questions_image_layout;
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_image_layout CHECK (image_layout IN ('side', 'below', 'media'));
ALTER TABLE game_sessions ADD COLUMN zoom varchar(8) NOT NULL DEFAULT 'none';
ALTER TABLE game_sessions ADD CONSTRAINT chk_game_sessions_zoom CHECK (zoom IN ('none', 'text', 'media'));
