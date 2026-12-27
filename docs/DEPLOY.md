# Sorla — Dağıtım Rehberi (ilkbyte VPS, docker compose)

> Hedef: `https://sorla.msheker.dev`. Bileşenler: `db` (PostgreSQL 19) + `api` (Go) + `web` (nginx, React derlemesi; `/uploads` medyasını da sunar). Referans: [ROADMAP.md](../ROADMAP.md) Faz 5, [CLAUDE.md](../CLAUDE.md), [PROJECT_CONTEXT.md](./PROJECT_CONTEXT.md) (PC; bölümlere başlıkla atıf yapılır: "Yükleme doğrulaması", "Güvenlik başlıkları", "Gerçek Zamanlı Katman (SSE)", "Sistem", "Açık Sorular").
> **Durum (2026-12-06):** dağıtım dosyaları yazıldı ve üretim yığını yerelde gerçek imajlarla denendi (SQL migration, seed, giriş, yükleme, yedek → silme → geri yükleme). Sunucu kurulumu henüz yapılmadı. Dosyalar: `docker-compose.prod.yml`, `ops/` (`deploy.sh`, `backup.sh`, `restore.sh`, `env.prod.example`, `edge/`), `.github/workflows/deploy.yml`.
> **Varsayım yapılmamıştır:** ilkbyte sunucusunun işletim sistemi, root erişimi, ağ/güvenlik duvarı, IPv6, ek depolama ve Docker kurulu olup olmadığı bilinmiyor. Bunlara bağlı yerler **[KARAR]** ile işaretlidir; Bölüm 14'te toplanmıştır.
> Bu dokümanda gerçek sır yoktur; `<...>` ve `CHANGE_ME` yer tutucudur. `.env` ve sır değerleri Git'e girmez.

İçindekiler: 1 Mimari · 2 Sunucu ön koşulları · 3 DNS · 4 TLS / reverse proxy · 5 Ortam değişkenleri · 6 Compose taslağı · 7 Dockerfile notları · 8 nginx noktaları · 9 Güvenlik duvarı · 10 Yedekleme · 11 Yükseltme ve geri alma · 12 Sağlık kontrolü ve izleme · 13 Yarışma günü kontrol listesi · 14 Açık karar noktaları · 15 Sunucu kurulumu (AlterF1 ile ortak)

---

## 1. Mimari

```
İnternet ──443──> [TLS sonlandırma: host Caddy/nginx  (veya konteyner)]
                        │ http (127.0.0.1:8080)
                        ▼
                  web (nginx-unprivileged)  ── /api, /health* ──> api:8080 (Go)  ──> db:5432 (PostgreSQL 19)
                        │                                              │
                   statik React derlemesi                       /uploads (volume, api: yazar)
                   /uploads ──────────────────────────────────> (volume, web: salt okunur sunar)
```

