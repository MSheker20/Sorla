-- Canlı demo (PC §3.3, S52): hesabın geçici demo quiz'i. Listelerde görünmez, oyunuyla birlikte silinir.
ALTER TABLE quizzes ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
