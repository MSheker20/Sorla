-- deploy.sh okur: yayının keseceği oyunlar (DEPLOY §11). Satır: açık|yeni biten|son işlemden bu yana dakika.
-- Yayından önceki eski şemada koşar: yalnız ilk şemanın (0001) sütunlarını kullanır.
SELECT count(DISTINCT g.id) FILTER (WHERE g.status = 'open'),
       count(DISTINCT g.id) FILTER (WHERE g.status = 'finished'),
       coalesce(floor(extract(epoch FROM now() - max(s.updated_at)) / 60), 0)::int
FROM game_sessions s JOIN games g ON g.id = s.game_id
WHERE (g.status = 'open' AND s.updated_at >= now() - interval '30 minutes')
   OR (g.status = 'finished' AND s.updated_at >= now() - interval '10 minutes');
