-- Soru başına tema (PC §3.8): NULL = quiz'in/oyunun teması. Var olan sorular ve oyunlar değişmez.
ALTER TABLE questions ADD COLUMN theme_id uuid;
ALTER TABLE questions ADD CONSTRAINT fk_questions_theme_id FOREIGN KEY (theme_id) REFERENCES themes (id) ON DELETE SET NULL;
ALTER TABLE game_questions ADD COLUMN theme_id uuid;
ALTER TABLE game_questions ADD CONSTRAINT fk_game_questions_theme_id FOREIGN KEY (theme_id) REFERENCES themes (id) ON DELETE SET NULL;
