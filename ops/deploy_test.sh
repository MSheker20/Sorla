#!/usr/bin/env bash
# deploy.sh'ın oyun denetimini sahte docker ile geçici klasörde sınar; gerçek yayın yapmaz.
# Sorgunun kendisi (30 ve 10 dakika sınırları) TestDeployGuardQuery'dedir. GNU sed gerekir (Linux).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export CALLS="$work/calls"
mkdir "$work/bin"
# ACTIVITY sorgunun yanıtıdır; "down" veritabanı yok demektir.
cat > "$work/bin/docker" <<'SH'
#!/usr/bin/env bash
case "$*" in
  *psql*) grep -q game_sessions || exit 3; [[ "$ACTIVITY" != down ]] || exit 1; echo "$ACTIVITY" ;;
  *"ps -q db"*) echo id ;;
  *) echo "docker $*" >> "$CALLS" ;;
esac
SH
chmod +x "$work/bin/docker"
export PATH="$work/bin:$PATH"

fail() { echo "deploy_test.sh: $1" >&2; exit 1; }
app="$work/sorla"
# Kurulu eski sürüm + Actions'ın incoming/ altına koyduğu yeni dosyalar.
setup() {
  rm -rf "$app" "$CALLS"
  mkdir -p "$app/incoming"
  touch "$CALLS"
  printf 'IMAGE_TAG=0000000\nX=1\n' > "$app/.env"
  echo eski > "$app/docker-compose.prod.yml"
  echo yeni > "$app/incoming/docker-compose.prod.yml"
  cp "$here/deploy.sh" "$here/active-games.sql" "$app/incoming/"
  # Yedek, etiket değişmeden alınır.
  printf '#!/usr/bin/env bash\necho "backup $1 $(grep IMAGE_TAG .env)" >> "$CALLS"\n' > "$app/incoming/backup.sh"
  chmod +x "$app/incoming/backup.sh"
}
state() { (cd "$app" && find . -type f -exec cksum {} + | sort; ls -A); }
# expect <ad> <sorgu yanıtı> <stops|goes> <iletide geçen> [--force]
expect() {
  local code=0 before out
  setup
  before="$(state)"
  out="$(ACTIVITY="$2" "$app/incoming/deploy.sh" abcdef1 ${5:-} 2>&1)" || code=$?
  [[ "$out" == *"$4"* ]] || fail "$1: iletide '$4' yok: $out"
  if [[ "$3" == stops ]]; then
    [[ "$code" == 1 ]] || fail "$1: çıkış $code"
    [[ "$(state)" == "$before" ]] || fail "$1: duran yayın dosya değiştirdi"
    [[ ! -s "$CALLS" ]] || fail "$1: duran yayın iş yaptı: $(cat "$CALLS")"
  else
    [[ "$code" == 0 ]] || fail "$1: çıkış $code: $out"
    [[ "$(head -1 "$CALLS")" == "backup pre-abcdef1 IMAGE_TAG=0000000" ]] || fail "$1: yedek ilk iş değil: $(cat "$CALLS")"
    grep -q ' up -d ' "$CALLS" || fail "$1: yığın açılmadı"
    grep -qx IMAGE_TAG=abcdef1 "$app/.env" || fail "$1: etiket yazılmadı"
    [[ "$(cat "$app/docker-compose.prod.yml")" == yeni && -z "$(ls -A "$app/incoming")" ]] || fail "$1: yeni dosyalar yerine alınmadı"
  fi
}

expect "oyun yok, eski açık, eski biten" "0|0|0" goes "abcdef1 çalışıyor"
expect "açık ve etkin" "2|0|3" stops "2 açık (son 30 dk içinde işlem), 0 yeni biten (son 10 dk). Son işlem 3 dk önce."
expect "yeni biten" "0|1|9" stops "force"
expect "10 açık" "10|0|0" stops "10 açık"
expect "veritabanı yok" down goes "DENETLENMEDİ"
expect "bozuk yanıt" "ERROR" goes "DENETLENMEDİ"
expect "zorla" "1|1|0" goes "--force verildi" --force
expect "zorla, oyun yok" "0|0|0" goes "abcdef1 çalışıyor" --force

setup
if ACTIVITY="0|0|0" "$app/incoming/deploy.sh" abcdef1 --froce > /dev/null 2>&1; then fail "bilinmeyen seçenek kabul edildi"; fi
[[ ! -s "$CALLS" ]] || fail "bilinmeyen seçenek iş yaptı"
# Yerine alınan betik sunucudan elle de çalışır (geri alma).
ACTIVITY="0|0|0" "$app/incoming/deploy.sh" abcdef1 > /dev/null 2>&1
ACTIVITY="0|0|0" "$app/deploy.sh" 1234567 > /dev/null 2>&1 || fail "yerinden çalıştırma"
grep -qx IMAGE_TAG=1234567 "$app/.env" || fail "yerinden çalıştırma etiketi yazmadı"
echo "deploy_test.sh: tamam"
