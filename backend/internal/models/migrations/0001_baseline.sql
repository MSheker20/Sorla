-- 0001 baseline: AutoMigrate + schemaExtras şemasının pg_dump --schema-only çıktısı (2026-12-06).
-- Şema adı yazılmaz; search_path neyse oraya kurulur (eşdeğerlik testi ayrı şemada çalışır).
--
--

--
-- Name: sorla_score_events_immutable(); Type: FUNCTION
--

CREATE FUNCTION sorla_score_events_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') AND current_setting('sorla.allow_purge', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'score_events is append-only (%)', TG_OP USING ERRCODE = 'P0001';
END;
$$;

--
-- Name: access_tickets; Type: TABLE
--

CREATE TABLE access_tickets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind character varying(12) NOT NULL,
    game_id uuid NOT NULL,
    ticket_hash character(64) NOT NULL,
    created_by_host_session uuid NOT NULL,
    label character varying(60),
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_access_tickets_kind CHECK (((kind)::text = ANY ((ARRAY['display'::character varying, 'host_pair'::character varying])::text[])))
);

--
-- Name: answers; Type: TABLE
--

CREATE TABLE answers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    sq_id uuid NOT NULL,
    team_id uuid NOT NULL,
    option_id uuid NOT NULL,
    source character varying(8) NOT NULL,
    player_device_id uuid,
    host_session_id uuid,
    accepted_at timestamp with time zone NOT NULL,
    response_ms integer,
    request_id uuid NOT NULL,
    voided_at timestamp with time zone,
    voided_by_host_session uuid,
    void_reason character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_answers_source CHECK (((source)::text = ANY ((ARRAY['player'::character varying, 'host'::character varying])::text[])))
);

--
-- Name: display_sessions; Type: TABLE
--

CREATE TABLE display_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    token_hash character(64) NOT NULL,
    label character varying(60),
    created_by_host_session uuid,
    last_seen_at timestamp with time zone,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: game_options; Type: TABLE
--

CREATE TABLE game_options (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_question_id uuid NOT NULL,
    "position" smallint NOT NULL,
    text jsonb NOT NULL,
    is_correct boolean DEFAULT false NOT NULL,
    audio_asset_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_game_options_position CHECK ((("position" >= 0) AND ("position" <= 5)))
);

--
-- Name: game_questions; Type: TABLE
--

CREATE TABLE game_questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    stage_id uuid NOT NULL,
    "position" smallint NOT NULL,
    source_question_id uuid,
    type character varying(20) DEFAULT 'multiple_choice'::character varying NOT NULL,
    text jsonb NOT NULL,
    passage jsonb,
    explanation jsonb,
    time_limit_sec smallint DEFAULT 20 NOT NULL,
    points bigint DEFAULT 10 NOT NULL,
    answer_mode character varying(8),
    audio_asset_id uuid,
    image_asset_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_game_questions_answer_mode CHECK (((answer_mode IS NULL) OR ((answer_mode)::text = ANY ((ARRAY['players'::character varying, 'host'::character varying, 'both'::character varying])::text[])))),
    CONSTRAINT chk_game_questions_type CHECK (((type)::text = 'multiple_choice'::text))
);

--
-- Name: game_sessions; Type: TABLE
--

CREATE TABLE game_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    stage_id uuid NOT NULL,
    status character varying(16) DEFAULT 'lobby'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    rev bigint DEFAULT 1 NOT NULL,
    current_sq_id uuid,
    content_locale character varying(5) NOT NULL,
    players_enabled boolean NOT NULL,
    answers_open_at timestamp with time zone,
    deadline_at timestamp with time zone,
    paused_remaining_ms integer,
    tie_resolution jsonb,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    ended_at timestamp with time zone,
    created_by_host_session uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_game_sessions_status CHECK (((status)::text = ANY ((ARRAY['lobby'::character varying, 'question_shown'::character varying, 'answering'::character varying, 'paused'::character varying, 'locked'::character varying, 'revealed'::character varying, 'scoreboard'::character varying, 'stage_results'::character varying, 'finished'::character varying, 'aborted'::character varying])::text[])))
);

--
-- Name: game_stages; Type: TABLE
--

CREATE TABLE game_stages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    "position" smallint NOT NULL,
    title jsonb NOT NULL,
    answer_mode character varying(8),
    scoring_rule character varying(40) DEFAULT 'fixed'::character varying NOT NULL,
    advance_count smallint,
    carry_points boolean DEFAULT false NOT NULL,
    status character varying(12) DEFAULT 'pending'::character varying NOT NULL,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_game_stages_advance_count CHECK (((advance_count IS NULL) OR (advance_count >= 1))),
    CONSTRAINT chk_game_stages_answer_mode CHECK (((answer_mode IS NULL) OR ((answer_mode)::text = ANY ((ARRAY['players'::character varying, 'host'::character varying, 'both'::character varying])::text[])))),
    CONSTRAINT chk_game_stages_status CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'live'::character varying, 'completed'::character varying])::text[])))
);

--
-- Name: game_teams; Type: TABLE
--

