#!/usr/bin/env bash
# Deploy iş akışı neyi yayınlayacağına burada karar verir (DEPLOY §11). Tam geçmiş ve etiketlerle, depo içinde çalışır.
#   release-plan.sh auto <commit>   main'de CI geçti: commit, etiketi henüz atılmamış sürüm commit'iyse yayınlanır.
#   release-plan.sh manual [sürüm]  elle: boşsa son sürüm, doluysa etiketli o sürüm (geri dönme).
# Çıktı (GITHUB_OUTPUT biçimi): deploy, sha, version, tag (yayından sonra etiket atılacak mı).
set -euo pipefail

mode="${1:?kullanım: release-plan.sh auto <commit> | manual [sürüm]}"
arg="${2:-}"

tagged() { git rev-parse -q --verify "refs/tags/v$1^{commit}"; }
# Sürümü çıkaran commit: main'in ilk ebeveyn çizgisinde VERSION'ı son değiştiren.
release_commit() { git log -1 --first-parent --format=%H "$1" -- VERSION; }
plan() { printf 'deploy=%s\nsha=%s\nversion=%s\ntag=%s\n' "$@"; }

case "$mode" in
  auto)
    head="$(git rev-parse --verify "${arg:?commit gerekli}^{commit}")"
    # VERSION'dan önceki bir commit'in CI'ı yeniden koşulursa yayınlanacak sürüm yoktur.
    version="$(git show "$head:VERSION" 2>/dev/null)" || version=""
    if [[ -z "$version" ]] || tagged "$version" >/dev/null || [[ "$(release_commit "$head")" != "$head" ]]; then
      echo "release-plan.sh: ${head:0:12} sürüm değil, site değişmez" >&2
      plan false "$head" "$version" false
    else
      plan true "$head" "$version" true
    fi
    ;;
  manual)
    version="${arg#v}"
    if [[ -n "$version" ]]; then
      [[ "$version" =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]+$ ]] || { echo "release-plan.sh: sürüm YYYY.AA.N olmalı" >&2; exit 1; }
      sha="$(tagged "$version")" || { echo "release-plan.sh: v$version etiketi yok" >&2; exit 1; }
      plan true "$sha" "$version" false
    else
      version="$(git show origin/main:VERSION)"
      if sha="$(tagged "$version")"; then
        plan true "$sha" "$version" false
      else
        plan true "$(release_commit origin/main)" "$version" true
      fi
    fi
    ;;
  *)
    echo "release-plan.sh: bilinmeyen kip '$mode'" >&2
    exit 1
    ;;
esac
