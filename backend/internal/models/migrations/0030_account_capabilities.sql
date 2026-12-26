-- Hesap görevi, paketi ve istisnaları (Keşfet temeli). Var olan hesaplar üye ve standard olur.
ALTER TABLE users ADD COLUMN duty varchar(16) NOT NULL DEFAULT 'member'
  CONSTRAINT chk_users_duty CHECK (duty IN ('member','moderator'));
ALTER TABLE users ADD COLUMN plan varchar(16) NOT NULL DEFAULT 'standard'
  CONSTRAINT chk_users_plan CHECK (plan IN ('limited','standard','trusted','institution'));

CREATE TABLE account_overrides (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL CONSTRAINT fk_account_overrides_user_id REFERENCES users(id) ON DELETE CASCADE,
  capability varchar(16) NOT NULL CONSTRAINT chk_account_overrides_capability
    CHECK (capability IN ('explore','share','media_quota_mb','open_games','teams_per_game')),
  value integer,
  expires_at timestamptz,
  reason varchar(200),
  created_by uuid NOT NULL CONSTRAINT fk_account_overrides_created_by REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_account_overrides_value CHECK (CASE WHEN value IS NULL THEN capability = 'open_games' WHEN capability IN ('explore','share') THEN value IN (0,1) ELSE value >= 0 END)
);
-- Yetki başına en çok bir kalıcı ve bir süreli kayıt.
CREATE UNIQUE INDEX account_overrides_one_per_kind ON account_overrides (user_id, capability, (expires_at IS NULL));

-- İşlemin eski ve yeni değeri; önceki kayıtlarda boştur.
ALTER TABLE platform_events ADD COLUMN detail jsonb;

-- Stüdyodaki zilin bildirimleri. İşlemi yapan bilerek saklanmaz.
CREATE TABLE account_notifications (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL CONSTRAINT fk_account_notifications_user_id REFERENCES users(id) ON DELETE CASCADE,
  kind varchar(32) NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX account_notifications_user_idx ON account_notifications (user_id, id DESC);
