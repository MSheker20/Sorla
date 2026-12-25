-- Tek kullanımlık şifre belirleme bağlantıları ve "şifre bekleniyor" durumu (PC §3.2, §3.2b, S50).
ALTER TABLE users ADD COLUMN password_pending boolean NOT NULL DEFAULT false;

CREATE TABLE account_links (
  user_id uuid PRIMARY KEY CONSTRAINT fk_account_links_user_id REFERENCES users(id) ON DELETE CASCADE,
  link_hash varchar(64) NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX account_links_link_hash_key ON account_links (link_hash);