CREATE TABLE game_teams (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    quiz_team_id uuid,
    name jsonb NOT NULL,
    name_key character varying(24),
    color character varying(24) NOT NULL,
    shape character varying(16) NOT NULL,
    fill character varying(8) DEFAULT 'solid'::character varying NOT NULL,
    logo_asset_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_game_teams_color CHECK (((color)::text = ANY ((ARRAY['team-1'::character varying, 'team-2'::character varying, 'team-3'::character varying, 'team-4'::character varying, 'team-5'::character varying, 'team-6'::character varying, 'team-7'::character varying, 'team-8'::character varying, 'team-9'::character varying, 'team-10'::character varying, 'team-11'::character varying, 'team-12'::character varying, 'team-13'::character varying, 'team-14'::character varying, 'team-15'::character varying, 'team-16'::character varying, 'team-17'::character varying, 'team-18'::character varying, 'team-19'::character varying, 'team-20'::character varying])::text[]))),
    CONSTRAINT chk_game_teams_fill CHECK (((fill)::text = ANY ((ARRAY['solid'::character varying, 'ring'::character varying])::text[]))),
    CONSTRAINT chk_game_teams_shape CHECK (((shape)::text = ANY ((ARRAY['circle'::character varying, 'square'::character varying, 'triangle'::character varying, 'diamond'::character varying, 'plus'::character varying, 'star'::character varying, 'triangle_down'::character varying, 'cross'::character varying, 'pentagon'::character varying, 'half_disc'::character varying])::text[])))
);

--
-- Name: games; Type: TABLE
--

CREATE TABLE games (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    quiz_id uuid NOT NULL,
    join_mode character varying(8) NOT NULL,
    status character varying(12) DEFAULT 'open'::character varying NOT NULL,
    pin character(6),
    title jsonb NOT NULL,
    content_locales text[] NOT NULL,
    default_locale character varying(5) NOT NULL,
    answer_mode character varying(8) NOT NULL,
    players_enabled boolean NOT NULL,
    theme_id uuid,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_games_answer_mode CHECK (((answer_mode)::text = ANY ((ARRAY['players'::character varying, 'host'::character varying, 'both'::character varying])::text[]))),
    CONSTRAINT chk_games_join_mode CHECK (((join_mode)::text = ANY ((ARRAY['open'::character varying, 'teams'::character varying])::text[]))),
    CONSTRAINT chk_games_pin CHECK (((((join_mode)::text = 'teams'::text) AND (pin IS NULL)) OR (((join_mode)::text = 'open'::text) AND (((status)::text <> 'open'::text) OR (pin ~ '^[0-9]{6}$'::text))))),
    CONSTRAINT chk_games_status CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'finished'::character varying])::text[])))
);

--
-- Name: host_sessions; Type: TABLE
--

CREATE TABLE host_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    token_hash character(64) NOT NULL,
    label character varying(60),
    origin character varying(8) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    ip character varying(64),
    user_agent character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_host_sessions_origin CHECK (((origin)::text = ANY ((ARRAY['admin'::character varying, 'pairing'::character varying])::text[])))
);

--
-- Name: media_assets; Type: TABLE
--

CREATE TABLE media_assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind character varying(8) NOT NULL,
    mime character varying(40) NOT NULL,
    storage_key character varying(64) NOT NULL,
    size_bytes bigint NOT NULL,
    sha256 character(64) NOT NULL,
    width integer,
    height integer,
    original_name character varying(120) NOT NULL,
    label character varying(80),
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_media_assets_kind CHECK (((kind)::text = ANY ((ARRAY['image'::character varying, 'audio'::character varying, 'font'::character varying])::text[])))
);

--
-- Name: options; Type: TABLE
--

CREATE TABLE options (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    question_id uuid NOT NULL,
    "position" smallint NOT NULL,
    text jsonb NOT NULL,
    is_correct boolean DEFAULT false NOT NULL,
    audio_asset_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_options_position CHECK ((("position" >= 0) AND ("position" <= 5)))
);

--
-- Name: player_devices; Type: TABLE
--

CREATE TABLE player_devices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    game_id uuid NOT NULL,
    token_hash character(64) NOT NULL,
    label character varying(40),
    last_seen_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: questions; Type: TABLE
--

CREATE TABLE questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    quiz_id uuid NOT NULL,
    "position" smallint NOT NULL,
    type character varying(20) DEFAULT 'multiple_choice'::character varying NOT NULL,
    text jsonb NOT NULL,
    passage jsonb,
    explanation jsonb,
    time_limit_sec smallint DEFAULT 20 NOT NULL,
    points bigint DEFAULT 10 NOT NULL,
    answer_mode character varying(8),
    audio_asset_id uuid,
    image_asset_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_questions_answer_mode CHECK (((answer_mode IS NULL) OR ((answer_mode)::text = ANY ((ARRAY['players'::character varying, 'host'::character varying, 'both'::character varying])::text[])))),
    CONSTRAINT chk_questions_points CHECK (((points >= 1) AND (points <= 10000))),
    CONSTRAINT chk_questions_time_limit_sec CHECK (((time_limit_sec >= 5) AND (time_limit_sec <= 300))),
    CONSTRAINT chk_questions_type CHECK (((type)::text = 'multiple_choice'::text))
);

--
-- Name: quiz_teams; Type: TABLE
--

