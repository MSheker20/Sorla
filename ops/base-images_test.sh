#!/usr/bin/env bash
# base-images.sh testleri: sahte docker ile. Koşu: ops/base-images_test.sh
set -euo pipefail

cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export PATH="$work:$PATH" MIRROR=ghcr.io/x/base RETRY_DELAY=0 CALLS="$work/calls"
# FAIL desenine uyan çağrı başarısız olur.
cat > "$work/docker" <<'SH'
#!/usr/bin/env bash
echo "$*" >> "$CALLS"
[[ -z "${FAIL:-}" || ! "$*" =~ $FAIL ]]
SH
chmod +x "$work/docker"

check() { # ad beklenen gelen
  [[ "$2" == "$3" ]] || { printf 'BAŞARISIZ: %s\nbeklenen:\n%s\ngelen:\n%s\n' "$1" "$2" "$3" >&2; exit 1; }
  echo "tamam: $1"
}
pg=public.ecr.aws/docker/library/postgres:19-alpine
node=public.ecr.aws/docker/library/node:26-alpine

list="$(ops/base-images.sh list)"
for ref in $(sed -nE 's/^FROM (public\.ecr\.aws[^ ]+).*/\1/p' backend/Dockerfile frontend/Dockerfile) "$pg"; do
  grep -qxF "$ref" <<<"$list" || { echo "BAŞARISIZ: listede yok: $ref" >&2; exit 1; }
done
echo "tamam: liste Dockerfile ve CI imajlarını içerir"

check "kopya varsa oradan" "image=ghcr.io/x/base/docker/library/postgres:19-alpine
missing=false
contexts<<EOT
$pg=docker-image://ghcr.io/x/base/docker/library/postgres:19-alpine
$node=docker-image://ghcr.io/x/base/docker/library/node:26-alpine
EOT" "$(ops/base-images.sh resolve "$pg" "$node")"

check "kopyası olmayan asıl adresten" "image=$pg
missing=true
contexts<<EOT
$node=docker-image://ghcr.io/x/base/docker/library/node:26-alpine
EOT" "$(FAIL=postgres ops/base-images.sh resolve "$pg" "$node" 2>/dev/null)"

: > "$CALLS"
if FAIL=golang ops/base-images.sh copy >/dev/null; then echo "BAŞARISIZ: eksik kopya hata vermeli" >&2; exit 1; fi
check "bir imaj kopyalanamazsa ötekiler sürer, üç kez denenir" "$(($(wc -l <<<"$list") + 2))" "$(wc -l < "$CALLS" | tr -d ' ')"
