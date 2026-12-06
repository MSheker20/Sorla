#!/usr/bin/env bash
# 80/443'ü AlterF1'in Caddy'sinden ortak edge Caddy'ye devreder (DEPLOY §15). Sunucuda,
# deploy kullanıcısıyla: /opt/edge/cutover.sh
# AlterF1 .env'inde yalnız üç anahtarı değiştirir (önce yedekler); AlterF1 web'i düz HTTP ile
# 127.0.0.1:8088'e taşınır, edge başlar. Kesinti: birkaç saniye + sertifika alımı.
# Geri dönüş: /opt/edge/cutover.sh --rollback
set -euo pipefail

alterf1=/opt/alterf1
af1=(docker compose -f "$alterf1/docker-compose.prod.yml" --project-directory "$alterf1")
edge=(docker compose -f /opt/edge/docker-compose.yml --project-directory /opt/edge)

setkey() { # setkey KEY VALUE: .env'de anahtarı değiştirir ya da ekler
  if grep -q "^$1=" "$alterf1/.env"; then sed -i "s|^$1=.*|$1=$2|" "$alterf1/.env"; else printf '%s=%s\n' "$1" "$2" >> "$alterf1/.env"; fi
}

if [[ "${1:-}" == "--rollback" ]]; then
  backup="$(ls -t "$alterf1"/.env.pre-edge-* | head -1)"
  "${edge[@]}" down
  cp -p "$backup" "$alterf1/.env"
  "${af1[@]}" up -d --wait web
  echo "cutover.sh: geri alındı ($backup); AlterF1 yine 80/443'te"
  exit 0
fi

cp -p "$alterf1/.env" "$alterf1/.env.pre-edge-$(date +%Y%m%d-%H%M%S)"
site="$(grep '^ALTERF1_SITE_ADDRESS=' "$alterf1/.env" | cut -d= -f2-)"
[[ "$site" == "alterf1.msheker.dev" || "$site" == ":80" ]] || { echo "beklenmeyen ALTERF1_SITE_ADDRESS: $site (Caddyfile'ı kontrol edin)" >&2; exit 1; }

setkey ALTERF1_SITE_ADDRESS ":80"
setkey WEB_HTTP_PORT "127.0.0.1:8088"
setkey WEB_HTTPS_PORT "127.0.0.1:8443"
"${af1[@]}" up -d --wait web
"${edge[@]}" up -d

for _ in $(seq 1 30); do
  if curl -fsS --max-time 10 --resolve alterf1.msheker.dev:443:127.0.0.1 -o /dev/null https://alterf1.msheker.dev/api/v1/health; then
    echo "cutover.sh: AlterF1 edge üzerinden HTTPS ile yanıt veriyor"
    exit 0
  fi
  sleep 3
done
echo "cutover.sh: AlterF1 HTTPS kontrolü geçmedi; 'docker compose logs caddy' (/opt/edge) ya da --rollback" >&2
exit 1
