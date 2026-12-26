-- Keşfet bildirimleri. Hesap başına quiz başına en çok bir açık bildirim durur.
CREATE TABLE quiz_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id uuid NOT NULL CONSTRAINT fk_quiz_reports_quiz_id REFERENCES quizzes(id) ON DELETE CASCADE,
  quiz_title jsonb NOT NULL,
  reporter_id uuid NOT NULL CONSTRAINT fk_quiz_reports_reporter_id REFERENCES users(id) ON DELETE RESTRICT,
  reason varchar(16) NOT NULL
    CONSTRAINT chk_quiz_reports_reason CHECK (reason IN ('wrong_info','inappropriate','copyright','personal_info','spam','other')),
  note varchar(300),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  closed_by uuid CONSTRAINT fk_quiz_reports_closed_by REFERENCES users(id) ON DELETE RESTRICT,
  outcome varchar(16),
  CONSTRAINT chk_quiz_reports_closed CHECK (
    (closed_at IS NULL AND closed_by IS NULL AND outcome IS NULL) OR
    (closed_at IS NOT NULL AND closed_by IS NOT NULL AND outcome IS NOT NULL AND outcome IN ('dismissed','removed')))
);
CREATE UNIQUE INDEX quiz_reports_open_key ON quiz_reports (quiz_id, reporter_id) WHERE closed_at IS NULL;
CREATE INDEX quiz_reports_quiz_idx ON quiz_reports (quiz_id, created_at DESC, id DESC);
