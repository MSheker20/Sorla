-- Soru süresi üst sınırı 5 dakikadan 1 saate çıktı (PC §3.8). Var olan sorular değişmez.
ALTER TABLE questions DROP CONSTRAINT chk_questions_time_limit_sec;
ALTER TABLE questions ADD CONSTRAINT chk_questions_time_limit_sec CHECK (time_limit_sec BETWEEN 5 AND 3600);
