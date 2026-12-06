-- Çok hesaplı yapı (S42, docs/ACCOUNTS.md). Mevcut içerik ilk kullanıcıya atanır; kullanıcı yoksa
-- içerik tabloları da boştur.

DROP INDEX users_single_row;
ALTER TABLE users ADD COLUMN disabled_at timestamp with time zone;

ALTER TABLE quizzes ADD COLUMN owner_id uuid;
UPDATE quizzes SET owner_id = (SELECT id FROM users ORDER BY created_at, id LIMIT 1);
ALTER TABLE quizzes ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE quizzes ADD CONSTRAINT fk_quizzes_owner_id FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT;
DROP INDEX quizzes_updated_idx;
CREATE INDEX quizzes_owner_updated_idx ON quizzes (owner_id, updated_at DESC, id DESC);

-- owner_id NULL = sistem teması.
ALTER TABLE themes ADD COLUMN owner_id uuid;
UPDATE themes SET owner_id = (SELECT id FROM users ORDER BY created_at, id LIMIT 1);
ALTER TABLE themes ADD CONSTRAINT fk_themes_owner_id FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT;
DROP INDEX themes_name_key;
CREATE UNIQUE INDEX themes_name_key ON themes (owner_id, name) NULLS NOT DISTINCT;

-- uploaded_by sahiplik alanına dönüşür; owner_id NULL = sistem medyası.
ALTER TABLE media_assets DROP CONSTRAINT fk_media_assets_uploaded_by;
ALTER TABLE media_assets RENAME COLUMN uploaded_by TO owner_id;
UPDATE media_assets SET owner_id = (SELECT id FROM users ORDER BY created_at, id LIMIT 1);
ALTER TABLE media_assets ADD CONSTRAINT fk_media_assets_owner_id FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT;
CREATE INDEX media_assets_owner_idx ON media_assets (owner_id, created_at DESC, id DESC);
