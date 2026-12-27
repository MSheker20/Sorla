-- "Bu cihazda oturumumu açık tut" ile hatırlanan stüdyo cihazları. Anahtarın yalnız özeti saklanır.
CREATE TABLE admin_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL CONSTRAINT fk_admin_sessions_user_id REFERENCES users(id) ON DELETE CASCADE,
  token_hash varchar(64) NOT NULL,
  token_version integer NOT NULL,
  label varchar(60) NOT NULL,
  created_at timestamptz NOT NULL,
  last_used_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX admin_sessions_token_hash_key ON admin_sessions (token_hash);
CREATE INDEX admin_sessions_user_idx ON admin_sessions (user_id);
