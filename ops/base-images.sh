#!/usr/bin/env bash
# CI ve Deploy'un temel imajları (Postgres, Go, Node, nginx, buildkit) için GHCR kopyası (DEPLOY §7). Depo kökünde çalışır.
#   base-images.sh list              Dockerfile ve iş akışlarında geçen public.ecr.aws imajları
#   base-images.sh copy              hepsini GHCR'ye kopyalar (haftalık, base-images.yml)
#   base-images.sh resolve <imaj>…   nereden indirileceğini GITHUB_OUTPUT biçiminde yazar: image, contexts, missing
# Kopyası olmayan imaj için asıl adres (public.ecr.aws) verilir; iş kopya yüzünden durmaz.
set -euo pipefail

mirror="${MIRROR:-ghcr.io/msheker20/sorla-base}"
delay="${RETRY_DELAY:-3}"

copy_of() { echo "$mirror/${1#public.ecr.aws/}"; }
retry() {
  local n
  for n in 1 2 3; do
    "$@" && return 0
    [[ $n == 3 ]] || sleep $((delay * n))
  done
  return 1
}
list() {
  grep -ohE 'public\.ecr\.aws/[a-z0-9._/-]+:[A-Za-z0-9._-]+' backend/Dockerfile frontend/Dockerfile .github/workflows/*.yml | sort -u
}

case "${1:-}" in
  list) list ;;
  copy)
    failed=0
    for ref in $(list); do
      # Runner'lar amd64; öteki mimariler kopyalanmaz.
      if retry docker buildx imagetools create --platform linux/amd64 -t "$(copy_of "$ref")" "$ref"; then
        echo "kopyalandı: $ref"
      else
        echo "::error::kopyalanamadı: $ref"
        failed=1
      fi
    done
    exit "$failed"
    ;;
  resolve)
    shift
    image="" contexts="" missing=false
    for ref in "$@"; do
      copy="$(copy_of "$ref")"
      if retry docker buildx imagetools inspect "$copy" >/dev/null; then
        contexts+="$ref=docker-image://$copy"$'\n'
      else
        echo "::warning::GHCR kopyası yok ya da okunamadı, asıl adres kullanılacak: $ref" >&2
        copy="$ref" missing=true
      fi
      image="${image:-$copy}"
    done
    printf 'image=%s\nmissing=%s\ncontexts<<EOT\n%sEOT\n' "$image" "$missing" "$contexts"
    ;;
  *)
    echo "kullanım: base-images.sh list | copy | resolve <imaj>…" >&2
    exit 2
    ;;
esac
