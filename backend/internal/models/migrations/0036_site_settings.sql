-- Site sahibinin yönetimden değiştirdiği ayarlar: tek satır. Satır yoksa MEDIA_QUOTA_MB geçerlidir.
CREATE TABLE site_settings (
  id smallint PRIMARY KEY CONSTRAINT chk_site_settings_single CHECK (id = 1),
  media_quota_mb integer NOT NULL CONSTRAINT chk_site_settings_media_quota CHECK (media_quota_mb >= 0),
  updated_at timestamptz NOT NULL
);
