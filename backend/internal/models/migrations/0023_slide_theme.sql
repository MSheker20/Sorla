-- Ara slaydın kendi teması (PC §3.8): NULL = quiz'in/oyunun teması. Var olan slaytlar quiz temasıyla görünür.
ALTER TABLE quiz_slides ADD COLUMN theme_id uuid;
ALTER TABLE quiz_slides ADD CONSTRAINT fk_quiz_slides_theme_id FOREIGN KEY (theme_id) REFERENCES themes (id) ON DELETE SET NULL;
ALTER TABLE game_slides ADD COLUMN theme_id uuid;
ALTER TABLE game_slides ADD CONSTRAINT fk_game_slides_theme_id FOREIGN KEY (theme_id) REFERENCES themes (id) ON DELETE SET NULL;