CREATE TABLE quiz_teams (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    quiz_id uuid NOT NULL,
    "position" smallint NOT NULL,
    name jsonb NOT NULL,
    color character varying(24) NOT NULL,
    shape character varying(16) NOT NULL,
    fill character varying(8) DEFAULT 'solid'::character varying NOT NULL,
    logo_asset_id uuid,
    join_code character(8) NOT NULL,
    join_code_rotated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_quiz_teams_color CHECK (((color)::text = ANY ((ARRAY['team-1'::character varying, 'team-2'::character varying, 'team-3'::character varying, 'team-4'::character varying, 'team-5'::character varying, 'team-6'::character varying, 'team-7'::character varying, 'team-8'::character varying, 'team-9'::character varying, 'team-10'::character varying, 'team-11'::character varying, 'team-12'::character varying, 'team-13'::character varying, 'team-14'::character varying, 'team-15'::character varying, 'team-16'::character varying, 'team-17'::character varying, 'team-18'::character varying, 'team-19'::character varying, 'team-20'::character varying])::text[]))),
    CONSTRAINT chk_quiz_teams_fill CHECK (((fill)::text = ANY ((ARRAY['solid'::character varying, 'ring'::character varying])::text[]))),
    CONSTRAINT chk_quiz_teams_shape CHECK (((shape)::text = ANY ((ARRAY['circle'::character varying, 'square'::character varying, 'triangle'::character varying, 'diamond'::character varying, 'plus'::character varying, 'star'::character varying, 'triangle_down'::character varying, 'cross'::character varying, 'pentagon'::character varying, 'half_disc'::character varying])::text[])))
);

--
-- Name: quizzes; Type: TABLE
--

CREATE TABLE quizzes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title jsonb NOT NULL,
    description jsonb,
    content_locales text[] DEFAULT '{tr}'::text[] NOT NULL,
    default_locale character varying(5) DEFAULT 'tr'::character varying NOT NULL,
    answer_mode character varying(8) DEFAULT 'players'::character varying NOT NULL,
    players_enabled boolean DEFAULT true NOT NULL,
    default_join_mode character varying(8) DEFAULT 'open'::character varying NOT NULL,
    theme_id uuid,
    cover_asset_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_quizzes_answer_mode CHECK (((answer_mode)::text = ANY ((ARRAY['players'::character varying, 'host'::character varying, 'both'::character varying])::text[]))),
    CONSTRAINT chk_quizzes_content_locales CHECK ((((cardinality(content_locales) >= 1) AND (cardinality(content_locales) <= 2)) AND (content_locales <@ ARRAY['tr'::text, 'en'::text]))),
    CONSTRAINT chk_quizzes_default_join_mode CHECK (((default_join_mode)::text = ANY ((ARRAY['open'::character varying, 'teams'::character varying])::text[]))),
    CONSTRAINT chk_quizzes_default_locale CHECK ((((default_locale)::text = ANY ((ARRAY['tr'::character varying, 'en'::character varying])::text[])) AND ((default_locale)::text = ANY (content_locales))))
);

--
-- Name: score_events; Type: TABLE
--

CREATE TABLE score_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    stage_id uuid NOT NULL,
    team_id uuid NOT NULL,
    sq_id uuid,
    kind character varying(16) NOT NULL,
    delta bigint NOT NULL,
    reverses_event_id uuid,
    rule_id character varying(40),
    idempotency_key character varying(120) NOT NULL,
    reason character varying(200),
    actor_type character varying(8) NOT NULL,
    actor_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    seq bigint NOT NULL,
    CONSTRAINT chk_score_events_actor_type CHECK (((actor_type)::text = ANY ((ARRAY['system'::character varying, 'host'::character varying, 'admin'::character varying])::text[]))),
    CONSTRAINT chk_score_events_delta CHECK (((delta <> 0) AND ((delta >= '-100000'::integer) AND (delta <= 100000)))),
    CONSTRAINT chk_score_events_kind CHECK (((kind)::text = ANY ((ARRAY['answer'::character varying, 'manual'::character varying, 'reversal'::character varying, 'carry_in'::character varying])::text[]))),
    CONSTRAINT chk_score_events_reason CHECK ((((kind)::text <> ALL ((ARRAY['manual'::character varying, 'reversal'::character varying])::text[])) OR ((reason IS NOT NULL) AND ((char_length((reason)::text) >= 1) AND (char_length((reason)::text) <= 200))))),
    CONSTRAINT chk_score_events_reversal_ref CHECK ((((kind)::text <> 'reversal'::text) OR (reverses_event_id IS NOT NULL)))
);

--
-- Name: score_events_seq_seq; Type: SEQUENCE
--

CREATE SEQUENCE score_events_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: score_events_seq_seq; Type: SEQUENCE OWNED BY
--

ALTER SEQUENCE score_events_seq_seq OWNED BY score_events.seq;

--
-- Name: session_questions; Type: TABLE
--

CREATE TABLE session_questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    game_question_id uuid NOT NULL,
    ordinal smallint NOT NULL,
    status character varying(12) NOT NULL,
    answer_mode character varying(8) NOT NULL,
    points bigint NOT NULL,
    correct_option_id uuid NOT NULL,
    scoring_rule character varying(40) NOT NULL,
    shown_at timestamp with time zone NOT NULL,
    first_opened_at timestamp with time zone,
    closed_at timestamp with time zone,
    revealed_at timestamp with time zone,
    scoring_generation smallint DEFAULT 0 NOT NULL,
    CONSTRAINT chk_session_questions_status CHECK (((status)::text = ANY ((ARRAY['shown'::character varying, 'answering'::character varying, 'locked'::character varying, 'revealed'::character varying, 'skipped'::character varying, 'voided'::character varying])::text[])))
);

