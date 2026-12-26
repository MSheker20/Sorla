-- Keşfet: quiz paylaşma, kaldırma kilidi ve kopya kaydı. Var olan bütün quizler özel kalır.
ALTER TABLE quizzes ADD COLUMN visibility varchar(8) NOT NULL DEFAULT 'private'
  CONSTRAINT chk_quizzes_visibility CHECK (visibility IN ('private','public'));
ALTER TABLE quizzes ADD COLUMN category varchar(24)
  CONSTRAINT chk_quizzes_category CHECK (category IN ('history','science','music','film','sports','general','geography','literature','math','technology','art','language','other'));
ALTER TABLE quizzes ADD COLUMN audience varchar(16)
  CONSTRAINT chk_quizzes_audience CHECK (audience IN ('child','middle_school','high_school','adult','everyone'));
ALTER TABLE quizzes ADD COLUMN shared_at timestamptz;
ALTER TABLE quizzes ADD COLUMN removed_at timestamptz;
ALTER TABLE quizzes ADD COLUMN removed_by uuid CONSTRAINT fk_quizzes_removed_by REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE quizzes ADD COLUMN removed_reason varchar(16)
  CONSTRAINT chk_quizzes_removed_reason CHECK (removed_reason IN ('wrong_info','inappropriate','copyright','personal_info','spam','other'));
ALTER TABLE quizzes ADD COLUMN removed_note varchar(300);
ALTER TABLE quizzes ADD CONSTRAINT chk_quizzes_public CHECK (visibility <> 'public' OR (category IS NOT NULL AND audience IS NOT NULL AND shared_at IS NOT NULL AND removed_at IS NULL AND NOT is_demo));
CREATE INDEX quizzes_public_shared_idx ON quizzes (shared_at DESC, id DESC) WHERE visibility = 'public';

CREATE TABLE quiz_copies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_quiz_id uuid NOT NULL CONSTRAINT fk_quiz_copies_source_quiz_id REFERENCES quizzes(id) ON DELETE CASCADE,
  account_id uuid NOT NULL CONSTRAINT fk_quiz_copies_account_id REFERENCES users(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  result_quiz_id uuid NOT NULL,
  question_count bigint NOT NULL,
  missing_media bigint NOT NULL,
  theme_reset boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX quiz_copies_account_request_key ON quiz_copies (account_id, request_id);
CREATE INDEX quiz_copies_source_idx ON quiz_copies (source_quiz_id, account_id);
