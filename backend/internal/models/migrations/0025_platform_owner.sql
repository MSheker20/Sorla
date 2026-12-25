-- Site sahibi işareti ve hesap işlemlerinin değişmez kaydı (PC §3.2, §3.2a, S50).
ALTER TABLE users ADD COLUMN is_platform_owner boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX users_one_platform_owner ON users (is_platform_owner) WHERE is_platform_owner;

CREATE TABLE platform_events (
  id bigserial PRIMARY KEY,
  source varchar(8) NOT NULL CONSTRAINT chk_platform_events_source CHECK (source IN ('panel','command','link')),
  actor_id uuid CONSTRAINT fk_platform_events_actor_id REFERENCES users(id) ON DELETE RESTRICT,
  action varchar(24) NOT NULL,
  account_id uuid NOT NULL CONSTRAINT fk_platform_events_account_id REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_platform_events_actor CHECK ((source = 'panel') = (actor_id IS NOT NULL))
);

CREATE FUNCTION sorla_platform_events_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'platform_events is append-only (%)', TG_OP USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER platform_events_immutable BEFORE UPDATE OR DELETE ON platform_events
FOR EACH ROW EXECUTE FUNCTION sorla_platform_events_immutable();
CREATE TRIGGER platform_events_no_truncate BEFORE TRUNCATE ON platform_events
FOR EACH STATEMENT EXECUTE FUNCTION sorla_platform_events_immutable();