--
-- Name: session_transitions; Type: TABLE
--

CREATE TABLE session_transitions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    version_after bigint NOT NULL,
    action character varying(24) NOT NULL,
    from_status character varying(16) NOT NULL,
    to_status character varying(16) NOT NULL,
    params jsonb,
    actor_type character varying(8),
    actor_id uuid,
    request_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_session_transitions_actor_type CHECK (((actor_type IS NULL) OR ((actor_type)::text = ANY ((ARRAY['host'::character varying, 'system'::character varying, 'admin'::character varying])::text[]))))
);

--
-- Name: stage_teams; Type: TABLE
--

CREATE TABLE stage_teams (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    stage_id uuid NOT NULL,
    team_id uuid NOT NULL,
    "position" smallint NOT NULL,
    status character varying(12) DEFAULT 'active'::character varying NOT NULL,
    entry character varying(12) DEFAULT 'manual'::character varying NOT NULL,
    final_rank smallint,
    withdrawn_at timestamp with time zone,
    withdraw_reason character varying(200),
    withdrawn_by character varying(8),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_stage_teams_entry CHECK (((entry)::text = ANY ((ARRAY['manual'::character varying, 'advanced'::character varying])::text[]))),
    CONSTRAINT chk_stage_teams_status CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'withdrawn'::character varying, 'advanced'::character varying, 'eliminated'::character varying])::text[]))),
    CONSTRAINT chk_stage_teams_withdrawn_by CHECK (((withdrawn_by IS NULL) OR ((withdrawn_by)::text = ANY ((ARRAY['host'::character varying, 'admin'::character varying])::text[]))))
);

--
-- Name: theme_assets; Type: TABLE
--

CREATE TABLE theme_assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    theme_id uuid NOT NULL,
    kind character varying(24) NOT NULL,
    media_asset_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_theme_assets_kind CHECK (((kind)::text = ANY ((ARRAY['logo'::character varying, 'background_image'::character varying, 'font_regular'::character varying, 'font_bold'::character varying, 'sound_join'::character varying, 'sound_question'::character varying, 'sound_start'::character varying, 'sound_tick'::character varying, 'sound_tick_end'::character varying, 'sound_lock'::character varying, 'sound_answer'::character varying, 'sound_correct'::character varying, 'sound_wrong'::character varying, 'sound_board'::character varying, 'sound_stage'::character varying, 'sound_final'::character varying, 'sound_offline'::character varying])::text[])))
);

--
-- Name: themes; Type: TABLE
--

CREATE TABLE themes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(80) NOT NULL,
    colors jsonb NOT NULL,
    font_family character varying(40) DEFAULT 'system'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: users; Type: TABLE
--

CREATE TABLE users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email character varying(254) NOT NULL,
    name character varying(80) NOT NULL,
    password_hash character varying(100) NOT NULL,
    ui_locale character varying(5),
    token_version bigint DEFAULT 1 NOT NULL,
    failed_login_count bigint DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_users_ui_locale CHECK (((ui_locale IS NULL) OR ((ui_locale)::text = ANY ((ARRAY['tr'::character varying, 'en'::character varying])::text[]))))
);

--
-- Name: score_events seq; Type: DEFAULT
--

ALTER TABLE ONLY score_events ALTER COLUMN seq SET DEFAULT nextval('score_events_seq_seq'::regclass);

--
-- Name: access_tickets access_tickets_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY access_tickets
    ADD CONSTRAINT access_tickets_pkey PRIMARY KEY (id);

--
-- Name: answers answers_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY answers
    ADD CONSTRAINT answers_pkey PRIMARY KEY (id);

--
-- Name: display_sessions display_sessions_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY display_sessions
    ADD CONSTRAINT display_sessions_pkey PRIMARY KEY (id);

--
-- Name: game_options game_options_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY game_options
    ADD CONSTRAINT game_options_pkey PRIMARY KEY (id);

--
-- Name: game_questions game_questions_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY game_questions
    ADD CONSTRAINT game_questions_pkey PRIMARY KEY (id);

--
-- Name: game_sessions game_sessions_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY game_sessions
    ADD CONSTRAINT game_sessions_pkey PRIMARY KEY (id);

--
-- Name: game_stages game_stages_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY game_stages
    ADD CONSTRAINT game_stages_pkey PRIMARY KEY (id);

--
-- Name: game_teams game_teams_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY game_teams
    ADD CONSTRAINT game_teams_pkey PRIMARY KEY (id);

--
-- Name: games games_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY games
    ADD CONSTRAINT games_pkey PRIMARY KEY (id);

--
-- Name: host_sessions host_sessions_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY host_sessions
    ADD CONSTRAINT host_sessions_pkey PRIMARY KEY (id);

--
-- Name: media_assets media_assets_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY media_assets
    ADD CONSTRAINT media_assets_pkey PRIMARY KEY (id);

--
-- Name: options options_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY options
    ADD CONSTRAINT options_pkey PRIMARY KEY (id);

