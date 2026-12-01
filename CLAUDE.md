# Sorla — Claude Code Notları

Sorla: okullar ve topluluklar için, canlı sunulan çok gruplu çoktan seçmeli bilgi yarışması platformu. Üç ekran birlikte çalışır: **display** (projeksiyon), **host** (sunucu/yönetmen), **play** (grup cevap ekranı). İçerik, tema ve logolar yönetici tarafından düzenlenir.

Oturuma başlamadan önce oku:
- `docs/PROJECT_CONTEXT.md` — teknik şartname (varlıklar, durum makinesi, API ve SSE sözleşmesi, iş kuralları)
- `docs/CODING_RULES.md` — kodlama kuralları (Go, React/TS, SQL, test, git)
- `docs/DESIGN.md` — görsel kimlik, tokenlar, ekran tasarımları
- `ROADMAP.md` — faz durumu ve kabul kriterleri
- `docs/DEVLOG.md` — son değişiklikler

## Yığın (sürümler 2026-11-30'da kayıt sunucularından doğrulandı; kurarken tekrar doğrula)
- **Backend:** Go 1.27.4, Gin 1.12, GORM 1.31 + `gorm.io/driver/postgres` 1.6, pgx 5.13, golang-jwt 5.4, `log/slog`. `backend/` altında, kökte `go.work`. Yapı CovertGift ile aynı: `cmd/{api,seed}`, `internal/{config,controllers,middleware,models,realtime,repository,services}`, `pkg/`.
- **Veritabanı:** PostgreSQL 19 (`postgres:19-alpine`).
- **Frontend:** `frontend/` — Vite 8, React 19.3, TypeScript (7.x; uyumsuzlukta 6.x), Tailwind v4, shadcn tarzı bileşenler, TanStack Query 5, React Router 8, i18next 27 + react-i18next 18 + browser-languagedetector, motion 14, Vitest 5, Playwright 1.65. Tasarım tokenları yalnızca `src/index.css` içinde; bileşenlerde sabit renk yazılmaz.
- **Gerçek zamanlı:** SSE (hafif olaylar; ayrıntı şartnamede). Hub bellek içi, API tek replica.
- **Dağıtım:** ilkbyte VPS, `docker compose` (db + api + web/nginx), adres `https://sorla.msheker.dev`. Node imajı 26 LTS alpine, nginx-unprivileged 1.31-alpine.
- **Diller:** TR ve EN. Site tarayıcı/sistem dilinde açılır; soru içeriği de çok dilli girilebilir.

## Karar özeti
- Yarışma → etaplar → her etapta N grup aynı anda yarışır. Etaptan sonrakine geçiş kuralı etap başına ayarlanır (ilk X grup; puan taşıma açık/kapalı). Grup sayısı sabit değil (2–20).
- Soru tipi şimdilik **çoktan seçmeli**; soruya ve şıklara **ses** eklenebilir. Tip yapısı genişletilebilir tutulur.
- Puanlama: doğru cevap = sabit puan. Puan kuralları eklenti arayüzüyle yazılır (eksi puan, hız bonusu sonra).
- Cevap modu (yarışma/etap/soru bazında): `players` | `host` | `both`. Yarışmacı ekranını yönetici kapatabilir. Opsiyonel; varsayılanı yönetici belirler.
- Kimlik: yönetici hesabı (e-posta + şifre, JWT); host paneli için ek PIN; yarışmacılar hesapsız, grup kodu/QR ile girer.
- Görsel kimlik **özgün** olacak. TV yarışması klişelerinden (lacivert/altın, altıgen şıklar, spot ışığı) kaçınılır. Yön `docs/DESIGN.md`'de.
- Şema değişiklikleri geliştirmede GORM `AutoMigrate` (CovertGift gibi). İlk üretim dağıtımından önce baseline sürümlü migration'a geçilir (ROADMAP).
- Yönetici hesapları tek kiracıdır: tüm yöneticiler tüm yarışmaları görür. Açık kayıt yoktur; ilk yönetici `cmd/seed` ile, diğerleri yönetici tarafından eklenir.
- Grup cevabı ilk gönderimde kesindir (değiştirilemez). Pencere dışı cevap reddedilir; sunucu küçük bir tolerans (`ANSWER_GRACE_MS`, varsayılan 250) uygular.
- Ses yalnızca display ekranında çalar; play ve host ses indirmez.
- Prova = yarışmayı kopyalamak (`clone`); ayrı bir prova modu/şeması yoktur.
- Açık sorular ve her birinin varsayılanı `docs/PROJECT_CONTEXT.md` sonundaki S-tablosundadır. Dokümanlar çelişirse şartname (`PROJECT_CONTEXT.md`) kazanır.

