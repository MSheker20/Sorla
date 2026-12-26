-- Quiz başına en çok bir okunmamış "kopyalandı" bildirimi: yeni kopya sayıyı artırır.
CREATE UNIQUE INDEX account_notifications_quiz_copied_key ON account_notifications (user_id, (data ->> 'quiz_id'))
  WHERE kind = 'quiz_copied' AND read_at IS NULL;