--
-- Name: player_devices player_devices_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY player_devices
    ADD CONSTRAINT player_devices_pkey PRIMARY KEY (id);

--
-- Name: questions questions_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY questions
    ADD CONSTRAINT questions_pkey PRIMARY KEY (id);

--
-- Name: quiz_teams quiz_teams_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY quiz_teams
    ADD CONSTRAINT quiz_teams_pkey PRIMARY KEY (id);

--
-- Name: quizzes quizzes_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY quizzes
    ADD CONSTRAINT quizzes_pkey PRIMARY KEY (id);

--
-- Name: score_events score_events_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY score_events
    ADD CONSTRAINT score_events_pkey PRIMARY KEY (id);

--
-- Name: session_questions session_questions_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY session_questions
    ADD CONSTRAINT session_questions_pkey PRIMARY KEY (id);

--
-- Name: session_transitions session_transitions_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY session_transitions
    ADD CONSTRAINT session_transitions_pkey PRIMARY KEY (id);

--
-- Name: stage_teams stage_teams_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY stage_teams
    ADD CONSTRAINT stage_teams_pkey PRIMARY KEY (id);

--
-- Name: theme_assets theme_assets_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY theme_assets
    ADD CONSTRAINT theme_assets_pkey PRIMARY KEY (id);

--
-- Name: themes themes_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY themes
    ADD CONSTRAINT themes_pkey PRIMARY KEY (id);

--
-- Name: users users_pkey; Type: CONSTRAINT
--

ALTER TABLE ONLY users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

--
-- Name: access_tickets_host_idx; Type: INDEX
--

CREATE INDEX access_tickets_host_idx ON access_tickets USING btree (created_by_host_session, kind);

--
-- Name: access_tickets_ticket_hash_key; Type: INDEX
--

CREATE UNIQUE INDEX access_tickets_ticket_hash_key ON access_tickets USING btree (ticket_hash);

--
-- Name: answers_one_valid_per_team; Type: INDEX
--

CREATE UNIQUE INDEX answers_one_valid_per_team ON answers USING btree (sq_id, team_id) WHERE (voided_at IS NULL);

--
-- Name: answers_session_request_key; Type: INDEX
--

CREATE UNIQUE INDEX answers_session_request_key ON answers USING btree (session_id, request_id);

--
-- Name: answers_sq_voided_idx; Type: INDEX
--

CREATE INDEX answers_sq_voided_idx ON answers USING btree (sq_id, voided_at);

--
-- Name: display_sessions_token_hash_key; Type: INDEX
--

CREATE UNIQUE INDEX display_sessions_token_hash_key ON display_sessions USING btree (token_hash);

--
-- Name: game_options_one_correct_per_question; Type: INDEX
--

CREATE UNIQUE INDEX game_options_one_correct_per_question ON game_options USING btree (game_question_id) WHERE is_correct;

--
-- Name: game_options_question_position_key; Type: INDEX
--

CREATE UNIQUE INDEX game_options_question_position_key ON game_options USING btree (game_question_id, "position");

--
-- Name: game_questions_stage_position_key; Type: INDEX
--

CREATE UNIQUE INDEX game_questions_stage_position_key ON game_questions USING btree (stage_id, "position");

--
-- Name: game_sessions_one_finished_per_stage; Type: INDEX
--

CREATE UNIQUE INDEX game_sessions_one_finished_per_stage ON game_sessions USING btree (stage_id) WHERE ((status)::text = 'finished'::text);

--
-- Name: game_sessions_one_open_per_game; Type: INDEX
--

CREATE UNIQUE INDEX game_sessions_one_open_per_game ON game_sessions USING btree (game_id) WHERE ((status)::text <> ALL ((ARRAY['finished'::character varying, 'aborted'::character varying])::text[]));

--
-- Name: game_sessions_status_idx; Type: INDEX
--

CREATE INDEX game_sessions_status_idx ON game_sessions USING btree (status);

--
-- Name: game_stages_game_position_key; Type: INDEX
--

CREATE UNIQUE INDEX game_stages_game_position_key ON game_stages USING btree (game_id, "position");

--
-- Name: game_teams_game_idx; Type: INDEX
--

CREATE INDEX game_teams_game_idx ON game_teams USING btree (game_id);

--
-- Name: game_teams_game_name_key; Type: INDEX
--

CREATE UNIQUE INDEX game_teams_game_name_key ON game_teams USING btree (game_id, name_key) WHERE (name_key IS NOT NULL);

--
-- Name: game_teams_quiz_team_idx; Type: INDEX
--

CREATE INDEX game_teams_quiz_team_idx ON game_teams USING btree (quiz_team_id);

--
-- Name: games_one_open_per_quiz; Type: INDEX
--

CREATE UNIQUE INDEX games_one_open_per_quiz ON games USING btree (quiz_id) WHERE ((status)::text = 'open'::text);

--
-- Name: games_open_pin_key; Type: INDEX
--

CREATE UNIQUE INDEX games_open_pin_key ON games USING btree (pin) WHERE ((status)::text = 'open'::text);

--
-- Name: games_quiz_started_idx; Type: INDEX
--

CREATE INDEX games_quiz_started_idx ON games USING btree (quiz_id, started_at DESC);

--
-- Name: host_sessions_game_idx; Type: INDEX
--

