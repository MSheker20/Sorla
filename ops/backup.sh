#!/usr/bin/env bash
# Sunucuda /opt/sorla içinde: ./backup.sh [etiket]   (cron: 15 3 * * * /opt/sorla/backup.sh daily)
# Veritabanı (pg_dump -Fc) ve /uploads arşivini aynı anda backups/ altına yazar; 14 günden eski
# "daily" yedekleri siler. Etiketli (pre-*, pre-event…) yedeklere dokunmaz. Sunucu dışına kopya: DEPLOY §10.3.
set -euo pipefail

label="${1:-manual}"
[[ "$label" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "backup.sh: geçersiz etiket" >&2; exit 1; }

cd "$(dirname "$0")"
umask 077
mkdir -p backups
stamp="$(date +%Y%m%d-%H%M%S)"
compose=(docker compose -f docker-compose.prod.yml)

"${compose[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "backups/db-${stamp}-${label}.dump"
# Konteyner root'tur (medya 65532:101, 0640); arşiv çağıranın kullanıcısına ve 0600'e çevrilir.
out="uploads-${stamp}-${label}.tar.gz"
docker run --rm -v sorla_uploads:/data:ro -v "$PWD/backups:/backup" busybox sh -c \
  "tar czf /backup/$out -C /data . && chown $(id -u):$(id -g) /backup/$out && chmod 600 /backup/$out"

find backups -maxdepth 1 -type f \( -name 'db-*-daily.dump' -o -name 'uploads-*-daily.tar.gz' \) -mtime +14 -delete
echo "backup.sh: backups/db-${stamp}-${label}.dump, backups/uploads-${stamp}-${label}.tar.gz"
