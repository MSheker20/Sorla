#!/usr/bin/env bash
# Sunucuda /opt/sorla içinde çalışır (.github/workflows/deploy.yml ya da elle):
#   ./deploy.sh <commit-sha> [--force]
# Oynanan oyun varsa hiçbir şeyi değiştirmeden durur (--force: yine de yayınlar). Sonra yedek alır
# (db ayaktaysa), etiketi .env'e yazar, imajları çeker ve yığın sağlıklı olana dek bekler.
# GHCR girişi çağıranın işidir. Şema: api açılışta sürümlü migration'ları uygular.
set -euo pipefail

tag="${1:?kullanım: deploy.sh <commit-sha> [--force]}"
force="${2:-}"
if [[ ! "$tag" =~ ^[0-9a-f]{7,40}$ ]]; then
  echo "deploy.sh: etiket commit SHA olmalı, gelen '$tag'" >&2
  exit 1
fi

[[ -z "$force" || "$force" == --force ]] || { echo "deploy.sh: bilinmeyen seçenek '$force'" >&2; exit 1; }

cd "$(dirname "$0")"
# Actions yeni dosyaları incoming/ altına koyar; denetim geçene dek kurulu dosyalar eski sürümünkidir.
here="$PWD"
[[ "${here##*/}" != incoming ]] || cd ..
[[ -f .env ]] || { echo "deploy.sh: .env yok (ops/env.prod.example)" >&2; exit 1; }

compose=(docker compose -f docker-compose.prod.yml)

# Açık ya da ödül töreni süren oyun yayınla kesilmesin. Okunamıyorsa (ilk kurulum, db kapalı) yayın engellenmez.
activity="$("${compose[@]}" exec -T db sh -c \
  'PGOPTIONS="-c statement_timeout=10s" psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB"' < "$here/active-games.sql")" || activity=""
if [[ ! "$activity" =~ ^[0-9]+\|[0-9]+\|[0-9]+$ ]]; then
  echo "deploy.sh: UYARI: veritabanına ulaşılamadı, oynanan oyun olup olmadığı DENETLENMEDİ; yayın sürüyor" >&2
elif [[ "$activity" != "0|0|"* ]]; then
  IFS='|' read -r open finished minutes <<< "$activity"
  echo "deploy.sh: oynanan oyun var: $open açık (son 30 dk içinde işlem), $finished yeni biten (son 10 dk). Son işlem $minutes dk önce." >&2
  if [[ -z "$force" ]]; then
    echo "deploy.sh: DURDU. Hiçbir şey değişmedi, site eski sürümle çalışıyor. Oyun bitince elle başlatın: Actions > Deploy > Run workflow." >&2
    echo "deploy.sh: Beklemeden yayınlamak için aynı yerde 'force' kutusunu işaretleyin (sunucuda: deploy.sh $tag --force)." >&2
    exit 1
  fi
  echo "deploy.sh: --force verildi, yayın yine de sürüyor" >&2
fi

if [[ "$here" != "$PWD" ]]; then
  mv -f "$here"/* .
fi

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