CREATE INDEX host_sessions_game_idx ON host_sessions USING btree (game_id);

--
-- Name: host_sessions_token_hash_key; Type: INDEX
--

CREATE UNIQUE INDEX host_sessions_token_hash_key ON host_sessions USING btree (token_hash);

--
-- Name: media_assets_sha256_idx; Type: INDEX
--

CREATE INDEX media_assets_sha256_idx ON media_assets USING btree (sha256);

--
-- Name: media_assets_storage_key_key; Type: INDEX
--

CREATE UNIQUE INDEX media_assets_storage_key_key ON media_assets USING btree (storage_key);

--
-- Name: options_one_correct_per_question; Type: INDEX
--

CREATE UNIQUE INDEX options_one_correct_per_question ON options USING btree (question_id) WHERE is_correct;

--
-- Name: options_question_position_key; Type: INDEX
--

CREATE UNIQUE INDEX options_question_position_key ON options USING btree (question_id, "position");

--
-- Name: player_devices_team_idx; Type: INDEX
--

CREATE INDEX player_devices_team_idx ON player_devices USING btree (team_id);

--
-- Name: player_devices_token_hash_key; Type: INDEX
--

CREATE UNIQUE INDEX player_devices_token_hash_key ON player_devices USING btree (token_hash);

--
-- Name: questions_quiz_position_key; Type: INDEX
--

CREATE UNIQUE INDEX questions_quiz_position_key ON questions USING btree (quiz_id, "position");

--
-- Name: quiz_teams_join_code_key; Type: INDEX
--

CREATE UNIQUE INDEX quiz_teams_join_code_key ON quiz_teams USING btree (join_code);

--
-- Name: quiz_teams_quiz_position_key; Type: INDEX
--

CREATE UNIQUE INDEX quiz_teams_quiz_position_key ON quiz_teams USING btree (quiz_id, "position");

--
-- Name: quizzes_updated_idx; Type: INDEX
--

CREATE INDEX quizzes_updated_idx ON quizzes USING btree (updated_at DESC);

--
-- Name: score_events_idempotency_key_key; Type: INDEX
--

CREATE UNIQUE INDEX score_events_idempotency_key_key ON score_events USING btree (idempotency_key);

--
-- Name: score_events_reverses_event_id_key; Type: INDEX
--

CREATE UNIQUE INDEX score_events_reverses_event_id_key ON score_events USING btree (reverses_event_id);

--
-- Name: score_events_seq_key; Type: INDEX
--

CREATE UNIQUE INDEX score_events_seq_key ON score_events USING btree (seq);

--
-- Name: score_events_session_team_idx; Type: INDEX
--

CREATE INDEX score_events_session_team_idx ON score_events USING btree (session_id, team_id);

--
-- Name: score_events_sq_idx; Type: INDEX
--

CREATE INDEX score_events_sq_idx ON score_events USING btree (sq_id);

--
-- Name: score_events_stage_team_idx; Type: INDEX
--

CREATE INDEX score_events_stage_team_idx ON score_events USING btree (stage_id, team_id);

--
-- Name: session_questions_question_idx; Type: INDEX
--

CREATE INDEX session_questions_question_idx ON session_questions USING btree (game_question_id);

--
-- Name: session_questions_session_ordinal_key; Type: INDEX
--

CREATE UNIQUE INDEX session_questions_session_ordinal_key ON session_questions USING btree (session_id, ordinal);

--
-- Name: session_questions_session_question_key; Type: INDEX
--

CREATE UNIQUE INDEX session_questions_session_question_key ON session_questions USING btree (session_id, game_question_id);

--
-- Name: session_transitions_session_idx; Type: INDEX
--

CREATE INDEX session_transitions_session_idx ON session_transitions USING btree (session_id, version_after);

--
-- Name: session_transitions_session_request_key; Type: INDEX
--

CREATE UNIQUE INDEX session_transitions_session_request_key ON session_transitions USING btree (session_id, request_id);

--
-- Name: stage_teams_stage_position_key; Type: INDEX
--

CREATE UNIQUE INDEX stage_teams_stage_position_key ON stage_teams USING btree (stage_id, "position");

--
-- Name: stage_teams_stage_team_key; Type: INDEX
--

CREATE UNIQUE INDEX stage_teams_stage_team_key ON stage_teams USING btree (stage_id, team_id);

--
-- Name: stage_teams_team_idx; Type: INDEX
--

CREATE INDEX stage_teams_team_idx ON stage_teams USING btree (team_id);

--
-- Name: theme_assets_theme_kind_key; Type: INDEX
--

CREATE UNIQUE INDEX theme_assets_theme_kind_key ON theme_assets USING btree (theme_id, kind);

--
-- Name: themes_name_key; Type: INDEX
--

CREATE UNIQUE INDEX themes_name_key ON themes USING btree (name);

--
-- Name: users_email_key; Type: INDEX
--

CREATE UNIQUE INDEX users_email_key ON users USING btree (email);

--
-- Name: users_single_row; Type: INDEX
--

CREATE UNIQUE INDEX users_single_row ON users USING btree ((true));

--
-- Name: score_events score_events_immutable; Type: TRIGGER
--

CREATE TRIGGER score_events_immutable BEFORE DELETE OR UPDATE ON score_events FOR EACH ROW EXECUTE FUNCTION sorla_score_events_immutable();

