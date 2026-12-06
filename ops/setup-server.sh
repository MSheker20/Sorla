#!/usr/bin/env bash
# Sorla'yı AlterF1'in kurulu olduğu sunucuya bir kez hazırlar (DEPLOY §15). root ile:
#   sudo bash setup-server.sh --acme-email <e-posta> --deploy-key "ssh-ed25519 AAAA… sorla-deploy" [--domain sorla.msheker.dev]
# Docker, ufw ve "deploy" kullanıcısı AlterF1'in setup-server.sh'ı ile zaten kuruludur.
# /opt/sorla/.env'i üretilmiş sırlarla yazar (varsa dokunmaz), /opt/edge'i hazırlar ve günlük
# yedek cron'unu kurar. 80/443'e ve AlterF1'e dokunmaz: o geçiş edge/cutover.sh'tadır.
set -euo pipefail

domain="sorla.msheker.dev"
acme_email=""
deploy_key=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) domain="$2"; shift 2 ;;
    --acme-email) acme_email="$2"; shift 2 ;;
    --deploy-key) deploy_key="$2"; shift 2 ;;
    *) echo "bilinmeyen seçenek: $1" >&2; exit 1 ;;
  esac
done

[[ $EUID -eq 0 ]] || { echo "root ile çalıştırın (sudo)" >&2; exit 1; }
[[ "$domain" =~ ^[a-z0-9.-]+$ ]] || { echo "--domain düz bir host adı olmalı" >&2; exit 1; }
[[ "$acme_email" == *@* ]] || { echo "--acme-email zorunlu" >&2; exit 1; }
[[ "$deploy_key" =~ ^(ssh-|ecdsa-|sk-) ]] || { echo "--deploy-key (GitHub Actions açık anahtarı) zorunlu" >&2; exit 1; }
command -v docker >/dev/null || { echo "Docker yok: önce AlterF1 setup-server.sh" >&2; exit 1; }
id deploy >/dev/null 2>&1 || { echo "deploy kullanıcısı yok: önce AlterF1 setup-server.sh" >&2; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"

echo "[setup] Sorla deploy anahtarı (deploy kullanıcısı; AlterF1 anahtarı da kalır)"
auth=/home/deploy/.ssh/authorized_keys
grep -qxF "$deploy_key" "$auth" || echo "$deploy_key" >> "$auth"

echo "[setup] /opt/sorla ve .env"
install -d -m 750 -o deploy -g deploy /opt/sorla /opt/sorla/backups
env_file=/opt/sorla/.env
if [[ -f "$env_file" ]]; then
  echo "mevcut $env_file korunuyor"
else
  umask 077
  cat > "$env_file" <<ENV
IMAGE_TAG=
POSTGRES_USER=sorla
POSTGRES_DB=sorla
POSTGRES_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
PUBLIC_ORIGIN=https://${domain}
WEB_BIND=127.0.0.1:8081
LOG_LEVEL=info
TZ=Europe/Istanbul
ENV
  chown deploy:deploy "$env_file"
  chmod 600 "$env_file"
fi

echo "[setup] /opt/edge (ortak Caddy; cutover.sh başlatır)"
install -d -m 750 -o deploy -g deploy /opt/edge
install -m 640 -o deploy -g deploy "$here/edge/Caddyfile" "$here/edge/docker-compose.yml" "$here/edge/cutover.sh" /opt/edge/
chmod 750 /opt/edge/cutover.sh
printf 'ACME_EMAIL=%s\n' "$acme_email" > /opt/edge/.env
chown deploy:deploy /opt/edge/.env
chmod 600 /opt/edge/.env

echo "[setup] günlük yedek (03:15, deploy kullanıcısı)"
line='15 3 * * * /opt/sorla/backup.sh daily >> /opt/sorla/backups/backup.log 2>&1'
( crontab -u deploy -l 2>/dev/null | grep -vF '/opt/sorla/backup.sh' || true; echo "$line" ) | crontab -u deploy -

echo "[setup] tamam. Sıradaki: deploy kullanıcısıyla /opt/edge/cutover.sh, sonra GitHub ayarları ve ilk dağıtım (DEPLOY §15)."
