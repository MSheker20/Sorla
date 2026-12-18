-- Soru başına yazı tipi (PC §3.8, §3.11; DESIGN §3.2).
ALTER TABLE questions ADD COLUMN font varchar(16) NOT NULL DEFAULT 'theme';
ALTER TABLE questions ADD CONSTRAINT chk_questions_font CHECK (font IN ('theme', 'system', 'nunito', 'lexend', 'lora', 'fredoka'));
ALTER TABLE game_questions ADD COLUMN font varchar(16) NOT NULL DEFAULT 'theme';
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_font CHECK (font IN ('theme', 'system', 'nunito', 'lexend', 'lora', 'fredoka'));