--
-- Name: score_events score_events_no_truncate; Type: TRIGGER
--

CREATE TRIGGER score_events_no_truncate BEFORE TRUNCATE ON score_events FOR EACH STATEMENT EXECUTE FUNCTION sorla_score_events_immutable();

--
-- Name: access_tickets fk_access_tickets_created_by_host_session; Type: FK CONSTRAINT
--

ALTER TABLE ONLY access_tickets
    ADD CONSTRAINT fk_access_tickets_created_by_host_session FOREIGN KEY (created_by_host_session) REFERENCES host_sessions(id) ON DELETE CASCADE;

--
-- Name: access_tickets fk_access_tickets_game_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY access_tickets
    ADD CONSTRAINT fk_access_tickets_game_id FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE;

--
-- Name: answers fk_answers_option_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY answers
    ADD CONSTRAINT fk_answers_option_id FOREIGN KEY (option_id) REFERENCES game_options(id) ON DELETE RESTRICT;

--
-- Name: answers fk_answers_session_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY answers
    ADD CONSTRAINT fk_answers_session_id FOREIGN KEY (session_id) REFERENCES game_sessions(id) ON DELETE CASCADE;

--
-- Name: answers fk_answers_sq_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY answers
    ADD CONSTRAINT fk_answers_sq_id FOREIGN KEY (sq_id) REFERENCES session_questions(id) ON DELETE CASCADE;

--
-- Name: answers fk_answers_team_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY answers
    ADD CONSTRAINT fk_answers_team_id FOREIGN KEY (team_id) REFERENCES game_teams(id) ON DELETE RESTRICT;

--
-- Name: display_sessions fk_display_sessions_created_by_host_session; Type: FK CONSTRAINT
--

ALTER TABLE ONLY display_sessions
    ADD CONSTRAINT fk_display_sessions_created_by_host_session FOREIGN KEY (created_by_host_session) REFERENCES host_sessions(id) ON DELETE SET NULL;

--
-- Name: display_sessions fk_display_sessions_game_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY display_sessions
    ADD CONSTRAINT fk_display_sessions_game_id FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE;

