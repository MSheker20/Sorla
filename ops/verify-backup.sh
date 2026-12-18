#!/usr/bin/env bash
# ./verify-backup.sh <db.dump> <uploads.tar.gz>
# Yedeği ağsız, geçici bir PostgreSQL konteynerine geri yükler ve veritabanındaki her medya
# dosyasının arşivde olduğunu denetler. Canlı veriye dokunmaz; yalnız Docker gerekir (başka makinede de çalışır).
set -euo pipefail

dump="${1:?kullanım: verify-backup.sh <db.dump> <uploads.tar.gz>}"
uploads="${2:?kullanım: verify-backup.sh <db.dump> <uploads.tar.gz>}"

work="$(mktemp -d)"
cid=""
trap '[[ -z "$cid" ]] || docker rm -fv "$cid" >/dev/null; rm -rf "$work"' EXIT

cid="$(docker run -d --network none --memory 256m -e POSTGRES_HOST_AUTH_METHOD=trust postgres:19-alpine)"
# 127.0.0.1: ilk kurulumdaki geçici sunucu yalnız soketi dinler, hazır sanılmasın.
for _ in $(seq 60); do
  docker exec "$cid" pg_isready -q -h 127.0.0.1 -U postgres && break
  sleep 1
done
docker exec -i "$cid" pg_restore -U postgres -d postgres --no-owner --no-privileges --exit-on-error < "$dump"

sql() { docker exec "$cid" psql -U postgres -v ON_ERROR_STOP=1 -Atc "$1"; }
users="$(sql 'SELECT count(*) FROM users')"
[[ "$users" -gt 0 ]] || { echo "verify-backup.sh: users tablosu boş" >&2; exit 1; }

sql "SELECT left(storage_key, 2) || '/' || storage_key FROM media_assets" | LC_ALL=C sort > "$work/db"
tar tzf "$uploads" > "$work/tar"
sed 's|^\./||' "$work/tar" | LC_ALL=C sort > "$work/files"
missing="$(LC_ALL=C comm -23 "$work/db" "$work/files")"
[[ -z "$missing" ]] || { echo "verify-backup.sh: arşivde olmayan medya:" >&2; echo "$missing" >&2; exit 1; }

counts="$(sql "SELECT format('quiz %s, oyun %s, cevap %s, medya %s', (SELECT count(*) FROM quizzes), (SELECT count(*) FROM games), (SELECT count(*) FROM answers), (SELECT count(*) FROM media_assets))")"
echo "verify-backup.sh: geri yüklendi; hesap $users, $counts"
