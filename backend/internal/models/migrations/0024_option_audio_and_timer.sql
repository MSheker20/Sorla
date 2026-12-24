-- Şık sesine çalma aralığı, oturumda hangi sesin çaldığı ve "şıklar süreyle gelsin" ayarı (PC §3.9, §3.11, §4.3).
-- audio_track: NULL = soru sesi, sonra şıklar sırayla; 0 = soru sesi; 1-6 = şık (konum + 1).
ALTER TABLE options ADD COLUMN audio_start_sec integer;
ALTER TABLE options ADD COLUMN audio_end_sec integer;
ALTER TABLE options ADD CONSTRAINT chk_options_audio_range CHECK ((audio_start_sec IS NULL OR audio_start_sec BETWEEN 0 AND 86400) AND (audio_end_sec IS NULL OR audio_end_sec BETWEEN 1 AND 86400) AND (audio_start_sec IS NULL OR audio_end_sec IS NULL OR audio_end_sec > audio_start_sec));
ALTER TABLE game_options ADD COLUMN audio_start_sec integer;
ALTER TABLE game_options ADD COLUMN audio_end_sec integer;
ALTER TABLE game_options ADD CONSTRAINT chk_game_options_audio_range CHECK ((audio_start_sec IS NULL OR audio_start_sec BETWEEN 0 AND 86400) AND (audio_end_sec IS NULL OR audio_end_sec BETWEEN 1 AND 86400) AND (audio_start_sec IS NULL OR audio_end_sec IS NULL OR audio_end_sec > audio_start_sec));
ALTER TABLE game_sessions ADD COLUMN audio_track smallint;
ALTER TABLE game_sessions ADD CONSTRAINT chk_game_sessions_audio_track CHECK (audio_track IS NULL OR audio_track BETWEEN 0 AND 6);
ALTER TABLE quizzes ADD COLUMN options_with_timer boolean NOT NULL DEFAULT false;
ALTER TABLE competitions ADD COLUMN options_with_timer boolean NOT NULL DEFAULT false;
ALTER TABLE games ADD COLUMN options_with_timer boolean NOT NULL DEFAULT false;
ALTER TABLE game_sessions ADD COLUMN options_with_timer boolean NOT NULL DEFAULT false;
