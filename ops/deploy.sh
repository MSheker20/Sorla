#!/usr/bin/env bash
# Sunucuda /opt/sorla içinde çalışır (.github/workflows/deploy.yml ya da elle):
#   ./deploy.sh <commit-sha>
# Önce yedek alır (db ayaktaysa), sonra etiketi .env'e yazar, imajları çeker ve yığın sağlıklı
# olana dek bekler. GHCR girişi çağıranın işidir. Şema: api açılışta sürümlü migration'ları uygular.
set -euo pipefail

tag="${1:?kullanım: deploy.sh <commit-sha>}"
if [[ ! "$tag" =~ ^[0-9a-f]{7,40}$ ]]; then
  echo "deploy.sh: etiket commit SHA olmalı, gelen '$tag'" >&2
  exit 1
fi

cd "$(dirname "$0")"
[[ -f .env ]] || { echo "deploy.sh: .env yok (ops/env.prod.example)" >&2; exit 1; }

compose=(docker compose -f docker-compose.prod.yml)

# Yükseltme öncesi yedek (DEPLOY §11). İlk kurulumda db henüz yoktur.
if [[ -n "$("${compose[@]}" ps -q db 2>/dev/null)" ]]; then
  LOCAL_ONLY=1 ./backup.sh "pre-${tag:0:12}"
fi

# Yeniden açılışta (reboot sonrası `up -d`) aynı imajlar çalışsın.
if grep -q '^IMAGE_TAG=' .env; then
  sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=${tag}/" .env
else
  printf 'IMAGE_TAG=%s\n' "$tag" >> .env
fi

# Gece yedeğinin durum klasörü: Docker'a kalırsa root açar ve backup.sh yazamaz.
mkdir -p status
chmod 755 status

"${compose[@]}" pull --quiet
"${compose[@]}" up -d --remove-orphans --wait --wait-timeout 300

# Sorla ses paketleri (sistem temaları; DESIGN §7.5): eksikse açılır, varsa hiçbir şey yazılmaz.
# api servisinin ortamı ve /uploads volume'ü kullanılır; yönetici bilgisi gerekmez.
"${compose[@]}" run --rm --no-deps --entrypoint /app/seed api sound-packs

# Küçük disk: bir haftadan eski, kullanılmayan imajları sil (önceki etiketler geri dönüş için kalır).
docker image prune -f --filter "until=168h" >/dev/null

echo "deploy.sh: ${tag} çalışıyor"
"${compose[@]}" ps --format 'table {{.Service}}\t{{.Status}}'
