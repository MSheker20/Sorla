# Sorla — Claude Code Notları

Sorla: okullar ve topluluklar için, canlı sunulan çok gruplu çoktan seçmeli bilgi yarışması platformu (Kahoot tarzı). Dört ekran birlikte çalışır: **studio** (içerik), **display** (projeksiyon), **host** (sunucu/yönetmen; PC ve telefon), **play** (grup cevap ekranı). İçerik, tema ve logolar yönetici tarafından düzenlenir.

Yeniden tasarım kararları (K1–K5) ve adımlar: `docs/REDESIGN.md`.

Kaynak dokümanlar (**tamamını okuma**; işe gereken bölümü başlıkla bul, `grep -n "^#"` ile, sonra yalnız o aralığı oku):
- `docs/PROJECT_CONTEXT.md` — teknik şartname (~1500 satır): §3 veri modeli, §4 durum makinesi, §5 sızıntı, §7 SSE, §8 API, §9 güvenlik, sonda S-tablosu
- `docs/DESIGN.md` — görsel kimlik ve ekranlar (~1200 satır): tokenlar, ekran başına bölüm
- `docs/CODING_RULES.md` — kodlama kuralları (Go, React/TS, SQL, test, git)
- `ROADMAP.md` — faz durumu; yalnız etkin fazın bölümü
- `docs/DEVLOG.md` — yalnız son girdiler (`head`)
- Kod yönelimi için önce `graphify-out/GRAPH_REPORT.md` / `graphify query`; geniş dosya taraması son çare.

## Yığın (sürümler 2026-11-30'da kayıt sunucularından doğrulandı; kurarken tekrar doğrula)
- **Backend:** Go 1.27.5, Gin 1.12, GORM 1.31 + `gorm.io/driver/postgres` 1.6, pgx 5.13, golang-jwt 5.4, `log/slog`. `backend/` altında, kökte `go.work`. Yapı CovertGift ile aynı: `cmd/{api,seed}`, `internal/{config,controllers,middleware,models,realtime,repository,services}`, `pkg/`.
- **Veritabanı:** PostgreSQL 19 (`postgres:19-alpine`).
- **Frontend:** `frontend/` — Vite 8, React 19.3, TypeScript (7.x; uyumsuzlukta 6.x), Tailwind v4, shadcn tarzı bileşenler, TanStack Query 5, React Router 8, i18next 27 + react-i18next 18 + browser-languagedetector, motion 14, Vitest 5, Playwright 1.65. Tasarım tokenları yalnızca `src/index.css` içinde; bileşenlerde sabit renk yazılmaz.
- **Gerçek zamanlı:** SSE (hafif olaylar; ayrıntı şartnamede). Hub bellek içi, API tek replica.
- **Dağıtım:** ilkbyte VPS, `docker compose` (db + api + web/nginx), adres `https://sorla.msheker.dev`. Node imajı 26 LTS alpine, nginx-unprivileged 1.31-alpine.
- **Diller:** TR ve EN. Site tarayıcı/sistem dilinde açılır; soru içeriği de çok dilli girilebilir.

