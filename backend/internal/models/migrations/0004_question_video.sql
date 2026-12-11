-- Soruya YouTube videosu (görselle birlikte olamaz) ve oturumda videonun oynayıp oynamadığı.
ALTER TABLE questions ADD COLUMN video_id varchar(11);
ALTER TABLE questions ADD COLUMN video_start_sec integer;
ALTER TABLE questions ADD COLUMN video_end_sec integer;
ALTER TABLE questions ADD COLUMN video_autoplay boolean NOT NULL DEFAULT false;
ALTER TABLE questions ADD CONSTRAINT chk_questions_video_id CHECK (video_id IS NULL OR video_id ~ '^[A-Za-z0-9_-]{11}$');
ALTER TABLE questions ADD CONSTRAINT chk_questions_media CHECK (video_id IS NULL OR image_asset_id IS NULL);
ALTER TABLE questions ADD CONSTRAINT chk_questions_video_range CHECK ((video_start_sec IS NULL OR video_start_sec BETWEEN 0 AND 86400) AND (video_end_sec IS NULL OR video_end_sec BETWEEN 1 AND 86400) AND (video_start_sec IS NULL OR video_end_sec IS NULL OR video_end_sec > video_start_sec));
ALTER TABLE game_questions ADD COLUMN video_id varchar(11);
ALTER TABLE game_questions ADD COLUMN video_start_sec integer;
ALTER TABLE game_questions ADD COLUMN video_end_sec integer;
ALTER TABLE game_questions ADD COLUMN video_autoplay boolean NOT NULL DEFAULT false;
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_video_id CHECK (video_id IS NULL OR video_id ~ '^[A-Za-z0-9_-]{11}$');
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_media CHECK (video_id IS NULL OR image_asset_id IS NULL);
ALTER TABLE game_questions ADD CONSTRAINT chk_game_questions_video_range CHECK ((video_start_sec IS NULL OR video_start_sec BETWEEN 0 AND 86400) AND (video_end_sec IS NULL OR video_end_sec BETWEEN 1 AND 86400) AND (video_start_sec IS NULL OR video_end_sec IS NULL OR video_end_sec > video_start_sec));
ALTER TABLE game_sessions ADD COLUMN video_playing boolean NOT NULL DEFAULT false;
