#!/usr/bin/env bash
# Siteyi ve gece yedeğini DIŞARIDAN denetler; sorunda GitHub'da issue açar, düzelince kapatır.
# .github/workflows/monitor.yml çalıştırır (DEPLOY §12). GitHub, issue'yu depo sahibine e-postayla bildirir.
#   check-site.sh           denetle ve bildir
#   check-site.sh --dry-run denetle, sonucu yalnız yaz
#   check-site.sh --test    deneme uyarısı aç ve hemen kapat
# Ortam: SITE_URL, GITHUB_REPOSITORY, GH_TOKEN; isteğe bağlı RETRY_WAIT (sn).
set -euo pipefail

mode="${1:-}"
[[ -z "$mode" || "$mode" == --dry-run || "$mode" == --test ]] || { echo "check-site.sh: bilinmeyen seçenek '$mode'" >&2; exit 1; }
site="${SITE_URL:?SITE_URL zorunlu}"
site="${site%/}"
repo="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY zorunlu}"

site_title="Uyarı: Sorla'ya ulaşılamıyor"
backup_title="Uyarı: Sorla'nın gece yedeği alınamadı"

# Depo herkese açık: aynı başlıkla başkasının açtığı issue sayılmasın diye yalnız botunkilere bakılır.
open_issue() {
  gh api "repos/$repo/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100" |
    jq -r --arg t "$1" '[.[] | select(.title == $t) | .number][0] // empty'
}

# alert <başlık> <metin>: zaten açık uyarı varsa yeniden bildirmez.
alert() {
  echo "SORUN: $1"
  [[ "$mode" != --dry-run ]] || return 0
  local n
  n="$(open_issue "$1")"
  [[ -z "$n" ]] || { echo "zaten bildirildi: #$n"; return 0; }
  gh api "repos/$repo/issues" -f title="$1" -f body="@${repo%%/*} $2" -f "assignees[]=${repo%%/*}" --jq '"bildirildi: \(.html_url)"'
}

# resolve <başlık> <metin>: açık uyarı varsa "düzeldi" yazıp kapatır.
resolve() {
  [[ "$mode" != --dry-run ]] || return 0
  local n
  n="$(open_issue "$1")"
  [[ -n "$n" ]] || return 0
  gh api "repos/$repo/issues/$n/comments" -f body="$2" --silent
  gh api -X PATCH "repos/$repo/issues/$n" -f state=closed --silent
  echo "kapatıldı: #$n"
}

if [[ "$mode" == --test ]]; then
  title="Deneme: Sorla uyarıları çalışıyor"
  alert "$title" "Bu bir denemedir, sitede sorun yok. Bu iletiyi aldıysanız kesinti ve yedek uyarıları da size ulaşır."
  sleep "${RETRY_WAIT:-30}" # GitHub yeni issue'yu listeye birkaç saniye gecikmeyle ekler
  resolve "$title" "Deneme bitti."
  exit 0
fi

# Yayın sırasındaki kısa yeniden başlatma kesinti sayılmasın: 4 deneme, aralarında 30 sn.
ready=""
for try in 1 2 3 4; do
  [[ "$try" == 1 ]] || sleep "${RETRY_WAIT:-30}"
  ready="$(curl -sS --max-time 20 -w ' HTTP %{http_code}' "$site/health/ready" 2>&1)" || true
  [[ "$ready" != *'"status":"ready"'* ]] || break
done
if [[ "$ready" != *'"status":"ready"'* ]]; then
  case "$ready" in
    *db_unavailable*) why="Site yanıt veriyor ama veritabanına ulaşamıyor." ;;
    *"HTTP 000"*) why="Sunucu hiç yanıt vermiyor (sunucu kapalı, ağ, DNS ya da sertifika sorunu olabilir)." ;;
    *) why="Sunucu beklenmeyen bir yanıt veriyor (${ready##* HTTP } kodu)." ;;
  esac
  alert "$site_title" "$why Yaklaşık iki dakika boyunca dört kez denendi: $site/health/ready

Sunucuda bakılacak ilk yer: \`cd /opt/sorla && docker compose -f docker-compose.prod.yml ps\`. Site düzelince bu kayıt kendiliğinden kapanır."
  exit 0 # yedeğin durumu site ayaktayken okunur
fi
echo "site: tamam"
resolve "$site_title" "Site yeniden yanıt veriyor."

backup="$(curl -sS --max-time 20 "$site/health/backup" 2>&1)" || true
hint="Kayıt: \`/opt/sorla/backups/backup.log\`. Sorunu giderdikten sonra \`/opt/sorla/backup.sh daily\` ile yeniden alın; başarılı olunca bu kayıt kendiliğinden kapanır."
case "$backup" in
  *'"status":"ok"'*)
    echo "yedek: tamam"
    resolve "$backup_title" "Gece yedeği yeniden başarılı." ;;
  *'"status":"failed"'*) alert "$backup_title" "Son gece yedeği alınamadı, doğrulanamadı ya da sunucu dışına kopyalanamadı. $hint" ;;
  *'"status":"stale"'*) alert "$backup_title" "Son 26 saatte başarılı bir gece yedeği yok; zamanlanmış görev hiç çalışmamış olabilir (\`crontab -l\`). $hint" ;;
  # Bu ucu tanımayan eski sürüm (ilk yayın, geri alma) ya da anlık ağ hatası: yanlış alarm verilmez.
  *) echo "::warning::yedek durumu okunamadı ($site/health/backup)" ;;
esac