## Karar özeti
- **Quiz ≠ Oyun.** Quiz içeriktir (sorular, medya, tema, varsayılanlar, opsiyonel hazır gruplar); hiç bitmez, her zaman düzenlenir. Her "Oyna" yeni bir **oyun** (`Game`) açar; sorular oyuna **anlık kopya** olarak dondurulur. Oturum, cevap, puan ve sonuçlar oyuna aittir.
- Katılım modu oyun açılırken seçilir: **açık giriş** (`open`: oyun PIN'i/QR + grup adı, tek tur) veya **hazır gruplar** (`teams`: grup kartı kodu/QR; opsiyonel çok etaplı eleme, etap başına ilk X grup ve puan taşıma ayarı). Grup sayısı: açık girişte 2–100, hazır gruplarda etap başına 2–40 (oyun ve yarışma başına 40). Grup kimliği (renk, şekil, dolgu) üçlüsüyle benzersizdir.
- Soru tipi şimdilik **çoktan seçmeli**; soruya ve şıklara **ses** eklenebilir. Tip yapısı genişletilebilir tutulur.
- Puanlama: doğru cevap = sabit puan. Puan kuralları eklenti arayüzüyle yazılır (eksi puan, hız bonusu sonra).
- Cevap modu (quiz/etap/soru bazında): `players` | `host` | `both`. Yarışmacı ekranını yönetici kapatabilir. Opsiyonel; varsayılanı yönetici belirler.
- Kimlik: **birden çok hesap** (okul/kulüp/kurum/kişi; hesap = tek giriş, e-posta + şifre, JWT). İçerik hesaba özeldir (`owner_id`); istisnalar ortak sistem temaları ve sahibinin **Keşfet**'te herkese açtığı quizlerdir (S54, `docs/EXPLORE.md`). Plan ve kararlar `docs/ACCOUNTS.md` (S42). Host PIN'i yoktur: host oturumu oyunu açan admin isteğiyle ya da host ekranındaki tek kullanımlık eşleştirme QR'ı (telefon) ile açılır; PC ve telefon aynı anda host olabilir, çakışmayı `from_version` çözer. Stüdyo oturumu girişte istenirse cihazda açık kalır (30 gün, `HttpOnly` çerez; S73). Display, host'un "Ekranı aç" ile ürettiği tek kullanımlık biletle anahtar girmeden açılır. Yarışmacılar hesapsız girer.
- Görsel kimlik **özgün** olacak. TV yarışması klişelerinden (lacivert/altın, altıgen şıklar, spot ışığı) kaçınılır. Yön `docs/DESIGN.md`'de.
- Şema değişiklikleri geliştirmede GORM `AutoMigrate` (CovertGift gibi). İlk üretim dağıtımından önce baseline sürümlü migration'a geçilir (ROADMAP).
- Görev (`users.duty`: üye, moderatör; site sahibi `is_platform_owner`) ile paket (`users.plan`: sınırlar) ayrıdır (S57, S58). Paket sayıları kodda tek yerde sabittir.
- Açık kayıt yoktur; hesapları yalnız site sahibi (`users.is_platform_owner`) stüdyodaki "Yönetim" panelinden ya da `cmd/seed account …` ile açar/dondurur. Kişi şifresini tek kullanımlık bağlantıyla belirler, sonra stüdyodan değiştirir (S50).
- Grup cevabı ilk gönderimde kesindir (değiştirilemez). Pencere dışı cevap reddedilir; sunucu küçük bir tolerans (`ANSWER_GRACE_MS`, varsayılan 250) uygular.
- Ses yalnızca display ekranında çalar; play ve host ses indirmez.
- Prova = normal bir oyun; kopyalama (`clone`) ve ayrı prova modu yoktur. Tek istisna öğrenme amaçlı canlı demodur (S52): `is_demo` quiz'le açılan gerçek oyun, listelerde görünmez, bitince silinir.
- Play ekranında soru ve şık metni yoktur; yalnız harf + renk + şekil düğmeleri (A/B/C/D…).
- Açık sorular ve her birinin varsayılanı `docs/PROJECT_CONTEXT.md` sonundaki S-tablosundadır. Dokümanlar çelişirse şartname (`PROJECT_CONTEXT.md`) kazanır.

## Kritik kurallar
- **Cevap sızıntısı yasağı (Anti-Spoiler karşılığı):** Doğru cevap, host "cevabı aç" demeden `play` ve `display` istemcilerine hiçbir yanıtta, SSE olayında veya log çıktısında gönderilmez. `play` ise hiçbir durumda soru/şık metni ya da soru medyası almaz. Sunucuda yapılır, arayüzde gizlemekle yetinilmez. Entegrasyon testiyle korunur (L2b dahil).
- **Süre sunucu saatine göre:** Geri sayım ve cevap kabul penceresi sunucu zaman damgalarıyla belirlenir; istemci saati hiçbir karara girmez. Pencere dışı cevap reddedilir.
- **Oyun durumu tek yerde:** Durum makinesi sunucudadır; geçişler yalnızca host uçlarından, geçerli önceki durumla yapılır. Çift gönderim ve yarış durumları idempotent ele alınır.
- **Yetki katmanları:** `admin` (yönetici JWT) > `host` (oyun başına host token) > `player` (grup token'ı); `display` salt okunur istemcidir. Her uç gereken rolü açıkça ister; oyun kontrol uçları admin JWT kabul etmez. Moderatör ve site sahibi, `admin` kimliğine eklenen görevlerdir.
- **Bilet, PIN ve kodlar** URL'nin `#` parçasında taşınır, tek kullanımlık biletler hash'lenerek saklanır; PIN/kod/bilet uçlarında hız sınırı vardır.
- **Puan olayları değişmez log'dur:** Puan düzeltme ve geri alma yeni olay ekler; satır silinmez/güncellenmez.
- **Dosya yükleme:** ses/görsel/logo için tür, boyut ve içerik doğrulaması, rastgele dosya adı, yol gezinmesi engeli. Yüklemeler `/uploads` volume'ünde.
- **Yanıt formatı:** `{"success": true, "data": ...}` veya `{"success": false, "error": "<kararlı_snake_case_kod>"}`. `error` bir kod'dur; arayüz `errors.<kod>` anahtarıyla TR/EN metne çevirir. İstisna: `/health*` ve dosya indirme uçları (`.xlsx`, `.zip`) zarfsızdır. İç hata istemciye değil loga gider (`RespondInternal`).
- **Hata kontrolü** açıkça yapılır (`if err != nil`). Çeviri anahtarları TR ve EN'de birlikte eklenir.
- **Sürüm notu PR'dan önce:** kullanıcının fark edeceği her değişiklik, PR açılmadan önce `frontend/release-notes/<kısa-konu>.json` içine TR+EN madde olarak yazılır (biçim ve kurallar `docs/CODING_RULES.md` §9). Numara yazılmaz; `VERSION` ve `changelog.ts`'e dokunulmaz. Ajan da bu işi yapıyorsa notu o yazar; iç değişiklikler (refactor, test, CI, doküman) yazılmaz.
- **Yayın:** `main`'e birleştirmek siteyi değiştirmez; yalnız sürüm PR'ı (`release/next`) birleşince yayınlanır (`docs/DEPLOY.md` §11). Onu birleştirmek kullanıcının kararıdır.
- `.env`, `JWT_SECRET`, yönetici şifresi, biletler ve token'lar commit edilmez.

## Komutlar (iskele kurulunca geçerli olacak)
- DB: `docker compose up -d`
- API: `cd backend && go run ./cmd/api`
- Frontend: `npm --prefix frontend run dev`
- Testler: `cd backend && go test ./...`; `npm --prefix frontend test`; `npm --prefix frontend run test:e2e`
- Seed: `cp backend/.env.example backend/.env` (JWT_SECRET ve SEED_ADMIN_PASSWORD yerel değerlerle doldurulur; dosya git'te değildir), sonra `cd backend && go run ./cmd/seed`. API ve seed `backend/.env` dosyasını okur; gerçek ortam değişkenleri dosyadan üstündür.

## Çalışma düzeni: token bütçesi, alt ajanlar ve model seçimi
Token'ın çoğu alt ajanlara ve yeniden yazılan işe gider (bkz. 2026-12-05 ölçümü: Sorla'da harcamanın %65'i alt ajan). Varsayılan, işi **ana oturumda** yapmaktır; bağlam orada zaten önbellektedir.
- **Alt ajan yalnızca şu durumlarda:** (a) ana bağlamı şişirecek kadar büyük ve kendi içinde kapanan bir iş (ör. bir fazın backend'i, toplu test taşıma), (b) kullanıcı açıkça istediğinde. Tek ekran, birkaç dosyalık düzeltme, doküman/çeviri güncellemesi, commit, doğrulama → ana oturumda.
- **Sıralı çalış.** Paralel ajan yalnızca kullanıcı isterse; aynı dosyaya iki ajan yazmaz, dosya sahipliği prompt'ta yazılır.
- **Dar brief:** ajana yalnız gereken şartname bölümlerini (§ numarasıyla) ve dokunacağı dosya/paket listesini ver; "tüm dokümanları oku" deme. Bitiş ölçütünü tek komutla yaz (ör. `go test ./... -race`).
- **Ajan raporu kanıt değildir:** sonucu (diff özeti, test çıktısı) bir kez kendin doğrula; dosyaları baştan okuma.
- **Durum yoklama yok:** arka plandaki ajanı sorulmadıkça kontrol etme; bitince tek mesajla raporla. Kullanıcı sorarsa `git status`/`go build` gibi ucuz kontrollerle cevapla.
- **Yarıda kalmaya karşı:** büyük işi derlenebilir ara adımlara böl ve her adım yeşilken WIP commit'i öner; yarım ağaç devralınırsa yeni ajana "yapılan/kalan" listesini ver.
- **Uzun oturum:** faz/adım sınırında `/compact` ya da yeni oturum öner; uzun bağlam her mesajı pahalılaştırır.
- **Model seçimi** (ana oturumda ya da ajanda):
  - **opus:** mimari, durum makinesi, eşzamanlılık, güvenlik, şartname yazımı, zor hata ayıklama. Bu işler sonnet/haiku'ya düşürülmez; emin değilsen opus.
  - **sonnet:** standart uygulama, ekranlar, testler, dokümantasyon, kod inceleme.
  - **haiku:** mekanik ve küçük işler (dosya taşıma, boilerplate, liste/çeviri doldurma, DEVLOG girdisi).
- **Pahalı araçlar:** `graphify --update` dokümanlar değiştiyse anlam çıkarma ajanları açar; yalnız istenince çalıştır. agy/dış denetim, prototip tuvali gibi işler önce kapsamıyla onaylatılır.
- Yalnızca Claude kullanılır. `antigravity` ve genel `ecc` eklentileri bu projede kapalıdır (`.claude/settings.json`); gerekli skill/agent/komutlar `.claude/` altında projeye özeldir.
- MCP: `.mcp.json` içinde `context7` (güncel kütüphane dokümanı), `motion` (animasyon dokümanı ve skill'leri) ve `chrome-devtools` (kare hızı/performans izi; CrUX ve kullanım istatistiği kapalı). Tarayıcıda doğrulama için uygulamanın yerleşik tarayıcısı kullanılır.

## Skill'ler (yalnız işin gerçekten ihtiyaç duyduğu 1–2 tanesini çağır; küçük düzeltmede çağırma, aynı oturumda tekrar yükleme)
- **Frontend bileşen/sayfa:** `react-patterns`, `frontend-patterns`; görsel/UX için `design-taste-frontend`, `frontend-design-direction`, `design-system`
- **Yeni tema stiline tasarım yönü seçerken** (tema başına bir kez, kod yazmadan önce): `frontend-design` (eklenti). `docs/DESIGN.md` ve onaylı prototip ondan üstündür; aynı işte `frontend-design-direction` ile birlikte yüklenmez
- **Animasyon ve geçiş yazarken/düzeltirken:** `motion` (`/motion`; `motion` MCP'sini kullanır). Ücretli Motion+ isteyenler çağrılmaz: `css-spring` üreteci, `performance-audit`, `motion-reviewer` ajanı
- **Form, modal, klavye/odak:** `frontend-a11y`, `accessibility`
- **Render/performans:** `react-performance`; animasyonda takılma/kare hızı ölçümü `chrome-devtools` MCP (`performance_start_trace`); sıradan ekran doğrulaması yerleşik tarayıcıda kalır; **build/proxy:** `vite-patterns`
- **Frontend testleri:** `react-testing`, `e2e-testing`; canlı doğrulama `browser-qa`
- **Ekran bitince, PR'dan önce arayüz kural denetimi** (`dosya:satır` bulguları): `web-design-guidelines`
- **Backend (Go):** `golang-patterns`, `backend-patterns`, `error-handling`, `api-design`, `golang-testing`
- **Şema/sorgu/index:** `postgres-patterns`, `database-migrations`
- **Güvenlik yüzeyleri (auth, yükleme, oyun PIN'i, kod girişi, biletler):** `security-review`
- **Yeni özellik/bug fix:** `tdd-workflow`; **büyük değişiklik sonrası:** `verification-loop`
- **Docker/dağıtım:** `docker-patterns`, `deployment-patterns`
- **Çeviri anahtarları:** `i18n-sync`
- **Commit/PR/branch:** `git-workflow`
- **Buton/akış bug avı:** `click-path-audit`; **yeni kütüphane eklemeden önce:** `search-first`
