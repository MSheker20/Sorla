-- Sorgu index'leri: canlı durumda son oturum (FindLatestSession), etap oturumu (LatestSessionOfStage),
-- aktif display listesi, create_session idempotency araması, grup kullanım kontrolü ve
-- oyunla büyüyen tablolarda medya kullanım sayımı (MediaUsageCounts).
CREATE INDEX game_sessions_game_created_idx ON game_sessions (game_id, created_at DESC, id DESC);
CREATE INDEX game_sessions_stage_idx ON game_sessions (stage_id);
CREATE INDEX display_sessions_game_idx ON display_sessions (game_id);
CREATE INDEX session_transitions_request_idx ON session_transitions (request_id);
CREATE INDEX answers_team_idx ON answers (team_id);
CREATE INDEX game_questions_audio_idx ON game_questions (audio_asset_id) WHERE audio_asset_id IS NOT NULL;
CREATE INDEX game_questions_image_idx ON game_questions (image_asset_id) WHERE image_asset_id IS NOT NULL;
CREATE INDEX game_options_audio_idx ON game_options (audio_asset_id) WHERE audio_asset_id IS NOT NULL;
CREATE INDEX game_slides_image_idx ON game_slides (image_asset_id) WHERE image_asset_id IS NOT NULL;
CREATE INDEX game_teams_logo_idx ON game_teams (logo_asset_id) WHERE logo_asset_id IS NOT NULL;
