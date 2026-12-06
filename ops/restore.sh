#!/usr/bin/env bash
# Sunucuda /opt/sorla içinde: ./restore.sh backups/db-….dump [backups/uploads-….tar.gz]
# Veritabanını yedekten geri yükler (önce mevcut nesneleri siler) ve isteğe bağlı /uploads'u
# arşivle değiştirir. api ve web durdurulur, sonra yeniden açılır. Geri alınamaz: önce ./backup.sh.
set -euo pipefail

dump="${1:?kullanım: restore.sh <db.dump> [uploads.tar.gz]}"
uploads="${2:-}"
[[ -f "$dump" ]] || { echo "restore.sh: $dump yok" >&2; exit 1; }
[[ -z "$uploads" || -f "$uploads" ]] || { echo "restore.sh: $uploads yok" >&2; exit 1; }

cd "$(dirname "$0")"
compose=(docker compose -f docker-compose.prod.yml)

read -r -p "Canlı veritabanı '$dump' ile değiştirilecek. Devam için 'evet' yazın: " ok
[[ "$ok" == "evet" ]] || exit 1

"${compose[@]}" stop web api
"${compose[@]}" exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --single-transaction' < "$dump"
if [[ -n "$uploads" ]]; then
  docker run --rm -v sorla_uploads:/data -v "$(realpath "$uploads"):/in.tar.gz:ro" busybox \
    sh -c 'find /data -mindepth 1 -delete && tar xzf /in.tar.gz -C /data'
fi
"${compose[@]}" up -d --wait --wait-timeout 300
echo "restore.sh: geri yüklendi"