- Dışarıya yalnızca TLS sonlandıran katman (80/443) açılır. `db` ve `api` host portuna **yayınlanmaz**; yalnızca compose iç ağında erişilir.
- API **tek replika** olmalıdır (SSE hub'ı bellek içi). `deploy.replicas`/`--scale` ile çoğaltılmaz.
- `web` konteyneri ayrıcalıksız (`nginx-unprivileged`) çalışır ve 8080 dinler.
- Yüklenen medya (`/uploads`) API üzerinden değil, `sorla_uploads` volume'ünü **salt okunur** bağlayan `web` (nginx) tarafından sunulur; API yalnızca yazar (`POST /api/v1/media`). Başlıklar için Bölüm 8.

## 2. Sunucu ön koşulları

Sunucuda aşağıdakiler doğrulanır (hiçbiri varsayılmaz; sonuçlar DEVLOG'a yazılır):

- [ ] İşletim sistemi ve sürümü: `cat /etc/os-release`; çekirdek/mimari: `uname -m` (imajlar `linux/amd64` mı `arm64` mü? **[KARAR]**: imaj mimarisi buna göre derlenir)
- [ ] Root veya sudo erişimi var mı; SSH anahtarı ile giriş, parola girişi kapatma
- [ ] RAM/CPU/disk: PostgreSQL + Go + nginx için asgari yaklaşık 1 GB RAM, 10 GB disk önerilir; yarışma günü 20 grup + display için yeterlilik prova ile ölçülür. Swap durumu
- [ ] Docker Engine ve Compose eklentisi kurulu mu: `docker --version`, `docker compose version`. Kurulu değilse resmî Docker deposundan kurulum; sürümler kurarken kayıt sunucusundan doğrulanır
- [ ] Portlar: 80 ve 443 boş mu (`ss -ltnp`), sağlayıcı tarafında (ilkbyte panelinde) ağ güvenlik duvarı/NAT kuralı var mı? **[KARAR]**
- [ ] Sunucuda başka servis (mevcut web sunucusu, panel) var mı? Varsa 80/443 çakışması ve proxy tercihi etkilenir
- [ ] IPv4/IPv6: `AAAA` kaydı ancak sunucu IPv6'yı gerçekten sunuyorsa eklenir
- [ ] Sağlayıcı yedek/snapshot hizmeti var mı (ek güvence; uygulama düzeyi yedeğin yerine geçmez)
- [ ] Saat: `timedatectl` / NTP etkin (JWT geçerlilik süresi ve sunucu saatli oyun süresi buna bağlı)
- [ ] Docker log sürücüsü sınırları ayarlı (bkz. Bölüm 6, `logging`)

## 3. DNS

`msheker.dev` alan adı kullanıcının DNS sağlayıcısındadır (CovertGift'te Cloudflare; Sorla için aynı olduğu **doğrulanmalıdır**).

| Kayıt | Ad | Değer | Not |
|---|---|---|---|
| `A` | `sorla` | `<ILKBYTE_IPV4>` | Zorunlu |
| `AAAA` | `sorla` | `<ILKBYTE_IPV6>` | Yalnızca IPv6 gerçekten çalışıyorsa |
| `CAA` (isteğe bağlı) | `msheker.dev` | `0 issue "letsencrypt.org"` | Sertifika vermeye yetkili CA'yı sınırlar |

- **[KARAR] Proxy modu (Cloudflare kullanılıyorsa):** *DNS only (gri bulut)* ile Let's Encrypt sertifikası doğrudan sunucuda alınır (HTTP-01). *Proxied (turuncu bulut)* seçilirse: SSL modu "Full (strict)" olmalı, sertifika için DNS-01 veya Cloudflare Origin sertifikası gerekir; SSE için Cloudflare'in yanıt tamponlama/zaman aşımı davranışı **ayrıca doğrulanmalıdır** (bkz. Bölüm 8). Öneri: ilk kurulumda gri bulut, SSE'nin stabilitesi kanıtlanmadan turuncuya geçilmez.
- TTL: kurulum sırasında düşük (300 sn), kararlı olunca artırılır. IP değişikliği riski için TTL düşük bırakmak isteyebilirsiniz.
- Doğrulama: `dig +short sorla.msheker.dev A`, `dig +short sorla.msheker.dev AAAA`.

## 4. TLS / reverse proxy seçenekleri

**Karar (2026-12-06): ortak edge Caddy (`ops/edge`).** Sunucu AlterF1 ile paylaşılır (ilkbyte Cloud I, 2 vCPU, 2 GB RAM, Ubuntu 24.04). 80/443'ü yalnız edge Caddy tutar (host ağında konteyner, `/opt/edge`); AlterF1 kendi Caddy'sini `:80` adresinde `127.0.0.1:8088`'e, Sorla `web`'i `127.0.0.1:8081`'e yayınlar. Edge, `sorla.msheker.dev` için HSTS ekler ve SSE'yi tamponlamaz. AlterF1 tarafında gereken değişiklik: `.env`'de `ALTERF1_SITE_ADDRESS=:80`, `WEB_HTTP_PORT=127.0.0.1:8088`, 443 yayınının kaldırılması (geçiş AlterF1'in kendi deposunda yapılır). Aşağıdaki tablo seçim gerekçesi olarak kalır. Hepsinde ortak: yalnızca 80/443 dışarı açılır, `web` konteyneri `127.0.0.1:8080`'e (veya ortak Docker ağına) bağlanır.

| Seçenek | Nasıl | Artı | Eksi / dikkat |
|---|---|---|---|
| **A. Host üzerinde Caddy** | Caddy paketten kurulur; `sorla.msheker.dev { reverse_proxy 127.0.0.1:8080 }`; sertifika otomatik (Let's Encrypt) | En az yapılandırma, otomatik yenileme, SSE için varsayılan akıtma dostu (`flush_interval -1` gerekirse) | Host'a ek yazılım; 80/443 başka servise ait olmamalı |
| **B. Host nginx + certbot** | `certbot --nginx`; host nginx → konteyner | Bilinen araç zinciri; host'ta zaten nginx varsa kolay | Yenileme zamanlayıcısı ve nginx SSE ayarları elle (Bölüm 8 iki kez uygulanır: host + konteyner) |
| **C. Konteyner içi proxy** | `compose`'a Caddy (veya Traefik) konteyneri; 80/443 yayınlar; sertifika volume'ü | Her şey tek compose'ta, taşınabilir, host temiz | Sertifika volume'ü yedeklenmeli; 80/443 yayını Docker/iptables ile etkileşir (Bölüm 9, Docker'ın UFW'yi atlaması) |
| **D. Önde CDN/proxy (Cloudflare turuncu bulut)** | CDN TLS'i sonlandırır; kaynak sunucu Origin sertifikası veya self-signed ile | DDoS koruması, kaynak IP gizleme | SSE tamponlama/zaman aşımı riski; WebSocket/SSE sınırları plan düzeyine bağlı; ek karmaşıklık |

Seçim notları:
- SSE (uzun ömürlü bağlantılar) için tercih edilen düşük risk: **A veya C**, gri bulut.
- Konteyner içi proxy (C) seçilirse `web` konteynerinin portunu host'a yayınlamak gerekmez (yalnızca iç ağ), saldırı yüzeyi daralır.
- Seçilen yöntem ve gerekçesi bu dokümanın "Karar kaydı" bölümüne (Bölüm 14 sonu) yazılır.

Örnek Caddyfile (Seçenek A, taslak):

```caddyfile
sorla.msheker.dev {
    encode zstd gzip          # event-stream için aşağıdaki not geçerli
    reverse_proxy 127.0.0.1:8080 {
        flush_interval -1     # SSE: yanıtı tamponlama
    }
}
```
> `encode` event-stream'i sıkıştırmamalıdır; Caddy'nin `encode` varsayılanı `text/event-stream`'i kapsamaz, ama **kanıtla doğrulayın** (`curl -s -D - -o /dev/null --max-time 5 -H 'Accept-Encoding: gzip' …/display/events`: `Content-Encoding` olmamalı). Emin değilseniz `encode`'u hiç kullanmayın; gzip zaten `web` konteynerinde yalnızca statik dosyalara uygulanır.

## 5. Ortam değişkenleri

`.env` dosyası sunucuda `chmod 600`, sahibi dağıtım kullanıcısı; Git'te değil. Örnek `.env.example` yalnızca yer tutucu içerir.

| Değişken | Servis | Zorunlu | Örnek / varsayılan | Açıklama |
|---|---|---|---|---|
| `POSTGRES_USER` | db | Evet | `sorla` | Veritabanı kullanıcısı |
| `POSTGRES_PASSWORD` | db | Evet | `CHANGE_ME` | Güçlü, rastgele (örn. `openssl rand -base64 32`). URL içinde kullanılacaksa URL-encode edilir |
| `POSTGRES_DB` | db | Evet | `sorla` | Veritabanı adı |
| `DATABASE_URL` | api | Evet | `postgres://sorla:<URL_ENCODED_PAROLA>@db:5432/sorla?sslmode=disable` | Compose iç ağında TLS gerekmez; db dışarı açılmaz |
| `APP_ENV` | api | Evet | `production` | Production'da JSON log; geliştirme uçları (`/api/v1/dev/*`) rota olarak kaydedilmez ve seed demo verisi reddedilir |
| `GIN_MODE` | api | Evet | `release` | |
| `PORT` | api | Hayır | `8080` | |
| `JWT_SECRET` | api | Evet | `CHANGE_ME` (≥ 32 bayt rastgele) | Yönetici JWT imzası (HS256; JWT süresi sabit 12 saat, ortam değişkeni değil). Daha kısaysa API başlamaz. Değişirse tüm oturumlar düşer. Yedeklenir (parola yöneticisinde), repo'da yok |
| `ANSWER_GRACE_MS` | api | Hayır | `250` | Cevap penceresi toleransı: `deadline + ANSWER_GRACE_MS` (aralık 0–1000; PC "Sunucu saatine dayalı zamanlayıcı") |
| `LOG_FORMAT` | api | Hayır | `json` | Production'da `json` (CODING_RULES "Loglama") |
| `LOG_LEVEL` | api | Hayır | `info` | `debug`/`info`/`warn`/`error` |
| `SEED_ADMIN_EMAIL` | seed | Yalnızca ilk kurulum | `<e-posta>` | İlk hesap için `cmd/seed`. Açık kayıt yoktur; sonraki hesaplar `seed account create` ile açılır (S42). Hesap varsa seed dokunmaz. Kalıcı `.env`'de tutulmaz **[KARAR]**: bkz. Bölüm 14 |
| `SEED_ADMIN_PASSWORD` | seed | Yalnızca ilk kurulum | `CHANGE_ME` | Yukarıdakiyle birlikte; 10–128 karakter. Commit edilmez, işlemden sonra `.env`'den silinir |
| `ALLOW_DB_RESET` | api | Hayır | `false` | Yalnızca geliştirmede (`APP_ENV=development`) anlamlıdır; üretimde `false`/yok. Üretimde rota hiç kaydedilmez, nginx ayrıca 404 verir |
| `UPLOAD_DIR` | api | Hayır | `/uploads` (üretim), `./uploads` (geliştirme) | Yükleme kök dizini (volume). Oluşturulamazsa API açılır ama medya uçları kapalıdır (404) ve hata loglanır. Geliştirmede (`APP_ENV≠production`) API `/uploads/...`'u nginx ile aynı başlıklarla kendisi de sunar (Vite proxy'si için) |
| `STATUS_DIR` | api | Hayır | `/status` (compose), boş (geliştirme) | Gece yedeğinin durum dosyaları; salt okunur bağlanır (Bölüm 10). Boşsa Yönetim paneli "kayıt yok" der |
| `PUBLIC_ORIGIN` | api | Üretimde evet | `https://sorla.msheker.dev` | Açık giriş (`/play#p=<PIN>`), telefon eşleştirme (`/host/pair#t=…`) ve display (`/display#t=…`) bağlantılarının kökü; boşsa geliştirmede tarayıcının `Origin` başlığından türetilir; **üretimde zorunlu** (yoksa API başlamaz) |
| `TRUSTED_PROXIES` | api | Hayır (ama üretimde **boş bırakılmaz**) | `172.16.0.0/12` | Gin'in güvendiği proxy ağı; gerçek istemci IP'si (oran sınırı, PIN/katılım kilidi, log) için gerekir. **UYARI:** `APP_ENV=production` iken boşsa API reddetmez, başlangıçta belirgin `warn` loglar: tüm istemciler vekilin IP'siyle görünür ve IP başına sınırlar herkesi birlikte vurur (PC §9.5) |
| `MEDIA_DECODE_CONCURRENCY` | api | Hayır | `1` | Aynı anda çözülen görsel ve belleğe alınan yükleme/içe aktarma sayısı (1–8; PC §9.6). 256 MiB bellekte 1'de kalmalı |
| `MEDIA_QUOTA_MB` | api | Hayır | `500` | Hesap başına toplam medya (MiB, 10–1000000); Faz 5.6 ile yalnız Yönetim'den varsayılan ayarlanmamışsa geçerlidir (PC S71). Dolunca yeni yükleme 409 `storage_quota` alır, var olan dosyalar kalır (PC §9.6) |
| `WEB_BIND` | compose | Hayır | `127.0.0.1:8080` | Host proxy kullanılırsa web'in bağlandığı adres |
| `API_UPSTREAM` | web | Hayır | `api:8080` | nginx `upstream` sunucusu (`ana_makine:port`, şemasız; keepalive) |
| `API_TAG`, `WEB_TAG` | compose | Evet | `<kısa-commit>` | Dağıtılan imaj etiketleri (`latest` kullanılmaz) |
| `TZ` | hepsi | Hayır | `Europe/Istanbul` | Log zaman damgaları; oyun süreleri UTC/sunucu saati ile bağımsızdır |

Yükleme sınırları ortam değişkeni değildir, kodda sabittir (PC "Yükleme doğrulaması"): görsel ≤ 5 MiB, ses ≤ 10 MiB, yazı tipi ≤ 2 MiB. İstek gövdesi `POST /api/v1/media` rotasında 12 MiB, `POST /api/v1/quizzes/restore` rotasında 100 MiB, soru dosyasında (`/quizzes/:id/questions/import`) 1 MiB'dir (nginx'te her birinin ayrı bloğu var), diğer tüm gövdeler 64 KiB. Testler için `TEST_DATABASE_URL` yalnızca geliştirme/CI ortamındadır; üretim `.env`'inde bulunmaz.

Kaldırılan değişkenler (şartnamede karşılığı yok): `ALLOW_REGISTRATION`, `ADMIN_BOOTSTRAP_EMAIL`, `HOST_PIN_PEPPER`, `JWT_TTL`, `MAX_UPLOAD_MB`, `PUBLIC_BASE_URL` (→ `PUBLIC_ORIGIN`), `HOST_PIN_IP_MAX_FAILURES`, `HOST_PIN_MAX_FAILURES`, `HOST_PIN_LOCK_MINUTES` (host PIN'i kalktı, Faz 4.5).

> Değişken adları PC ve CODING_RULES ile uyumludur; backend `internal/config` yazıldığında bu tabloyla eşitlenir (Faz 0/1 görevi: tek doğru kaynak `backend/.env.example`).

## 6. Compose taslağı

Üretim dosyası: kökteki [`docker-compose.prod.yml`](../docker-compose.prod.yml). Sunucuda `/opt/sorla` altında, yanında `.env` (`ops/env.prod.example`'dan, `chmod 600`) ile çalışır. Dev `docker-compose.yml`'den ayrıdır: db portu açık değildir.
- İmajlar GHCR'den gelir: `ghcr.io/msheker20/sorla-{api,web}:<commit-sha>`; etiket `.env`'deki `IMAGE_TAG`'dir ve `ops/deploy.sh` yazar.
- `DATABASE_URL` compose içinde kurulur; bu yüzden `POSTGRES_PASSWORD` yalnız `[A-Za-z0-9]` olur (`openssl rand -hex 24`).
- Bellek sınırları (2 GB'lık paylaşılan sunucu): db 320m, api 256m (`GOMEMLIMIT=200MiB`), web 64m. api `read_only` + `/tmp` tmpfs; api ve web `cap_drop: ALL`, `no-new-privileges`.
- api'de konteyner healthcheck'i yoktur (distroless). `web` healthcheck'i `/health/ready`'yi çağırır; API şema kurulana dek 503 döner, bu yüzden `up --wait` başarısız migration'ı sağlıklı saymaz (DEPLOY §14 madde 14 kapandı).
- Volume adları sabittir (`sorla_pgdata`, `sorla_uploads`); yedek betikleri bunlara adıyla erişir.

Notlar:
- **Seed (ilk yönetici):** Açık kayıt yoktur; ilk yönetici `cmd/seed` ile `SEED_ADMIN_EMAIL` + `SEED_ADMIN_PASSWORD` ortam değişkenlerinden oluşturulur (yönetici varsa dokunulmaz; üretimde demo veri üretimi reddedilir, yalnızca admin oluşturma izinlidir). **Karar (2026-12-06):** seed, api imajındaki ikinci ikilidir (`/app/seed`). Sır `.env`'e yazılmaz, yalnız komutun ortamında geçer:
```sh
cd /opt/sorla
read -rs SEED_ADMIN_PASSWORD && export SEED_ADMIN_PASSWORD SEED_ADMIN_EMAIL=<e-posta>
docker compose -f docker-compose.prod.yml run --rm --entrypoint /app/seed -e SEED_ADMIN_EMAIL -e SEED_ADMIN_PASSWORD api
unset SEED_ADMIN_PASSWORD
```
Yönetici varsa seed dokunmaz; şifre sonra stüdyodan değişir (`-reset-admin-password` kurtarma içindir).
- **Hesap yönetimi (S42, `docs/ACCOUNTS.md`):** okul, kulüp ya da kişi hesaplarını yalnız platform sahibi açar; uygulamada hesap ekleme yoktur. Şifre yalnız `SEED_ACCOUNT_PASSWORD` ile, komut ortamında verilir:
```sh
cd /opt/sorla
SEED="docker compose -f docker-compose.prod.yml run --rm --entrypoint /app/seed"
read -rs SEED_ACCOUNT_PASSWORD && export SEED_ACCOUNT_PASSWORD
$SEED -e SEED_ACCOUNT_PASSWORD api account create --email x@okul.k12.tr --name "X Lisesi" [--locale tr]
$SEED -e SEED_ACCOUNT_PASSWORD api account reset-password --email x@okul.k12.tr
unset SEED_ACCOUNT_PASSWORD
$SEED api account list
$SEED api account disable --email x@okul.k12.tr   # giriş kapanır, oturumlar düşer, açık oyunlar sürer
$SEED api account enable --email x@okul.k12.tr
$SEED api account set-owner --email <kendi e-postanız>   # site sahibi işareti (S50); başka hesapla çalıştırılırsa ona taşınır
```
  Her değişiklik `platform_events` tablosuna yazılır (PC §3.2a).
- **Volume sahipliği ve izinler:** API distroless `nonroot` (uid 65532) çalışır ama compose'ta **birincil grubu 101'dir** (`user: "65532:101"`; 101 = nginx-unprivileged'in uid/gid'i). `pkg/mediaproc` dosyaları **0640**, `<2 hex>/` dizinlerini **0750** yazar (diğer kullanıcılara kapalı); `web` dosyaları grup izniyle salt okur. API `65532:65532` ile çalışırsa nginx dosyaları okuyamaz ve `/uploads` istekleri **403** verir (2026-12-01'de geçici volume ile doğrulandı: gid 101 → 200, gid 65532 → 403). Volume kökü imajdan `65532:65532`, 0755 devralınır (`COPY --chown=65532:65532`; ilk kurulumda gerekirse `docker run --rm -v sorla_uploads:/uploads busybox sh -c 'chown 65532:65532 /uploads && chmod 755 /uploads'`). `read_only: true` ile `/uploads` yazılabilir volume olduğundan çalışır. Yarım yazımlar aynı dizinde `.tmp-*` adıyla durur (nginx sunmaz) ve API açılışındaki yetim temizliği 1 saatten eskileri siler.
- **Başlatma sırası:** `depends_on.condition: service_healthy` yalnızca başlatma sırasını sağlar; API veritabanı koparsa yeniden bağlanmayı kendisi yapmalıdır (bağlantı havuzu ve yeniden deneme).
- **Opsiyonel üçüncü taraf proxy (Seçenek C):** `web`'in `ports` satırı silinir; `caddy` servisi `internal` + `public` ağlarına bağlanıp 80/443 yayınlar, `caddy_data` volume'ü eklenir ve yedeklenir.
- **Migration:** üretimde (`APP_ENV=production`) API ve seed şemayı `backend/internal/models/migrations/*.sql` dosyalarıyla kurar (`models.MigrateSQL`: gömülü dosyalar, `schema_migrations` tablosu, danışma kilidi, tek transaction). AutoMigrate yalnız geliştirme ve testlerdedir. `0001_baseline.sql` AutoMigrate + `schemaExtras` şemasının `pg_dump --schema-only` çıktısıdır. **Model değişince** aynı değişikliği yapan yeni `NNNN_<ad>.sql` eklenir; `TestMigrateSQLMatchesAutoMigrate` iki yolun aynı sütun, indeks, kısıt, fonksiyon ve tetikleyiciyi ürettiğini denetler ve unutulan migration'da kırılır. Yükseltmeden önce `ops/deploy.sh` yedek alır.

## 7. Dockerfile notları

Backend (CovertGift düzeninin Sorla uyarlaması; kopya değil, taslak):
- İki aşamalı: `golang:<1.27.x>-bookworm` derleme (`CGO_ENABLED=0`, `-trimpath`, `-ldflags="-s -w"`) → `gcr.io/distroless/static-debian12:nonroot`. Go sürümü kurarken doğrulanır.
- `GOWORK=off`, yalnızca `cmd/ internal/ pkg/` kopyalanır; `.env` ve `uploads/` `.dockerignore`'da.
- `/uploads` dizini `--chown=65532:65532` ile oluşturulur (yukarıdaki not).
- `-healthcheck` bayrağı yoktur; konteyner sağlığı `web` üzerinden izlenir (Bölüm 6).
- Sürüm bilgisi (`/api/v1/version`: `version`, `commit`, `built_at`) derlemede `-ldflags` ile gömülür; imaj etiketi (`<kısa-commit>`) ile aynı commit kullanılır.
- Seed ikilisinin imaja nasıl girdiği Bölüm 6 notundaki açık karara bağlıdır.

Frontend:
- Derleme: `node:26-alpine` (LTS), `npm ci && npm run build`. Çalışma: `nginxinc/nginx-unprivileged:1.31-alpine`; `nginx.conf.template` açılışta `API_UPSTREAM` ile doldurulur (imajın `/etc/nginx/templates` mekanizması). Dinleme 8080.
- Etiket: `sorla-web:<kısa-commit>`; `latest` kullanılmaz, eski etiketler geri dönüş için saklanır.

**Temel imajların kaynağı (2026-12-27):** Amazon'un herkese açık deposu hesapsız indirmeyi IP başına sınırlar; paylaşılan GitHub runner'larında sınır dolu gelip testleri ve yayını düşürüyordu ("Data limit exceeded").
1. `base-images.yml` her pazartesi, ayrıca Dockerfile ya da iş akışı `main`'de değişince, `public.ecr.aws` imajlarını `ghcr.io/msheker20/sorla-base/…` altına kopyalar (yalnız amd64). Liste ayrı tutulmaz: `ops/base-images.sh list` onu Dockerfile'lardan ve iş akışlarından çıkarır.
2. CI (Postgres) ve Deploy (buildkit, Go, Node, nginx) kopyayı kullanır. Dockerfile'daki `FROM` adresi değişmez; Deploy onu `build-contexts` ile kopyaya yönlendirir, yerel derleme asıl adresten iner.
3. Kopya yoksa ya da okunamıyorsa AWS hesabıyla, o da olmazsa hesapsız `public.ecr.aws`'den indirilir.
- **AWS (bir kez):** GitHub'ın kısa ömürlü kimliği (OIDC) kullanılır, kalıcı anahtar yoktur. Rolün ARN'si `AWS_ECR_ROLE_ARN` depo sırrındadır; sır yoksa 3. adımın AWS kısmı atlanır. Rolün izinleri yalnız `ecr-public:GetAuthorizationToken` ve `sts:GetServiceBearerToken`'dır. Güven koşulunda `aud` = `sts.amazonaws.com`, `sub` = `repo:MSheker20@51026903/Sorla@1485090511:*` (15 Temmuz 2026'dan sonra açılan depolarda GitHub kimliğe sayısal numaraları da yazar).
- Kapsam dışı: distroless (`gcr.io`) ve sunucudaki `postgres:19-alpine` (Docker Hub).

İmaj dağıtımı **[KARAR]**:
1. Sunucuda `git pull` + `docker compose build` (en basit; sunucuda Go/Node derleme yükü, internet gerekir).
2. Yerelde derle + özel registry'ye (GHCR, Docker Hub özel, kendi registry'n) gönder, sunucuda `pull` (üretim sunucusunda derleme yok, tekrarlanabilir).
3. `docker save | ssh | docker load` (registry'siz; mimari uyumu şart: mac arm64'te derlenen imaj amd64 sunucuda çalışmaz, `--platform linux/amd64` kullanın).

## 8. nginx yapılandırma noktaları (`web` konteyneri)

Referans: CovertGift `frontend/nginx.conf.template`. Sorla'da bu noktalar korunur; değerler PC "Güvenlik başlıkları", "Yükleme doğrulaması" ve "Gerçek Zamanlı Katman (SSE)" bölümlerinden gelir:

1. **SSE yolları** gerçek uçlardır: `/api/v1/host/game/events`, `/api/v1/display/events`, `/api/v1/play/events`. Ortak bir joker (`/api/v1/*/events`) bu yolları **eşleştirmez** (`host/game` iki segmenttir, nginx `location` yol önekinde joker desteklemez); regex gerekir: `location ~ ^/api/v1/(host/game|display|play)/events$ { ... }` (veya üç ayrı tam eşleşme `location = ...`). Bu blokta:
   - `proxy_buffering off;` ve `proxy_cache off;`
   - `proxy_read_timeout 120s;` (sunucu ping'i 20 sn'de bir gönderir, istemci 45 sn sessizlikte kendisi yeniden bağlanır; akış ömrü en fazla 10 dk, sunucu kapatır ve istemci yeniden bağlanır, PC "Yeniden bağlanma ve kaçırılan olaylar")
   - `proxy_http_version 1.1;` ve `proxy_set_header Connection "";`
   - `add_header X-Accel-Buffering no;` (yedek olarak, ters proxy zincirinde)
   - SSE yanıtında `gzip` kapalı (aşağıda).
   - `proxy_*` ve `add_header` ayarları genel API bloğundan **miras almaz**; her `location`'da tekrarlanır (CovertGift'te belgelenen tuzak).
2. **gzip yalnızca statik dosyalara:** `gzip_types text/css application/javascript text/javascript application/manifest+json;` (SVG logo kabul edilmediği için kullanıcı SVG'si yoktur; arayüz simgeleri gerekirse eklenir). `text/event-stream` ve `application/json` **listede olmaz** (tamponlama + BREACH). Ters proxy önde olduğundan `gzip_proxied any`. Host proxy (Seçenek A/B) kullanılıyorsa onun sıkıştırma ayarı da event-stream'e uygulanmamalıdır.
3. **Gövde sınırı:** genel API bloğunda `client_max_body_size 64k` (uygulama sınırıyla aynı, 64 KiB). Yükleme rotaları için ayrı bloklar. **Quiz yedeği** (`quizzes/restore` ve `backup.zip`): `client_max_body_size 101m`, istek ve yanıt tamponlaması **kapalı** (web konteynerinin belleği 64 MiB); host proxy de bu rotada en az 101 MiB'a izin vermeli. **Soru dosyası:** `2m`. **Medya:** `location ~ ^/api/v1/media$ { client_max_body_size 12m; ... }` (PC: bu rotada 12 MiB). Regex blok, genel `/api/` önek bloğundan önce kazanır (regex `location` önek `location`'dan önceliklidir; yine de `^~` ile önek bloğu korunmuyorsa sırayı doğrulayın). Host proxy (Caddy `request_body max_size` / nginx `client_max_body_size`) de bu rotada 12 MiB'den küçük olmamalı; yoksa üst katman 413 verir. Yükleme isteği uzun sürebileceğinden bu bloğun `proxy_read_timeout`'u SSE bloğundan ayrı ve kısa (örn. `60s`) tutulur.
4. **Dev uçları dışarıya kapalı:** `location ~* ^/api/v1/dev(/|$) { return 404; }` blok API bloğundan **önce**. Üretimde API bu rotaları hiç kaydetmez; nginx engeli savunma derinliğidir. Engel yalnızca ölü bir hedefle (`API_UPSTREAM=127.0.0.1:9`) yerelde denenir; canlıya istek atıp denenmez.
5. **Güvenlik başlıkları** (PC "Güvenlik başlıkları"; tüm HTML ve API yanıtları, sunucu düzeyinde `always`):
   - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-src 'self' https://www.youtube-nocookie.com; frame-ancestors 'none'; form-action 'self'`
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy: no-referrer`
   - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
   - `Cross-Origin-Opener-Policy: same-origin`
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains` (PC değeri). HSTS tarayıcıda geri alınamaz; bu yüzden **karar noktası** (Bölüm 14): TLS kararlı çalışana kadar kısa `max-age` (örn. 300) ile başlanıp, yenileme ve yönlendirme doğrulandıktan sonra PC değerine çıkarılır. `includeSubDomains` `msheker.dev` altındaki tüm alt alanları etkiler; diğer alt alanların HTTPS'i doğrulanmadan açılmaz. Başlangıç değerinin PC'den sapması PC'ye işlenmelidir.
   - `X-Frame-Options` ayrıca gerekmez; `frame-ancestors 'none'` yeterlidir; yalnız `/theme-scene`, `/display` ve `/host/<oyun>` `'self'` taşır, PC §9.8 (eski tarayıcılar için eklenebilir).
   - Tuzak: bir `location` kendi `add_header`'ını tanımlarsa sunucu düzeyindekiler **o blokta uygulanmaz**; başlıklar bir `include` parçacığıyla her blokta tekrarlanır.
6. **Medya sunumu (`/uploads`)** (PC "Yükleme doğrulaması"; uygulama `frontend/nginx.conf.template`): volume `sorla_uploads:/uploads:ro`. `location ^~ /uploads/ { return 404; location ~ "^/uploads/[0-9a-f]{2}/[0-9a-f]{32}\.(jpg|png|mp3|ogg|wav|m4a|woff2)$" { root /; ... } }`: yalnızca rastgele ad deseni sunulur; dizin, dotfile (`.tmp-*`), `.php`/`.html`/`.svg`/`.webp` ve büyük harfli uzantı 404. **alias + regex tuzağı** nedeniyle `alias` kullanılmaz (`root /` ile yol `/uploads/<2 hex>/<ad>` volume yoluyla birebir). Sunucu düzeyinde `$request_uri` `/uploads/` altında `..`, `%2e`, `%2f`, `%5c` içeriyorsa 404 (normalleştirme sonrası SPA'ya düşmez). `disable_symlinks on`, `limit_except GET` (POST 403). Dosya adı rastgele 32 hex olduğundan içerik değişmez; bu yüzden:
   - `Cache-Control: public, max-age=31536000, immutable`
   - `X-Content-Type-Options: nosniff`
   - Uzantıya göre sabit `Content-Type` (`types` eşlemesi; bilinmeyen uzantı `default_type application/octet-stream`)
   - `Content-Security-Policy: default-src 'none'; sandbox`, ayrıca `Cross-Origin-Resource-Policy: same-origin`, `Referrer-Policy: no-referrer`
   - `autoindex off;`, `gzip off` (Range bozulmasın)
   - Yalnızca iç blok kendi başlıklarını ekler (genel CSP burada geçerli değildir). Medya yolunda kimlik doğrulama yoktur; güvenlik tahmin edilemez adlardan gelir. Range desteği nginx statik sunumunda varsayılandır (ses için; 206 doğrulandı).
   - Doğrulama (2026-12-01, `nginx -t` + geçici konteyner, `curl --path-as-is`): geçerli ad 200 + başlıklar; Range 206; `.php`/`.html`/`.svg`/`.webp`/`.tmp-*`/dotfile/dizin/`../`/`..%2f` 404; `%2e%2e` ve `%00` 400; sembolik bağ 403; POST 403.
7. **Önbellek:** `/assets/` parmak izli → `public, max-age=31536000, immutable`; HTML (`index.html`) ve API yanıtı `no-cache`.
8. **Gerçek istemci IP'si:** TLS sonlandıran proxy `X-Forwarded-For`/`X-Forwarded-Proto` iletir; `web` konteyneri `real_ip` ayarıyla yalnızca güvenilen proxy ağından gelen başlığa güvenir; API `TRUSTED_PROXIES` ile aynı mantığı uygular (PIN/giriş/katılım oran sınırı gerçek IP'ye dayanır).
9. **Loglar:** Grup kodu ve display anahtarı URL'de **yoktur**: `/play#c=<KOD>` ve `/display#k=<anahtar>` biçimindeki parça (fragment) tarayıcıdan sunucuya hiç gönderilmez, erişim logunda görünmez. Kod yalnızca `POST /api/v1/play/join` **gövdesinde** gider; nginx gövdeleri loglamaz, yine de bu gövde ve `POST /api/v1/host/sessions` (PIN) gövdesi hiçbir yerde loglanmaz (hata ayıklama için `$request_body` log biçimine eklenmez). `Authorization` başlığı (`shk_`/`spk_`/`sdk_`/JWT) loglanmaz. İstenirse CovertGift'teki `map $request_uri $loggable` kalıbıyla `/api/v1/play/join` ve `/api/v1/host/sessions` istekleri erişim logundan tümüyle çıkarılır (örnek: `map $request_uri $loggable { ~^/api/v1/(play/join|host/sessions)$ 0; default 1; }`, `access_log ... if=$loggable;`).
10. **Zaman aşımı ayrımı:** uzun ömürlü SSE ile kısa API istekleri **ayrı** `location`'lara ayrılır ki yükleme/işlem istekleri uzun zaman aşımı almasın (genel API için örn. `proxy_read_timeout 30s`).
11. SSE kimlik/rol kontrolü API'dedir; nginx yalnızca yönlendirir. Akış sınırları (en fazla 1000 eşzamanlı akış, oyun başına 300 yarışmacı, token başına 3) API tarafında uygulanır. nginx istemci adresi başına `limit_conn` koyar: SSE 600, yükleme/geri yükleme/içe aktarma 10, kalan API 400 (aşan 429). Sınırlar bir okulun tek adresten çıkmasına göre geniştir. Akış başına iki bağlantı gittiği için imaj `worker_connections`'ı 4096'ya çıkarır; 64 MB'lık konteynerde 1000 akış ~34 MB, 2000 akış ~62 MB ölçüldü (2026-12-23), bu yüzden API sınırı bellek artırılmadan yükseltilmez.

SSE doğrulaması (kurulumdan sonra; display anahtarı gerçek değerle, `<...>` yer tutucudur, komut geçmişine/loga yazılmamasına dikkat):
```sh
# Akış açılır, başlıklar doğru; ilk bayttan itibaren `changed` ve 20 sn'de bir `: ping` gelir; ~10 dk'da sunucu akışı kapatır.
curl -N -H 'Accept: text/event-stream' -H "Authorization: Bearer <sdk_...>" https://sorla.msheker.dev/api/v1/display/events --max-time 60
curl -s -D - -o /dev/null --max-time 5 -H 'Accept-Encoding: gzip' -H "Authorization: Bearer <sdk_...>" https://sorla.msheker.dev/api/v1/display/events | grep -i content-encoding   # boş olmalı
```

## 9. Güvenlik duvarı

- Dışarıdan yalnızca: **22/tcp** (SSH, mümkünse yalnızca belirli IP/anahtar), **80/tcp** (yönlendirme + ACME HTTP-01), **443/tcp**. Diğer her şey kapalı. HTTP/3 kullanılacaksa **443/udp** ayrıca (Caddy varsayılanı); gerekmiyorsa kapalı bırakılabilir.
- `5432` (PostgreSQL) ve `8080` (api/web) internete **açık olmaz**. Compose'ta `db`/`api` için `ports:` yok; `web` yalnızca `127.0.0.1`.
- **Docker, UFW/iptables kurallarını atlar:** `ports: "8080:8080"` yazılırsa UFW'de kapalı olsa bile erişilebilir. Bu yüzden yayınlanan her port loopback'e bağlanır (`127.0.0.1:...`) ve yayın azdır. Kural kontrolü: `docker ps`, `ss -ltnp` ve **dışarıdan** `nmap -Pn <ip>` ile doğrulanır.
- SSH sertleştirme: parola girişi kapalı, `PermitRootLogin` kısıtlı, `fail2ban` veya eşdeğeri **[KARAR]**.
- **İlkbyte panel düzeyinde güvenlik duvarı/ağ kuralları** varsa orada da aynı kurallar uygulanır **[KARAR]** (ayrıntı bilinmiyor).
- Otomatik güvenlik güncellemeleri (`unattended-upgrades` veya dağıtımın karşılığı) etkin; Docker/çekirdek güncellemesi sonrası yeniden başlatma planlanır (yarışma gününe denk getirilmez).

## 10. Yedekleme

Hedef: RPO ≤ 24 saat (yarışma günü öncesi/sonrası ek yedek), RTO ≤ 1 saat. Yedek **aynı diskte tek kopya olmaz**.

**Betikler (2026-12-06):** `ops/backup.sh [etiket]` DB (`pg_dump -Fc`) ve uploads arşivini aynı anda `/opt/sorla/backups/` altına `0600` yazar; 14 günden eski `daily` yedekleri siler, etiketlilere dokunmaz. Cron: `15 3 * * * /opt/sorla/backup.sh daily`. `ops/restore.sh <db.dump> [uploads.tar.gz]` api/web'i durdurur, `pg_restore --clean --single-transaction` ile geri yükler, uploads'u değiştirir ve yığını açar ("evet" onayı ister). Yerelde yedek → silme → geri yükleme denendi (satır ve dosya geri geldi). `backup.sh` ardından `ops/verify-backup.sh`'ı çalıştırır: yedek ağsız, geçici bir PostgreSQL konteynerine geri yüklenir, hesap olduğu ve her medya dosyasının arşivde bulunduğu denetlenir. Sonra yedek sunucu dışına kopyalanır (10.3). Aşağıdaki komutlar betiklerin yaptığını açıklar.

**Durum dosyaları (2026-12-25):** `daily` yedek, başarısız olsa da `/opt/sorla/status/backup-last-run.json` yazar; doğrulanıp sunucu dışına kopyalanınca `backup-last-success.json` da yazılır. Biçim: `{"finished_at","verified","offsite"}`. Klasör 0755, dosyalar 0644'tür (api 65532 kullanıcısıyla okur) ve atomik yazılır. `deploy.sh` klasörü konteynerlerden önce açar. Son başarı 26 saatten eskiyse Yönetim paneli uyarır; ilk yayından sonra ilk kayıt o gece 03:15'te oluşur. Betik testi: `ops/backup_test.sh` (sahte docker; CI'da çalışır).

**10.1 PostgreSQL (`pg_dump`)**
- Zamanlama: günlük (örn. 03:15, `cron` veya systemd timer) + **her sürüm yükseltmesinden önce** + **yarışma günü öncesi ve sonrası** elle.
- Komut taslağı (compose servisi içinde; sır ortam değişkeninden gelir, komut satırına parola yazılmaz):
```sh
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' \
  | gzip -c > /var/backups/sorla/db-$(date +%Y%m%d-%H%M%S).dump.gz
# Not: -Fc zaten sıkıştırır; çift sıkıştırma gereksiz, gzip satırını kaldırabilirsiniz.
```
- Saklama: son 7 günlük + son 4 haftalık + yarışma öncesi/sonrası etiketli yedekler; eskileri silen betik **dosya adı kalıbına** sıkı bağlı olmalı.
- Yedek dosyaları `chmod 600`, kullanıcı verisi içerir (yönetici e-postası, hash'li şifreler, PIN hash'leri): şifreli depolama veya şifreli arşiv (`age`/`gpg`) **[KARAR]**.

**10.2 `/uploads`**
- Volume içeriği günlük arşivlenir:
```sh
docker run --rm -v sorla_uploads:/data:ro -v /var/backups/sorla:/backup busybox \
  tar czf /backup/uploads-$(date +%Y%m%d-%H%M%S).tar.gz -C /data .
```
- Büyük medya varsa artımlı yedek (`rsync --link-dest` veya `restic`/`borg`) **[KARAR]**. Uploads ve DB yedeği **aynı anda** alınmalıdır (ortama yeni medya yüklenirken tutarsızlık olmasın); yarışma günü öncesinde stüdyo düzenlemesi dondurulur.

**10.3 Sunucu dışına kopya: Cloudflare R2** (karar 2026-12-18)

`backup.sh` yedeği `rclone` konteyneriyle `offsite` hedefine kopyalar ve geri okuyup karşılaştırır. Dosyalar sunucudan çıkmadan şifrelenir (`crypt`); R2'de dosya adları (tarih, etiket) açık, içerik kapalıdır. Uzakta `daily` yedekler 30 gün, etiketliler süresiz durur. Dağıtım öncesi (`pre-<sha>`) yedekler yalnız yereldedir. Ayar dosyası yoksa ya da kopya/doğrulama başarısızsa betik hata koduyla biter (cron'da `backups/backup.log`).

Bir kez kurulum (anahtarları yalnız siz girersiniz; sohbete ya da repoya yazılmaz):
1. Cloudflare → R2: özel (public erişimi kapalı) bir bucket açın, ör. `sorla-yedek`. "Manage API tokens" → **Object Read & Write**, yalnız bu bucket.
2. İki uzun parola üretip **parola yöneticisine** kaydedin (`openssl rand -hex 32`, iki kez). Kaybolursa yedekler açılamaz.
3. Sunucuda `deploy` kullanıcısıyla `ops/rclone.conf.example` içeriğini `/opt/sorla/rclone.conf` olarak kaydedin (`chmod 600`), `CHANGE_ME`'leri doldurun. `password` ve `password2` düz yazılmaz; her biri şu komutun çıktısıdır (parolayı yapıştırıp Enter, sonra Ctrl+D):
```sh
docker run --rm -i rclone/rclone:1 obscure -
```
4. Deneme: `/opt/sorla/backup.sh manual`. Son satır "sunucu dışına kopyalandı ve karşılaştırıldı" olmalı. `crontab -l` içinde 03:15 satırı da görünmeli (yoksa `setup-server.sh`'taki satır eklenir).

R2'den geri alma (sunucu kaybolduysa; Docker olan herhangi bir makinede, aynı `rclone.conf` ile):
```sh
docker run --rm -v "$PWD/rclone.conf:/config/rclone/rclone.conf:ro" -v "$PWD:/out" rclone/rclone:1 copy offsite: /out --include '/*-20261218-*'
```

**10.4 Geri yükleme testi (zorunlu, yılda en az bir kez ve her büyük şema değişikliğinden sonra)**
0. Kısa yol: R2'den indirilen iki dosyayla başka makinede `ops/verify-backup.sh <db.dump> <uploads.tar.gz>` (yalnız Docker ister). Aşağıdaki adımlar uygulamanın da açıldığını gösterir.
1. Ayrı bir ortamda (yerel Docker veya geçici VPS) temiz bir `db` ayağa kaldırılır.
2. `pg_restore`:
```sh
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < db-YYYYMMDD.dump
```
3. Uploads arşivi açılır; API bu verilerle başlatılır.
4. Doğrulama: tablo satır sayıları üretimle eşleşir, bir yarışma açılır, bir ses dosyası çalar, yönetici girişi çalışır.
5. Sonuç ve süre DEVLOG'a yazılır. **Doğrulanmamış yedek yedek sayılmaz.**

## 11. Sürüm yükseltme ve geri alma

**Sürümle yayın (2026-12-27):** `main`'e birleşen iş siteyi değiştirmez.
1. `release-pr.yml`, `frontend/release-notes/` altında bekleyen notları tek bir sürüm PR'ında toplar (dal `release/next`) ve her birleştirmede, ayrıca gece 00:05'te yeniler. Not yoksa PR da yoktur; notsuz işler sıradaki sürümle çıkar.
2. Sürüm PR'ı birleşince `VERSION` değişir. `main`'de CI geçince `deploy.yml`, `ops/release-plan.sh` ile yalnız bu commit'i yayınlar ve sonunda `vYYYY.AA.N` etiketini atar. Sürüm, o commit'te `main`'de olan her işi içerir.
- **Yayın durduysa** (oynanan oyun, hata): Actions → Deploy → Run workflow, `version` boş. Aynı sürüm commit'i yayınlanır; sonradan birleşen işler karışmaz.
- **Önceki sürüme dönme:** aynı yerde `version` alanına sürüm yazılır (örn. `2026.12.16`). Etiketli sürümün hazır imajları kullanılır. Şema geri alınmaz (aşağıda "Geri alma"). İleri dönmek için `version` boş çalıştırılır.
- **Depo ayarı (bir kez):** Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests". Sürüm PR'ında CI koşmaz (GitHub, Actions'ın açtığı PR'da iş akışı başlatmaz); denetim birleşince `main`'de yapılır, geçmezse yayın olmaz.

**Yayın adımları (2026-12-06):** `.github/workflows/deploy.yml` sürüm commit'inin imajlarını derleyip GHCR'ye gönderir, compose ve `ops/` dosyalarını `/opt/sorla/incoming/`'e kopyalar, sunucuda `incoming/deploy.sh <sha>` çalıştırır (oyun denetimi → dosyaları yerine alma → yedek → `IMAGE_TAG` → `pull` → `up --wait` → `seed sound-packs`: eksik ses paketi sistem temalarını açar, yönetici bilgisi istemez) ve sunucunun kendisinde `https://sorla.msheker.dev/health/ready` + `/api/v1/version` (beklenen sha) kontrolü yapar. Repo değişkeni `DEPLOY_ENABLED=true` ve `SITE_URL` olmadan dağıtmaz. Gereken sırlar (`production` ortamı): `DEPLOY_HOST`, `DEPLOY_SSH_KEY` (yalnız `deploy` kullanıcısı), `DEPLOY_KNOWN_HOSTS` (`ssh-keyscan` çıktısı, elle doğrulanmış). Sunucuda elle geri alma: `./deploy.sh <önceki-sha>` (şema geriye uyumluysa).

**Yayın koruması (2026-12-25):** `deploy.sh` ilk iş olarak `ops/active-games.sql`'i çalıştırır. Son 30 dakikada işlem görmüş açık oyun ya da son 10 dakikada işlem görmüş biten oyun (ödül töreni) varsa durur ve iş kırmızı biter. Canlı demo (PC §3.3) sayılmaz.
- **İşlem (kullanıcı kararı):** açık oyunda Yönetim panelindeki tanımın aynısıdır: oyunun kendisi, oturumları ya da katılan gruplar. Panelde "Şu an oynanıyor" görünen her oyun yayını durdurur; yeni açılıp hiç başlatılmamış oyun da buna girer. Biten oyunda yalnız `game_sessions.updated_at` sayılır.
- Duran yayında `.env`, compose dosyası ve betikler değişmez, yedek alınmaz; yeni dosyalar yalnız `incoming/`'dedir. Site eski sürümle çalışır.
- Kendiliğinden yeniden denenmez: oyun bitince Actions → Deploy → Run workflow. Beklemeden yayınlamak için aynı yerde `force` (varsayılanı kapalı), sunucuda `./deploy.sh <sha> --force`. **Geri alma da korumaya takılır;** oyun sürerken geri almak için `--force` gerekir.
- Veritabanı okunamazsa (ilk kurulum, db kapalı) yayın durmaz, kayda "DENETLENMEDİ" uyarısı düşer.
- İletide yalnız sayılar ve geçen dakika vardır; hesap, quiz adı ve PIN yazılmaz.
- Testler: `ops/deploy_test.sh` (sahte docker) ve `TestDeployGuardQuery` (gerçek Postgres; panelle aynı oyunları saydığını da sınar).

**Elle yükseltme (aynı sunucu, kesinti dakikalar mertebesinde):**
1. Açık oyun oturumu **yok** (yarışma `live` değil, host panelinde açık oturum yok); yarışma günü yükseltme yapılmaz.
2. Dağıtımdan önce canlı sağlık kontrolü ve sonucu not edilir: `curl -fsS https://sorla.msheker.dev/health/ready` (`{"status":"ready"}`) ve `curl -fsS https://sorla.msheker.dev/api/v1/version` (çalışan `version`/`commit` kaydedilir).
3. **Yedek:** `pg_dump` + uploads (Bölüm 10), etiketli (`pre-upgrade-<tag>`).
4. Yeni imajlar derlenir/çekilir, etiket `<kısa-commit>`; **eski etiketler silinmez**.
5. `.env`'de `API_TAG`/`WEB_TAG` güncellenir (önceki değerler DEVLOG'a yazılır), ardından:
```sh
docker compose -f docker-compose.prod.yml pull    # veya build
docker compose -f docker-compose.prod.yml up -d   # yalnızca değişen servisler yeniden oluşturulur
docker compose -f docker-compose.prod.yml ps      # tümü healthy mi
```
6. Salt-okunur kontroller: `/` 200, `/health` 200, `/health/ready` 200, `/api/v1/version` beklenen commit'i gösteriyor, oturumsuz korumalı uç 401, `/api/v1/dev/` yolu **yerelde** 404 doğrulanmıştır (canlıda yazan/dev isteği atılmaz). SSE bağlantısı 60 sn kesilmeden açık.
7. Yazma akışlarını (giriş, stüdyo kaydı) yönetici kendisi dener.

**Geri alma:**
- Şema değişikliği **yoksa:** `.env`'de önceki etiketlere dönülüp `up -d`.
- Şema değişikliği **varsa:** AutoMigrate **yalnızca ekler**; eski API yeni sütun/tabloları yok sayar ama `NOT NULL` yeni sütunlar eski API'nin kayıt eklemesini bozabilir. Geri dönmeden önce yeni sürümün şema notlarına bakılır (her sürümde "geri alma güvenli mi?" DEVLOG girdisi). Güvenli değilse: yeni sürümü durdur, önceki **yedekten geri yükle** (Bölüm 10.4 prosedürü), eski etiketi çalıştır. Geri alma kararı yarışma günü verilirse veri kaybı penceresi (yedekten sonraki cevaplar) kabul edilir.
- Üretimde sürümlü SQL migration'ları çalışır (Bölüm 6 notu); `down` dosyası yoktur, "expand/contract" uygulanır: bir sürüm yalnız ekler, eski kodun kullandığını ancak sonraki sürüm kaldırır. Böylece bir önceki etikete dönmek şemayı geri almayı gerektirmez.

**Depo/İmaj temizliği:** eski imajlar `docker image prune` ile ancak son 3 etiket korunarak silinir; disk dolması izlenir.

## 12. Sağlık kontrolü ve izleme

- **`GET /health` (canlılık):** API süreci ayakta; veritabanına dokunmaz; 200 `{"status":"ok"}`. Yanıt zarfsızdır (PC "Sistem"). nginx `/health*` yollarını API'ye iletir.
- **`GET /health/ready` (hazır):** `SELECT 1` ile veritabanı denetimi (2 sn zaman aşımı); 200 `{"status":"ready"}`, veritabanı yoksa 503 `{"status":"db_unavailable"}`; açılıştaki migration bitmeden de 503. Yükleme diskinin doluluğunu denetlemez (PC S20). Dış izleme ve dağıtım sonrası kontrol bunu kullanır; konteyner canlılık denetimi `/health`'tir (DB kesintisinde konteyneri gereksiz yeniden başlatmamak için).
- **`GET /api/v1/version`:** `{version, commit, built_at}`; hangi imajın çalıştığını doğrulamak için.
- Sağlık yanıtları gizli bilgi sızdırmaz.
- **Konteyner düzeyi:** `docker compose ps` (healthy), `restart: unless-stopped`; `docker events --filter event=health_status` ile izlenebilir.
- **`GET /health/backup` (gece yedeği):** 200 `{"status":"ok"}`; 503 `failed` (son gece başarısız) ya da `stale` (26 saattir başarı yok, cron hiç çalışmamış olabilir). Durum dosyalarını okur (Bölüm 10).
- **Dış izleme ve uyarı (2026-12-27):** `.github/workflows/monitor.yml` 10 dakikada bir `ops/check-site.sh`'ı GitHub'ın sunucularında çalıştırır; Sorla sunucusu tümüyle kapalıyken de haber verir. Site dört denemede (~2 dk) hazır olmazsa ya da yedek `failed`/`stale` ise depo sahibine atanmış bir issue açılır, GitHub e-posta gönderir. Sorun sürerken yenisi açılmaz; düzelince issue kendiliğinden kapanır.
  - Deneme: Actions → Monitor → Run workflow ("Deneme uyarısı gönder" işaretli).
  - Sınırlar: GitHub zamanlamayı geciktirebilir, haber birkaç dakikadan geç gelebilir. Depoda 60 gün hareket olmazsa GitHub zamanlamayı kapatır. Depo herkese açık olduğundan uyarılar da görünür; metinde sunucu adresi ve sır yoktur. Daha hızlı uyarı gerekirse aynı iki adres UptimeRobot benzeri bir hizmete de verilebilir.
- **Kaynak:** `docker stats --no-stream`, disk (`df -h`), `free -m`; eşik uyarısı için basit cron betiği veya Netdata/Uptime Kuma **[KARAR]**. Sertifika bitiş tarihi izlenir (otomatik yenileme sessiz bozulabilir): `echo | openssl s_client -connect sorla.msheker.dev:443 -servername sorla.msheker.dev 2>/dev/null | openssl x509 -noout -enddate`.
- **Log:** `json-file` döndürme (10 MB × 5); API logu JSON (`LOG_FORMAT=json`; `request_id` = `X-Request-ID`, yöntem, yol, durum, süre; gövde/Authorization/doğru cevap loglanmaz). Okuma: `docker compose logs --since 1h api`. Hata sayısı artarsa 5xx oranı bakılır.
- **Veritabanı:** bağlantı sayısı, uzun süren sorgu ve disk büyümesi arada kontrol edilir (`pg_stat_activity`, `pg_database_size`).

## 13. Gün-etkinlik kontrol listesi (yarışma günü öncesi)

**T-7 gün**
- [ ] Yarışma içeriği donduruldu (soru/şık/ses/logo/tema); stüdyo düzenlemesi yalnızca bir kişide
- [ ] Önceki gün yedek alındı; **geri yükleme testi** yakın zamanda yapılmış (yoksa şimdi yap)
- [ ] Sertifika bitişi > 30 gün; `dig` ile DNS doğru
- [ ] Sunucu güvenlik güncellemeleri tamam; **bundan sonra yükseltme yok** (donma)
- [ ] Disk > %30 boş; yüklenen medya boyutları makul

**T-3 gün**
- [ ] Gerçek ekipmanlarla **tam prova** (prova = yarışmanın kopyası, `POST /api/v1/competitions/:id/clone`, ad "… (prova)"; kopyada oturum/cevap/puan yoktur, soru-etap-grup-tema kopyalanır): display (projeksiyon + gerçek çözünürlük), host (dizüstü), play (en az 3 farklı telefon, iOS + Android, farklı tarayıcılar, okul/etkinlik Wi-Fi'sinden)
- [ ] 20 gruplu yük provası (ROADMAP Faz 4 yük testi aracı; bot istemci/özel prova oturumu kavramı yoktur); p95 cevap gecikmesi kabul edilebilir
- [ ] Ses: display cihazında ses açık, display'in tam ekran "Başlat" katmanı prova edildi (tarayıcı otomatik çalma kısıtı; ses yalnızca display'de çalar, host/play'de ses yoktur); hoparlör/HDMI ses çıkışı denendi
- [ ] Ağ: etkinlik mekânında Wi-Fi/mobil veri kapasitesi, QR ile giriş, istemci izolasyonu (client isolation) olmadığı doğrulandı; yedek hotspot hazır
- [ ] Prova kopyası yarışma silme akışıyla silindi (`confirm_title`); gerçek yarışma kayıtları temiz (kopya olmadığından gerçek yarışmada oturum/cevap/puan yok)
- [ ] Host PIN'i değiştirildi ve yalnızca host'a iletildi; yönetici şifresi güçlü; açık kayıt yoktur (yalnızca `POST /admin/users` ile eklenen yöneticiler)

**T-1 gün**
- [ ] `pg_dump` + uploads yedeği alındı, **sunucu dışına kopyalandı** (etiket: `pre-event`)
- [ ] Sağlık: `/health/ready` 200; `/api/v1/version` beklenen commit; dış izleme aktif ve test bildirimi alındı
- [ ] `docker compose ps` hepsi healthy; `restart` ilkesi çalışır (bir konteyner yeniden başlatılıp toparlanma izlendi, **prova ortamında**)
- [ ] Yarışma kuralları kararlaştırıldı ve host'a yazılı verildi: cevap modu (`players`/`host`/`both`), etap geçiş kuralları (ilk X grup, puan taşıma), beraberlik kuralı (`tie_resolution`), yanlış cevapta puan düşmez (eksi puan Faz 6 adayıdır)
- [ ] Host'un yedek planı: bir yardımcı ikinci cihazdan host panelini açabilir (PIN ile); oturum kaybında geri dönüş adımı bilinir
- [ ] Yarışma günü **değişiklik/yükseltme/yeniden başlatma yok**

**Gün içi (başlamadan 60 dk)**
- [ ] `/health/ready` ve `docker compose ps` ok; disk/bellek normal
- [ ] Display açıldı, tam ekran, ses test edildi; host girişi yapıldı
- [ ] Bir test grubu ile hızlı cevap turu **prova kopyasında** yapıldı (gerçek yarışmada test oturumu açılmaz)
- [ ] Gerçek yarışmanın oturumu başlatıldı (prova kopyası değil, doğru yarışma seçili)

**Sonrası**
- [ ] Sonuçlar dışa aktarıldı/kaydedildi; `pg_dump` + uploads yedeği (`post-event`)
- [ ] Olaylar ve gecikmeler DEVLOG'a; düzeltilecekler BACKLOG'a

## 14. Açık karar noktaları

Doküman, ilkbyte sunucu ayrıntıları bilinmediği için aşağıdakileri varsaymaz. Hepsi Faz 5'ten önce, sunucu bilgisi gelince netleşir; mümkünse Faz 2 sırasında bir ön kurulumla.

1. **İşletim sistemi, mimari (amd64/arm64), root/sudo erişimi ve Docker kurulumu** (Bölüm 2).
2. **Ağ ve güvenlik duvarı:** 80/443 sunucuda serbest mi; ilkbyte panelinde ayrı ağ güvenlik duvarı var mı; IPv6 var mı (Bölüm 2, 9).
3. ~~TLS/reverse proxy~~ **Karara bağlandı:** ortak edge Caddy, AlterF1 ile aynı sunucu (Bölüm 4).
4. **Cloudflare (veya DNS sağlayıcı) proxy modu:** gri bulut (DNS only) vs turuncu bulut; SSE davranışı doğrulaması (Bölüm 3, 8).
5. ~~İmaj dağıtım yöntemi~~ **Karara bağlandı:** GitHub Actions → GHCR → SSH `deploy.sh` (AlterF1 ile aynı düzen; Bölüm 11).
6. ~~Yedek hedefi ve şifreleme~~ **Karara bağlandı:** Cloudflare R2, `rclone crypt`, uzakta 30 gün (Bölüm 10.3).
7. **İzleme aracı:** dış sağlık ve yedek uyarısı GitHub Actions ile (2026-12-27, Bölüm 12); disk/bellek uyarısı açık.
8. ~~İlk yöneticinin oluşturulması (seed)~~ **Karara bağlandı:** `docker compose run --entrypoint /app/seed`, sır yalnız komut ortamında (Bölüm 6 notu). Eski metin: açık kayıt yoktur; distroless imajda `cmd/seed` ikilisinin üretimde nasıl çalıştırılacağı açıktır: ikinci ikili + `docker compose run --entrypoint`, ayrı seed imajı veya api alt komutu (Bölüm 6 notu). `SEED_ADMIN_PASSWORD`'ün `.env`'de ne kadar tutulacağı da buna bağlıdır.
9. ~~Host PIN saklama biçimi ve pepper~~ **Karara bağlandı:** bcrypt (cost 10), pepper yok (PC "Host PIN"). Kalan iş yok.
10. ~~Sürümlü migration'a geçiş zamanı~~ **Karara bağlandı:** ilk üretim dağıtımından önce baseline migration'a geçilir (PC S23, ROADMAP). Araç: bağımlılıksız gömülü çalıştırıcı (`models.MigrateSQL`); AutoMigrate üretimde çalışmaz (Bölüm 6 notu).
11. **PostgreSQL 19 imaj veri dizini yolu** ve etiket doğrulaması (Bölüm 6).
12. **SSH sertleştirme ve fail2ban kapsamı** (Bölüm 9).
13. **Yarışma günü yedek altyapısı:** ikinci host cihaz, mobil hotspot, mekân ağı (Bölüm 13).
14. ~~api `-healthcheck` alt komutu~~ **Karara bağlandı:** eklenmedi; `web` healthcheck'i `/health/ready`'yi çağırır, API şema kurulana dek 503 döner (Bölüm 6). Eski metin: PC'de yok; eklenip PC'ye işlenecek mi, yoksa api konteyner healthcheck'i kaldırılıp izleme `web` üzerinden `/health` ile mi yapılacak (Bölüm 6, 7).
15. ~~HSTS başlangıç stratejisi~~ **Karara bağlandı:** edge Caddy PC değerini (`max-age=31536000; includeSubDomains`) doğrudan verir. Eski metin: PC `max-age=31536000; includeSubDomains`; ilk kurulumda kısa `max-age` ile başlayıp yükseltmek PC'den geçici sapmadır, PC'ye işlenmeli mi (Bölüm 8, madde 5).

**Karar kaydı** (kararlar verildikçe doldurulur):

| Tarih | Karar | Gerekçe |
|---|---|---|
| 2026-11-30 | Medya `web` (nginx) tarafından `sorla_uploads:/uploads:ro` ile sunulur | PC "Yükleme doğrulaması": başlıklar nginx'te |
| 2026-11-30 | Host PIN bcrypt, pepper yok; açık kayıt yok; JWT 12 saat sabit | PC "Host PIN", "Kimlik (admin)" |
| 2026-11-30 | İlk üretim dağıtımından önce baseline sürümlü migration | PC S23, ROADMAP Açık Kararlar |
| 2026-11-30 | Prova = yarışmanın kopyası (`clone`); bot istemci ve özel prova oturumu yok | Kullanıcı kararı K3 |
| 2026-11-30 | Ses yalnızca display istemcisinde çalar | Kullanıcı kararı K4 |
| 2026-12-06 | Ortak edge Caddy; Sorla ve AlterF1 aynı ilkbyte sunucusunda | Tek 2 GB sunucu, 80/443 tek sahipli |
| 2026-12-06 | Üretimde gömülü SQL migration (`0001_baseline`), AutoMigrate yalnız geliştirmede; eşdeğerlik testi | PC S23; bağımlılık eklemeden |
| 2026-12-06 | GHCR + SSH `deploy.sh`; seed `run --entrypoint /app/seed`; api healthcheck yok, ready şemaya bağlı | AlterF1 düzeni; distroless |
| 2026-12-18 | Sunucu dışı yedek: Cloudflare R2, `rclone crypt` ile şifreli; her gece geri yükleme denemesi | Kullanıcı kararı; Mac kapalıyken de çalışır |
| | | |

## 15. Sunucu kurulumu (AlterF1 ile ortak)

Sunucu AlterF1'in `setup-server.sh`'ı ile kuruludur (Docker, ufw 22/80/443, swap, fail2ban, `deploy` kullanıcısı, `/opt/alterf1`). Sorla buna eklenir; AlterF1 tarafı AlterF1 deposundaki `infra/deploy/README.md` "Sharing the server with other sites" bölümündedir. Sıra:

1. **DNS:** Cloudflare'de `sorla` için `A` kaydı, AlterF1 ile aynı IP, **DNS only** (gri bulut). Edge Caddy sertifikayı kayıt çözülünce alır.
2. **Deploy anahtarı** (yerelde, Sorla'ya özel):
   ```sh
   ssh-keygen -t ed25519 -N '' -C sorla-deploy -f sorla-deploy
   ```
3. **Hazırlık** (root/sudo):
   ```sh
   scp -r ops/setup-server.sh ops/edge <kullanıcı>@<sunucu>:sorla-setup/
   ssh <kullanıcı>@<sunucu> sudo bash sorla-setup/setup-server.sh --deploy-key "$(cat sorla-deploy.pub)"
   ```
   `/opt/sorla/.env` (üretilmiş `POSTGRES_PASSWORD`, `JWT_SECRET`), `/opt/edge` ve günlük yedek cron'u (03:15) kurulur. Tekrar çalıştırmak `.env`'i korur.
4. **80/443 devri** (AlterF1 birkaç saniye kesilir, yarışma/yoğun saatte yapılmaz):
   ```sh
   ssh deploy@<sunucu> /opt/edge/cutover.sh
   ```
   AlterF1 `.env`'ini yedekler, üç anahtarı değiştirir (`ALTERF1_SITE_ADDRESS=:80`, `WEB_HTTP_PORT=127.0.0.1:8088`, `WEB_HTTPS_PORT=127.0.0.1:8443`), AlterF1 web'i yeniden açar, edge'i başlatır ve `https://alterf1.msheker.dev/api/v1/health`'i sunucuda dener. Geri dönüş: `/opt/edge/cutover.sh --rollback`. Sorla henüz dağıtılmadıysa `sorla.msheker.dev` bu arada 502 verir.
5. **GitHub** (Sorla deposu → Settings → Secrets and variables → Actions; `production` ortamı):
   - Sırlar: `DEPLOY_HOST` (IP), `DEPLOY_SSH_KEY` (`sorla-deploy` özel anahtarı), `DEPLOY_KNOWN_HOSTS` (`ssh-keyscan -t ed25519 <ip>`; sunucuda `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` ile karşılaştırın).
   - Değişkenler: `DEPLOY_ENABLED=true`, `SITE_URL=https://sorla.msheker.dev`.
   - Özel anahtar sonra yerelden silinir.
6. **İlk dağıtım:** Actions → Deploy → Run workflow. İmajlar GHCR'de (özel paket) oluşur, sunucu iş token'ıyla çeker.
7. **İlk yönetici:** Bölüm 6 "Seed" komutu (`/opt/sorla`'da, `deploy` kullanıcısıyla).
8. **Kontrol:** Bölüm 11 madde 6; ayrıca `ss -ltnp` ile dışarıda yalnız 22/80/443, `docker ps` ile Sorla web'in yalnız `127.0.0.1:8081`'de olduğu; AlterF1 link önizlemesinde URL'ler `https://` (`curl -A Twitterbot https://alterf1.msheker.dev/ | grep og:url`).

**Edge ayarı değişince:** `ops/edge/Caddyfile` otomatik dağıtılmaz. Dosya sunucuya kopyalanır ve yeniden yüklenir (açık SSE akışları bir kez yeniden bağlanabilir; yarışma sırasında yapılmaz). İçerik yerinde yazılır, çünkü tek dosyalık bağlamada `mv` konteynerin eski dosyayı görmesine yol açar:
```sh
ssh deploy@<sunucu> 'cat > /opt/edge/Caddyfile' < ops/edge/Caddyfile
ssh deploy@<sunucu> 'cd /opt/edge && docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile && docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile'
```

