-- deploy.sh okur: yayının keseceği oyunlar (DEPLOY §11). Satır: açık|yeni biten|son işlemden bu yana dakika.
-- Açık oyunun son işlemi Yönetim panelindekiyle aynıdır (ListOpenGameActivity; TestDeployGuardQuery eşitliği sınar).
-- Yayından önceki eski şemada koşar: yalnız ilk şemanın (0001) sütunlarını kullanır. Canlı demo sayılmaz; `is_demo`
-- (0028: quiz, 0029: oyun) eski şemada olmayabilir, bu yüzden satırın JSON'undan okunur (yoksa NULL: demo değil).
SELECT count(*) FILTER (WHERE status = 'open'),
       count(*) FILTER (WHERE status = 'finished'),
       coalesce(floor(extract(epoch FROM now() - max(last_at)) / 60), 0)::int
FROM (
  SELECT g.status, CASE WHEN g.status = 'open'
      THEN greatest(g.updated_at, s.last_at, (SELECT max(t.created_at) FROM game_teams t WHERE t.game_id = g.id))
      ELSE s.last_at END AS last_at
  FROM games g
  CROSS JOIN LATERAL (SELECT max(x.updated_at) AS last_at FROM game_sessions x WHERE x.game_id = g.id) s
  WHERE (to_jsonb(g) ->> 'is_demo')::boolean IS NOT TRUE
    AND NOT EXISTS (SELECT 1 FROM quizzes q WHERE q.id = g.quiz_id AND (to_jsonb(q) ->> 'is_demo')::boolean)
) a
WHERE (status = 'open' AND last_at >= now() - interval '30 minutes')
   OR (status = 'finished' AND last_at >= now() - interval '10 minutes');
