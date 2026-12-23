-- Telefon eşleştirme zinciri (PC §3.15): telefon, onu bağlayan host ile birlikte iptal edilir ve 48 saatlik
-- mutlak süre zincirin başından sayılır.
ALTER TABLE host_sessions ADD COLUMN paired_by uuid;
ALTER TABLE host_sessions ADD CONSTRAINT fk_host_sessions_paired_by FOREIGN KEY (paired_by) REFERENCES host_sessions (id) ON DELETE SET NULL;
ALTER TABLE host_sessions ADD COLUMN started_at timestamptz NOT NULL DEFAULT now();
UPDATE host_sessions SET started_at = created_at;
