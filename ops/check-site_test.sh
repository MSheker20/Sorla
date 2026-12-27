#!/usr/bin/env bash
# check-site.sh'ı sahte curl ve gh ile sınar; ağa çıkmaz.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/bin"
cat > "$work/bin/curl" <<'SH2'
#!/usr/bin/env bash
case "$*" in
  */health/ready*) echo x >> "$WORK/tries"; [[ "$(wc -l < "$WORK/tries")" -le "${DOWN_FOR:-0}" ]] && printf '%s' "$DOWN" || printf '{"status":"ready"} HTTP 200' ;;
  */health/backup*) printf '%s' "$BACKUP" ;;
esac
SH2
# issues.json açık issue'lardır; yazma çağrıları calls dosyasına düşer.
cat > "$work/bin/gh" <<'SH2'
#!/usr/bin/env bash
if [[ "$2" == *"/issues?"* ]]; then
  [[ "$2" == *"creator=github-actions%5Bbot%5D"* ]] || exit 1
  cat "$WORK/issues.json"; exit
fi
printf '%s\n' "$*" >> "$WORK/calls"
SH2
chmod +x "$work/bin/"*
export WORK="$work" PATH="$work/bin:$PATH" SITE_URL=https://example.test/ GITHUB_REPOSITORY=Sahip/Depo RETRY_WAIT=0

fail() { echo "check-site_test.sh: $1" >&2; cat "$work/calls" >&2; exit 1; }
# run <açık issue başlığı ya da boş> [seçenek]
run() {
  : > "$work/calls"; : > "$work/tries"
  if [[ -n "$1" ]]; then jq -n --arg t "$1" '[{number: 7, title: $t}]' > "$work/issues.json"; else echo '[]' > "$work/issues.json"; fi
  "$here/check-site.sh" "${@:2}" > "$work/out" || fail "çıkış kodu"
}
quiet() { [[ ! -s "$work/calls" ]] || fail "$1"; }
has() { grep -qF -- "$1" "$work/calls" || fail "beklenen çağrı yok: $1"; }

down="Uyarı: Sorla'ya ulaşılamıyor"
bad="Uyarı: Sorla'nın gece yedeği alınamadı"
export DOWN=' HTTP 000' BACKUP='{"status":"ok"}'

run ""; quiet "sorun yokken yazdı"
DOWN_FOR=3 run ""; quiet "kısa kesinti alarm verdi"
DOWN_FOR=9 run ""; has "title=$down"; has "@Sahip"; has "assignees[]=Sahip"; has "hiç yanıt vermiyor"
DOWN='{"status":"db_unavailable"} HTTP 503' DOWN_FOR=9 run ""; has "veritabanına ulaşamıyor"
DOWN='<html> HTTP 502' DOWN_FOR=9 run ""; has "(502 kodu)"
DOWN_FOR=9 run "$down"; quiet "aynı kesintiyi iki kez bildirdi"
DOWN_FOR=9 run "" --dry-run; quiet "dry-run yazdı"
run "$down"; has "issues/7/comments"; has "-X PATCH repos/Sahip/Depo/issues/7 -f state=closed"

BACKUP='{"status":"failed"}' run ""; has "title=$bad"; has "kopyalanamadı"
BACKUP='{"status":"stale"}' run ""; has "title=$bad"; has "26 saatte"
BACKUP='{"status":"failed"}' run "$bad"; quiet "aynı yedeği iki kez bildirdi"
run "$bad"; has "issues/7 -f state=closed"
BACKUP='<!doctype html>' run ""; quiet "eski sürümde alarm verdi"
grep -q '::warning::' "$work/out" || fail "okunamayan durum sessiz kaldı"

run "" --test; has "title=Deneme:"
echo "check-site_test.sh: tamam"