## Kritik kurallar
- **Cevap sızıntısı yasağı (Anti-Spoiler karşılığı):** Doğru cevap, host "cevabı aç" demeden `play` ve `display` istemcilerine hiçbir yanıtta, SSE olayında veya log çıktısında gönderilmez. Sunucuda yapılır, arayüzde gizlemekle yetinilmez. Entegrasyon testiyle korunur.
- **Süre sunucu saatine göre:** Geri sayım ve cevap kabul penceresi sunucu zaman damgalarıyla belirlenir; istemci saati hiçbir karara girmez. Pencere dışı cevap reddedilir.
- **Oyun durumu tek yerde:** Durum makinesi sunucudadır; geçişler yalnızca host uçlarından, geçerli önceki durumla yapılır. Çift gönderim ve yarış durumları idempotent ele alınır.
- **Yetki katmanları:** `admin` (yönetici JWT) > `host` (PIN ile açılan oturum) > `player` (grup kodu). Her uç gereken rolü açıkça ister.
- **Puan olayları değişmez log'dur:** Puan düzeltme ve geri alma yeni olay ekler; satır silinmez/güncellenmez.
- **Dosya yükleme:** ses/görsel/logo için tür, boyut ve içerik doğrulaması, rastgele dosya adı, yol gezinmesi engeli. Yüklemeler `/uploads` volume'ünde.
- **Yanıt formatı:** `{"success": true, "data": ...}` veya `{"success": false, "error": "<kararlı_snake_case_kod>"}`. `error` bir kod'dur; arayüz `errors.<kod>` anahtarıyla TR/EN metne çevirir. İstisna: `/health*` ve CSV uçları zarfsızdır. İç hata istemciye değil loga gider (`RespondInternal`).
- **Hata kontrolü** açıkça yapılır (`if err != nil`). Çeviri anahtarları TR ve EN'de birlikte eklenir.
- `.env`, `JWT_SECRET`, yönetici şifreleri ve host PIN'leri commit edilmez.

## Komutlar (iskele kurulunca geçerli olacak)
- DB: `docker compose up -d`
- API: `cd backend && go run ./cmd/api`
- Frontend: `npm --prefix frontend run dev`
- Testler: `cd backend && go test ./...`; `npm --prefix frontend test`; `npm --prefix frontend run test:e2e`
- Seed: `cp backend/.env.example backend/.env` (JWT_SECRET ve SEED_ADMIN_PASSWORD yerel değerlerle doldurulur; dosya git'te değildir), sonra `cd backend && go run ./cmd/seed`. API ve seed `backend/.env` dosyasını okur; gerçek ortam değişkenleri dosyadan üstündür.

## Çalışma düzeni: alt ajanlar ve model seçimi
- Bağımsız işler **paralel alt ajanlarla** yürütülür. Aynı dosyaya iki ajan yazmaz; her ajanın dosya sahipliği prompt'ta belirtilir. Ajan raporu kanıt değildir: sonucu (diff, test çıktısı) kendin doğrularsın.
- Model seçimi iş zorluğuna göre:
  - **opus:** mimari, durum makinesi, eşzamanlılık, güvenlik, şartname yazımı, zor hata ayıklama.
  - **sonnet:** standart uygulama, ekranlar, testler, dokümantasyon, kod inceleme.
  - **haiku:** mekanik ve küçük işler (dosya taşıma, boilerplate, liste/çeviri doldurma, DEVLOG girdisi).
- **Kural:** karmaşık işler (mimari, durum makinesi, eşzamanlılık/yük testi, güvenlik incelemesi, zor hata ayıklama, çok dosyalı tasarım kararları) **her zaman `model: "opus"` ile alt ajana verilir** veya opus ile yürütülür; bu işler sonnet/haiku'ya düşürülmez. Emin değilsen opus seç.
- Yalnızca Claude kullanılır. `antigravity` ve genel `ecc` eklentileri bu projede kapalıdır (`.claude/settings.json`); gerekli skill/agent/komutlar `.claude/` altında projeye özeldir.
- MCP: `.mcp.json` içinde `context7` (güncel kütüphane dokümanı). Tarayıcıda doğrulama için uygulamanın yerleşik tarayıcısı kullanılır.

## Skill'ler (ilgili işe başlamadan önce `Skill` ile çağır)
- **Frontend bileşen/sayfa:** `react-patterns`, `frontend-patterns`; görsel/UX için `design-taste-frontend`, `frontend-design-direction`, `design-system`
- **Form, modal, klavye/odak:** `frontend-a11y`, `accessibility`
- **Render/performans:** `react-performance`; **build/proxy:** `vite-patterns`
- **Frontend testleri:** `react-testing`, `e2e-testing`; canlı doğrulama `browser-qa`
- **Backend (Go):** `golang-patterns`, `backend-patterns`, `error-handling`, `api-design`, `golang-testing`
- **Şema/sorgu/index:** `postgres-patterns`, `database-migrations`
- **Güvenlik yüzeyleri (auth, yükleme, PIN, kod girişi):** `security-review`
- **Yeni özellik/bug fix:** `tdd-workflow`; **büyük değişiklik sonrası:** `verification-loop`
- **Docker/dağıtım:** `docker-patterns`, `deployment-patterns`
- **Çeviri anahtarları:** `i18n-sync`
- **Commit/PR/branch:** `git-workflow`
- **Buton/akış bug avı:** `click-path-audit`; **yeni kütüphane eklemeden önce:** `search-first`