--
-- Name: game_options fk_game_options_audio_asset_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_options
    ADD CONSTRAINT fk_game_options_audio_asset_id FOREIGN KEY (audio_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;

--
-- Name: game_options fk_game_options_game_question_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_options
    ADD CONSTRAINT fk_game_options_game_question_id FOREIGN KEY (game_question_id) REFERENCES game_questions(id) ON DELETE CASCADE;

--
-- Name: game_questions fk_game_questions_audio_asset_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_questions
    ADD CONSTRAINT fk_game_questions_audio_asset_id FOREIGN KEY (audio_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;

--
-- Name: game_questions fk_game_questions_game_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_questions
    ADD CONSTRAINT fk_game_questions_game_id FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE;

--
-- Name: game_questions fk_game_questions_image_asset_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_questions
    ADD CONSTRAINT fk_game_questions_image_asset_id FOREIGN KEY (image_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;

--
-- Name: game_questions fk_game_questions_source_question_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_questions
    ADD CONSTRAINT fk_game_questions_source_question_id FOREIGN KEY (source_question_id) REFERENCES questions(id) ON DELETE SET NULL;

--
-- Name: game_questions fk_game_questions_stage_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_questions
    ADD CONSTRAINT fk_game_questions_stage_id FOREIGN KEY (stage_id) REFERENCES game_stages(id) ON DELETE CASCADE;

--
-- Name: game_sessions fk_game_sessions_created_by_host_session; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_sessions
    ADD CONSTRAINT fk_game_sessions_created_by_host_session FOREIGN KEY (created_by_host_session) REFERENCES host_sessions(id) ON DELETE SET NULL;

--
-- Name: game_sessions fk_game_sessions_current_sq_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_sessions
    ADD CONSTRAINT fk_game_sessions_current_sq_id FOREIGN KEY (current_sq_id) REFERENCES session_questions(id);

--
-- Name: game_sessions fk_game_sessions_game_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_sessions
    ADD CONSTRAINT fk_game_sessions_game_id FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE;

--
-- Name: game_sessions fk_game_sessions_stage_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_sessions
    ADD CONSTRAINT fk_game_sessions_stage_id FOREIGN KEY (stage_id) REFERENCES game_stages(id) ON DELETE CASCADE;

--
-- Name: game_stages fk_game_stages_game_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_stages
    ADD CONSTRAINT fk_game_stages_game_id FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE;

--
-- Name: game_teams fk_game_teams_game_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_teams
    ADD CONSTRAINT fk_game_teams_game_id FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE;

--
-- Name: game_teams fk_game_teams_logo_asset_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_teams
    ADD CONSTRAINT fk_game_teams_logo_asset_id FOREIGN KEY (logo_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;

--
-- Name: game_teams fk_game_teams_quiz_team_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY game_teams
    ADD CONSTRAINT fk_game_teams_quiz_team_id FOREIGN KEY (quiz_team_id) REFERENCES quiz_teams(id) ON DELETE SET NULL;

--
-- Name: games fk_games_quiz_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY games
    ADD CONSTRAINT fk_games_quiz_id FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE;

--
-- Name: games fk_games_theme_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY games
    ADD CONSTRAINT fk_games_theme_id FOREIGN KEY (theme_id) REFERENCES themes(id) ON DELETE SET NULL;

--
-- Name: host_sessions fk_host_sessions_game_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY host_sessions
    ADD CONSTRAINT fk_host_sessions_game_id FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE;

--
-- Name: media_assets fk_media_assets_uploaded_by; Type: FK CONSTRAINT
--

ALTER TABLE ONLY media_assets
    ADD CONSTRAINT fk_media_assets_uploaded_by FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL;

--
-- Name: options fk_options_audio_asset_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY options
    ADD CONSTRAINT fk_options_audio_asset_id FOREIGN KEY (audio_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;

--
-- Name: options fk_options_question_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY options
    ADD CONSTRAINT fk_options_question_id FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE;

--
-- Name: player_devices fk_player_devices_game_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY player_devices
    ADD CONSTRAINT fk_player_devices_game_id FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE;

--
-- Name: player_devices fk_player_devices_team_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY player_devices
    ADD CONSTRAINT fk_player_devices_team_id FOREIGN KEY (team_id) REFERENCES game_teams(id) ON DELETE CASCADE;

--
-- Name: questions fk_questions_audio_asset_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY questions
    ADD CONSTRAINT fk_questions_audio_asset_id FOREIGN KEY (audio_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;

--
-- Name: questions fk_questions_image_asset_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY questions
    ADD CONSTRAINT fk_questions_image_asset_id FOREIGN KEY (image_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;

--
-- Name: questions fk_questions_quiz_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY questions
    ADD CONSTRAINT fk_questions_quiz_id FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE;

--
-- Name: quiz_teams fk_quiz_teams_logo_asset_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY quiz_teams
    ADD CONSTRAINT fk_quiz_teams_logo_asset_id FOREIGN KEY (logo_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;

--
-- Name: quiz_teams fk_quiz_teams_quiz_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY quiz_teams
    ADD CONSTRAINT fk_quiz_teams_quiz_id FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE;

--
-- Name: quizzes fk_quizzes_cover_asset_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY quizzes
    ADD CONSTRAINT fk_quizzes_cover_asset_id FOREIGN KEY (cover_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;

--
-- Name: quizzes fk_quizzes_theme_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY quizzes
    ADD CONSTRAINT fk_quizzes_theme_id FOREIGN KEY (theme_id) REFERENCES themes(id) ON DELETE SET NULL;

--
-- Name: score_events fk_score_events_reverses_event_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY score_events
    ADD CONSTRAINT fk_score_events_reverses_event_id FOREIGN KEY (reverses_event_id) REFERENCES score_events(id);

--
-- Name: score_events fk_score_events_session_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY score_events
    ADD CONSTRAINT fk_score_events_session_id FOREIGN KEY (session_id) REFERENCES game_sessions(id) ON DELETE CASCADE;

--
-- Name: score_events fk_score_events_sq_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY score_events
    ADD CONSTRAINT fk_score_events_sq_id FOREIGN KEY (sq_id) REFERENCES session_questions(id);

--
-- Name: score_events fk_score_events_stage_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY score_events
    ADD CONSTRAINT fk_score_events_stage_id FOREIGN KEY (stage_id) REFERENCES game_stages(id) ON DELETE CASCADE;

--
-- Name: score_events fk_score_events_team_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY score_events
    ADD CONSTRAINT fk_score_events_team_id FOREIGN KEY (team_id) REFERENCES game_teams(id) ON DELETE RESTRICT;

--
-- Name: session_questions fk_session_questions_game_question_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY session_questions
    ADD CONSTRAINT fk_session_questions_game_question_id FOREIGN KEY (game_question_id) REFERENCES game_questions(id) ON DELETE RESTRICT;

--
-- Name: session_questions fk_session_questions_session_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY session_questions
    ADD CONSTRAINT fk_session_questions_session_id FOREIGN KEY (session_id) REFERENCES game_sessions(id) ON DELETE CASCADE;

--
-- Name: session_transitions fk_session_transitions_session_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY session_transitions
    ADD CONSTRAINT fk_session_transitions_session_id FOREIGN KEY (session_id) REFERENCES game_sessions(id) ON DELETE CASCADE;

--
-- Name: stage_teams fk_stage_teams_stage_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY stage_teams
    ADD CONSTRAINT fk_stage_teams_stage_id FOREIGN KEY (stage_id) REFERENCES game_stages(id) ON DELETE CASCADE;

--
-- Name: stage_teams fk_stage_teams_team_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY stage_teams
    ADD CONSTRAINT fk_stage_teams_team_id FOREIGN KEY (team_id) REFERENCES game_teams(id) ON DELETE CASCADE;

--
-- Name: theme_assets fk_theme_assets_media_asset_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY theme_assets
    ADD CONSTRAINT fk_theme_assets_media_asset_id FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE RESTRICT;

--
-- Name: theme_assets fk_theme_assets_theme_id; Type: FK CONSTRAINT
--

ALTER TABLE ONLY theme_assets
    ADD CONSTRAINT fk_theme_assets_theme_id FOREIGN KEY (theme_id) REFERENCES themes(id) ON DELETE CASCADE;

--
--

