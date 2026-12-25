#!/usr/bin/env bash
# backup.sh'ın durum dosyalarını sahte docker ile geçici klasörde sınar; gerçek yedek almaz.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/bin"
cp "$here/backup.sh" "$work/"
touch "$work/rclone.conf"
# FAIL=db|copy ilgili adımı bozar; busybox arşivi yerine boş dosya yazar.
cat > "$work/bin/docker" <<'SH'
#!/usr/bin/env bash
case "$*" in
  *pg_dump*) [[ "${FAIL:-}" != db ]] || exit 1; echo dump ;;
  *busybox*) f="$(grep -o 'uploads-[^ ]*\.part' <<< "$*" | head -1)"; : > "backups/$f" ;;
  *" copy "*) [[ "${FAIL:-}" != copy ]] || exit 1 ;;
esac
SH
printf '#!/usr/bin/env bash\n[[ "${FAIL:-}" != verify ]]\n' > "$work/verify-backup.sh"
chmod +x "$work/bin/docker" "$work/verify-backup.sh"
export PATH="$work/bin:$PATH"

fail() { echo "backup_test.sh: $1" >&2; exit 1; }
# expect <FAIL değeri> <beklenen çıkış> <verified> <offsite>
expect() {
  local code=0
  FAIL="$1" "$work/backup.sh" daily > /dev/null 2>&1 || code=$?
  [[ "$code" == "$2" ]] || fail "FAIL='$1' çıkış $code, beklenen $2"
  grep -Eq "^\{\"finished_at\":\"[0-9-]{10}T[0-9:]{8}Z\",\"verified\":$3,\"offsite\":$4\}$" "$work/status/backup-last-run.json" ||
    fail "FAIL='$1': $(cat "$work/status/backup-last-run.json")"
}

FAIL=db "$work/backup.sh" pre-abc > /dev/null 2>&1 && fail "bozuk yedek 0 döndü"
"$work/backup.sh" manual > /dev/null 2>&1
[[ ! -e "$work/status" ]] || fail "daily dışındaki yedek kayıt yazdı"

expect db 1 false false
expect verify 1 false true
expect copy 1 true false
[[ ! -e "$work/status/backup-last-success.json" ]] || fail "başarısız yedek başarı yazdı"
expect "" 0 true true
cp "$work/status/backup-last-success.json" "$work/ok"
expect db 1 false false
cmp -s "$work/ok" "$work/status/backup-last-success.json" || fail "başarısız gece son başarıyı değiştirdi"

# umask 077'ye karşın başka kullanıcı (65532) okuyabilmeli; yarım dosya kalmamalı.
[[ "$(ls -ld "$work/status" | cut -c1-10)" == drwxr-xr-x ]] || fail "klasör izni"
[[ "$(ls -l "$work/status/backup-last-run.json" | cut -c1-10)" == -rw-r--r-- ]] || fail "dosya izni"
[[ -z "$(find "$work/status" "$work/backups" -name '*.part')" ]] || fail "yarım dosya kaldı"

# Kayıt yazılamazsa uyarır, başarılı yedeğin çıkış kodu değişmez.
rm -rf "$work/status"
touch "$work/status"
out="$("$work/backup.sh" daily 2>&1)" || fail "yazılamayan kayıt yedeği başarısız saydırdı"
[[ "$out" == *"durum dosyası yazılamadı"* ]] || fail "yazılamayan kayıt sessiz kaldı"
echo "backup_test.sh: tamam"
