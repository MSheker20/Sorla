-- Stüdyodan ve host ekranından yazılan geri bildirimler. Çözülen satır kalır, silinen gider.
CREATE TABLE feedback_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL CONSTRAINT fk_feedback_messages_user_id REFERENCES users(id) ON DELETE CASCADE,
  kind varchar(16) NOT NULL
    CONSTRAINT chk_feedback_messages_kind CHECK (kind IN ('bug','idea','other')),
  message varchar(2000) NOT NULL,
  page varchar(200) NOT NULL,
  app_version varchar(20) NOT NULL,
  device varchar(60) NOT NULL,
  error varchar(300) NOT NULL,
  created_at timestamptz NOT NULL,
  resolved_at timestamptz
);
CREATE INDEX feedback_messages_user_idx ON feedback_messages (user_id);
CREATE INDEX feedback_messages_open_idx ON feedback_messages (created_at) WHERE resolved_at IS NULL;
