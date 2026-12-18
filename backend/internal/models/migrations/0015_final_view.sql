-- Oyun bitince display'deki görünüm: podyum ya da bir özet bulgusu (PC §3.11, §4.3 set_final_view).
ALTER TABLE game_sessions ADD COLUMN final_view varchar(8) NOT NULL DEFAULT 'podium';
ALTER TABLE game_sessions ADD CONSTRAINT chk_game_sessions_final_view CHECK (final_view IN ('podium', 'hardest', 'fastest', 'streak'));
