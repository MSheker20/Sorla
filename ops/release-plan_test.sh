#!/usr/bin/env bash
# release-plan.sh testleri: geçici depoda gerçek git ile. Koşu: ops/release-plan_test.sh
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/release-plan.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
git init -q -b main
git config user.name t
git config user.email t@example.com
git config commit.gpgsign false

merge() { # dosya içerik -> main'e birleştirme commit'i
  git switch -q -c work
  printf '%s\n' "$2" > "$1"
  git add "$1"
  git commit -q -m "$1"
  git switch -q main
  git merge -q --no-ff -m "Merge $1" work
  git branch -q -D work
  git update-ref refs/remotes/origin/main main
  git rev-parse main
}
expect() { # ad beklenen komut...
  local name="$1" want="$2" got
  shift 2
  got="$("$script" "$@" 2>/dev/null | tr '\n' ' ')" || got="hata"
  [[ "$got" == "$want" ]] || { echo "BAŞARISIZ: $name: beklenen '$want', gelen '$got'" >&2; exit 1; }
  echo "tamam: $name"
}

git commit -q --allow-empty -m ilk
old="$(git rev-parse main)"
r1="$(merge VERSION 2026.12.1)"
expect "VERSION'dan önceki commit yayınlanmaz" "deploy=false sha=$old version= tag=false " auto "$old"
expect "sürüm commit'i yayınlanır" "deploy=true sha=$r1 version=2026.12.1 tag=true " auto "$r1"
w1="$(merge a.txt a)"
expect "yayın durduysa sonraki iş onun yerine çıkmaz" "deploy=false sha=$w1 version=2026.12.1 tag=false " auto "$w1"
expect "elle: duran sürüm kendi commit'iyle çıkar" "deploy=true sha=$r1 version=2026.12.1 tag=true " manual
git tag v2026.12.1 "$r1"
expect "etiketli sürümün CI'ı yeniden koşarsa yayınlanmaz" "deploy=false sha=$r1 version=2026.12.1 tag=false " auto "$r1"
expect "sürüm dışı iş yayınlanmaz" "deploy=false sha=$w1 version=2026.12.1 tag=false " auto "$w1"
r2="$(merge VERSION 2026.12.2)"
git tag v2026.12.2 "$r2"
merge b.txt b >/dev/null
expect "elle: son sürüm" "deploy=true sha=$r2 version=2026.12.2 tag=false " manual ""
expect "önceki sürüme dönme" "deploy=true sha=$r1 version=2026.12.1 tag=false " manual v2026.12.1
expect "olmayan sürüm" "hata" manual 2026.12.9
expect "sürüm biçimi denetlenir" "hata" manual 'main; id'
