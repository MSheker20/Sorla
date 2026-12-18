#!/usr/bin/env bash
# Sunucuda /opt/sorla içinde: ./backup.sh [etiket]   (cron: 15 3 * * * /opt/sorla/backup.sh daily)
# Veritabanı (pg_dump -Fc) ve /uploads arşivini backups/ altına yazar, geri yüklenebildiğini dener
# (verify-backup.sh) ve şifreli olarak sunucu dışına kopyalar (rclone.conf, DEPLOY §10.3).
# 14 günden eski yerel, 30 günden eski uzak "daily" yedekleri siler; etiketlilere dokunmaz.
# LOCAL_ONLY=1: yalnız yerel yedek (deploy.sh; R2 kesintisi dağıtımı durdurmasın).
set -euo pipefail

label="${1:-manual}"
[[ "$label" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "backup.sh: geçersiz etiket" >&2; exit 1; }

cd "$(dirname "$0")"
umask 077
mkdir -p backups
stamp="$(date +%Y%m%d-%H%M%S)"
compose=(docker compose -f docker-compose.prod.yml)
db="db-${stamp}-${label}.dump"
uploads="uploads-${stamp}-${label}.tar.gz"

# Yarım kalan dosya geçerli yedek sanılmasın: ad ancak iş bitince verilir.
trap 'rm -f "backups/$db.part" "backups/$uploads.part"' EXIT
"${compose[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "backups/$db.part"
# Konteyner root'tur (medya 65532:101, 0640); arşiv çağıranın kullanıcısına ve 0600'e çevrilir.
docker run --rm -v sorla_uploads:/data:ro -v "$PWD/backups:/backup" busybox sh -c \
  "tar czf /backup/$uploads.part -C /data . && chown $(id -u):$(id -g) /backup/$uploads.part && chmod 600 /backup/$uploads.part"
mv "backups/$db.part" "backups/$db"
mv "backups/$uploads.part" "backups/$uploads"

find backups -maxdepth 1 -type f \( -name 'db-*-daily.dump' -o -name 'uploads-*-daily.tar.gz' \) -mtime +14 -delete
echo "backup.sh: backups/$db, backups/$uploads"
[[ "${LOCAL_ONLY:-}" != 1 ]] || exit 0

# Doğrulama hatası kopyayı engellemez (eksik bir medya, hiç yedek olmamasından iyidir); sonda hata döner.
verified=1
./verify-backup.sh "backups/$db" "backups/$uploads" || verified=0

[[ -f rclone.conf ]] || { echo "backup.sh: rclone.conf yok, sunucu dışına KOPYALANMADI (DEPLOY §10.3)" >&2; exit 1; }
rclone=(docker run --rm -v "$PWD/rclone.conf:/config/rclone/rclone.conf:ro" -v "$PWD/backups:/backup:ro" rclone/rclone:1)
"${rclone[@]}" copy /backup offsite: --include "/$db" --include "/$uploads"
# Kopyayı uzaktan okuyup yereldekiyle karşılaştırır (şifre çözme dahil).
"${rclone[@]}" check /backup offsite: --one-way --download --include "/$db" --include "/$uploads"
[[ "$verified" == 1 ]] || { echo "backup.sh: kopyalandı ama DOĞRULAMA BAŞARISIZ; eski uzak yedekler silinmedi" >&2; exit 1; }
"${rclone[@]}" delete offsite: --min-age 30d --include '/*-daily.*'
echo "backup.sh: sunucu dışına kopyalandı ve karşılaştırıldı"
