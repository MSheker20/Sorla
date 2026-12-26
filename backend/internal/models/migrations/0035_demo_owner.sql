-- Keşfet demosu: oyunu açan hesap quizin sahibi değildir.
ALTER TABLE games ADD COLUMN demo_owner_id uuid CONSTRAINT fk_games_demo_owner_id REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE games ADD CONSTRAINT chk_games_demo_owner CHECK (demo_owner_id IS NULL OR is_demo);
