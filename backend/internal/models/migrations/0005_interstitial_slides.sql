-- Sorular arası ara slaytlar (quiz içeriği, oyun kopyası, oturumda gösterilenler) ve slide_shown durumu.
CREATE TABLE quiz_slides (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    quiz_id uuid NOT NULL,
    after_question_id uuid,
    "position" smallint DEFAULT 0 NOT NULL,
    title jsonb,
    image_asset_id uuid,
    video_id character varying(11),
    video_start_sec integer,
    video_end_sec integer,
    video_autoplay boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT quiz_slides_pkey PRIMARY KEY (id)
);
CREATE TABLE game_slides (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    stage_id uuid NOT NULL,
    after_game_question_id uuid,
    "position" smallint DEFAULT 0 NOT NULL,
    title jsonb,
    image_asset_id uuid,
    video_id character varying(11),
    video_start_sec integer,
    video_end_sec integer,
    video_autoplay boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT game_slides_pkey PRIMARY KEY (id)
);
CREATE TABLE session_slides (
    session_id uuid NOT NULL,
    game_slide_id uuid NOT NULL,
    shown_at timestamp with time zone NOT NULL,
    CONSTRAINT session_slides_pkey PRIMARY KEY (session_id, game_slide_id)
);
ALTER TABLE game_sessions ADD COLUMN current_slide_id uuid;

ALTER TABLE quiz_slides ADD CONSTRAINT fk_quiz_slides_quiz_id FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE;
ALTER TABLE quiz_slides ADD CONSTRAINT fk_quiz_slides_after_question_id FOREIGN KEY (after_question_id) REFERENCES questions(id) ON DELETE SET NULL;
ALTER TABLE quiz_slides ADD CONSTRAINT fk_quiz_slides_image_asset_id FOREIGN KEY (image_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;
ALTER TABLE quiz_slides ADD CONSTRAINT chk_quiz_slides_video_id CHECK (video_id IS NULL OR video_id ~ '^[A-Za-z0-9_-]{11}$');
ALTER TABLE quiz_slides ADD CONSTRAINT chk_quiz_slides_media CHECK (video_id IS NULL OR image_asset_id IS NULL);
ALTER TABLE quiz_slides ADD CONSTRAINT chk_quiz_slides_video_range CHECK ((video_start_sec IS NULL OR video_start_sec BETWEEN 0 AND 86400) AND (video_end_sec IS NULL OR video_end_sec BETWEEN 1 AND 86400) AND (video_start_sec IS NULL OR video_end_sec IS NULL OR video_end_sec > video_start_sec));
CREATE INDEX quiz_slides_quiz_idx ON quiz_slides (quiz_id);

ALTER TABLE game_slides ADD CONSTRAINT fk_game_slides_game_id FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE;
ALTER TABLE game_slides ADD CONSTRAINT fk_game_slides_stage_id FOREIGN KEY (stage_id) REFERENCES game_stages(id) ON DELETE CASCADE;
ALTER TABLE game_slides ADD CONSTRAINT fk_game_slides_after_game_question_id FOREIGN KEY (after_game_question_id) REFERENCES game_questions(id) ON DELETE CASCADE;
ALTER TABLE game_slides ADD CONSTRAINT fk_game_slides_image_asset_id FOREIGN KEY (image_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;
ALTER TABLE game_slides ADD CONSTRAINT chk_game_slides_video_id CHECK (video_id IS NULL OR video_id ~ '^[A-Za-z0-9_-]{11}$');
ALTER TABLE game_slides ADD CONSTRAINT chk_game_slides_media CHECK (video_id IS NULL OR image_asset_id IS NULL);
ALTER TABLE game_slides ADD CONSTRAINT chk_game_slides_video_range CHECK ((video_start_sec IS NULL OR video_start_sec BETWEEN 0 AND 86400) AND (video_end_sec IS NULL OR video_end_sec BETWEEN 1 AND 86400) AND (video_start_sec IS NULL OR video_end_sec IS NULL OR video_end_sec > video_start_sec));
CREATE INDEX game_slides_stage_idx ON game_slides (stage_id);

ALTER TABLE session_slides ADD CONSTRAINT fk_session_slides_session_id FOREIGN KEY (session_id) REFERENCES game_sessions(id) ON DELETE CASCADE;
ALTER TABLE session_slides ADD CONSTRAINT fk_session_slides_game_slide_id FOREIGN KEY (game_slide_id) REFERENCES game_slides(id) ON DELETE CASCADE;
ALTER TABLE game_sessions ADD CONSTRAINT fk_game_sessions_current_slide_id FOREIGN KEY (current_slide_id) REFERENCES game_slides(id) ON DELETE SET NULL;

ALTER TABLE game_sessions DROP CONSTRAINT chk_game_sessions_status;
ALTER TABLE game_sessions ADD CONSTRAINT chk_game_sessions_status CHECK (status IN ('lobby','question_shown','slide_shown','answering','paused','locked','revealed','scoreboard','stage_results','finished','aborted'));
