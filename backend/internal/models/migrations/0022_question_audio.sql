-- Soru sesine çalma aralığı ve başlatma kipi; oturumda sesin çalıp çalmadığı (PC §3.8, §3.11).
-- audio_manual false = soru gösterilince kendiliğinden çalar (var olan soruların davranışı).
ALTER TABLE questions ADD COLUMN audio_start_sec integer;
ALTER TABLE questions ADD COLUMN audio_end_sec integer;
ALTER TABLE questions ADD COLUMN audio_manual boolean NOT NULL DEFAULT false;
ALTER TABLE questions ADD CONSTRAINT chk_questions_audio_range CHECK ((audio_start_sec IS NULL OR audio_start_sec BETWEEN 0 AND 86400) AND (audio_end_sec IS NULL OR audio_end_sec BETWEEN 1 AND 86400) AND (audio_start_sec IS NULL OR audio_end_sec IS NULL OR audio_end_sec > audio_start_sec));
ALTER TABLE game_questions ADD COLUMN audio_start_sec integer;
ALTER TABLE game_questions ADD COLUMN audio_end_sec integer;
ALTER TABLE game_questions ADD COLUMN audio_manual boolean NOT NULL DEFAULT false;
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_audio_range CHECK ((audio_start_sec IS NULL OR audio_start_sec BETWEEN 0 AND 86400) AND (audio_end_sec IS NULL OR audio_end_sec BETWEEN 1 AND 86400) AND (audio_start_sec IS NULL OR audio_end_sec IS NULL OR audio_end_sec > audio_start_sec));
ALTER TABLE game_sessions ADD COLUMN audio_playing boolean NOT NULL DEFAULT false;
