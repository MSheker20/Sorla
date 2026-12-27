# Sorla — Geliştirme Yol Haritası (Roadmap)

> Referans: [CLAUDE.md](./CLAUDE.md), [docs/PROJECT_CONTEXT.md](./docs/PROJECT_CONTEXT.md) (teknik şartname, kısaca PC; bölümlere başlıkla atıf yapılır; "Açık Sorular" S-tablosu karar kaynağıdır), [docs/CODING_RULES.md](./docs/CODING_RULES.md), [docs/DESIGN.md](./docs/DESIGN.md), [docs/DEPLOY.md](./docs/DEPLOY.md).
> İlerledikçe kutucukları `[x]` yap. Her fazın sonunda **Kabul kriterleri** sağlanmadan sonraki faza geçme (Faz 3 ve Faz 4, bağımlılıkları izin verdiği ölçüde Faz 2 ile örtüşebilir; bkz. bağımlılık satırları).
> Durum (2026-12-05): **Faz 0, 1, 3 ve 4 tamamlandı; Faz 2'nin bir kabul kriteri Faz 4.5'e devredildi.** Sıradaki: **Faz 4.5 — Yeniden tasarım** (P1–P6 ve kabul kriterleri bitti; küçük kısayol/uç artığı kaldı). Sıradaki: **Faz 5 — Dağıtım**. İlk sürüm = Faz 1–5 (Faz 4.5 dahil); Faz 6 sonrasıdır (PC başlığıyla aynı).
> Model önerileri CLAUDE.md "Çalışma düzeni" bölümüne göredir: **opus** mimari/eşzamanlılık/güvenlik, **sonnet** standart uygulama/ekran/test/doküman, **haiku** mekanik işler.

```mermaid
flowchart LR
    F0["Faz 0: Doküman + iskele"] --> F1["Faz 1: Dikey dilim"]
    F1 --> F2["Faz 2: Yönetici + stüdyo + çok etap"]
    F2 --> F3["Faz 3: Tema + geçişler"]
    F2 --> F4["Faz 4: i18n + a11y + performans"]
    F3 --> F4
    F4 --> F45["Faz 4.5: Yeniden tasarım (Quiz/Oyun, açık giriş)"]
    F45 --> F5["Faz 5: Dağıtım + yedek + izleme"]
    F5 --> F6["Faz 6: Eklentiler (sonrası)"]
```

---

## Paralel çalışma ve dosya sahipliği (tüm fazlar için kural)

- Aynı dosyaya iki ajan yazmaz. Her iş paketinin sahibi olduğu klasör/dosyalar aşağıda yazılıdır; paket dışına çıkan değişiklik, sahip ajanın işi bitince ayrı bir adım olarak yapılır.
- Ortak sözleşme dosyaları (API/SSE tipleri, `src/index.css` tokenları, çeviri JSON'ları) **tek sahiplidir**; diğer paketler yalnızca ekleme isteği iletir. Çeviri anahtarları TR ve EN'de birlikte eklenir.
- Ajan raporu kanıt değildir: diff ve test çıktısı ana oturumda doğrulanır.
- **Test kapsamı eşiği:** `go test -cover` ile backend `internal/services` paketi ≥ %80, frontend (Vitest) ≥ %70 satır kapsamı; eşik altı PR kabul edilmez. Kapsam, kritik yollarda (sızıntı, süre, durum makinesi) sayıdan çok davranış testiyle sağlanır.
- Genel kısaltma: **BE** = `backend/`, **FE** = `frontend/`, **OPS** = kök dizindeki Docker/compose/CI/dağıtım dosyaları.

---

## Faz 0 — Dokümantasyon ve İskele

**Kapsam:** Şartname ve kuralların yazılması; çalışan ama boş bir iskelenin kurulması (kod yok, davranış yok). Sürümlerin kayıt sunucularından yeniden doğrulanması.

**Yapılacaklar**
- [x] `docs/PROJECT_CONTEXT.md`, `docs/CODING_RULES.md`, `docs/DESIGN.md`, `docs/DEVLOG.md`, `docs/BACKLOG.md` yazıldı ve CLAUDE.md'deki bağlantılarla uyumlu
- [x] `git init`, `.gitignore` (`.env`, `uploads/`, `node_modules/`, `dist/`, yedekler), `.env.example`
- [x] `go.work` + `backend/` iskelesi: `cmd/{api,seed}`, `internal/{config,controllers,middleware,models,realtime,repository,services}`, `pkg/`; `GET /health`, `GET /health/ready`, `GET /api/v1/version`
- [x] `frontend/` iskelesi: Vite 8 + React 19.3 + TS + Tailwind v4 + React Router + TanStack Query + i18next; tokenlar yalnızca `src/index.css`'te (TypeScript 6.0.3, bkz. sürüm doğrulaması)
- [x] `docker-compose.yml`: `db` (postgres:19-alpine, healthcheck, kalıcı volume) ve `test-db` (tmpfs, profile `test`)
- [x] Sürüm doğrulaması: Go, Gin, GORM, pgx, Vite, TypeScript (7.x uyumu, bkz. Açık Kararlar), `postgres:19-alpine` etiketinin varlığı ve `PGDATA`/veri dizini yolunun doğrulanması (DEPLOY.md compose notu) — Doğrulandı (2026-12-01): `postgres:19-alpine` var, `PGDATA=/var/lib/postgresql/19/docker`, volume `/var/lib/postgresql`. **TypeScript 7.0.2 → 6.0.3'e düşüldü:** `typescript-eslint` 8.74.0 peer aralığı `<6.1.0` (TS 7 ile ESLint çöküyor); proje `tsc -b` ile TS 7.0.2'de de derleniyor. Takip: typescript-eslint#10940.

**Kabul kriterleri**
- [x] `docker compose up -d` + `go run ./cmd/api` → `GET /health` 200 (canlılık) ve `GET /health/ready` 200 (veritabanı hazır)
- [x] `npm --prefix frontend run dev` boş bir sayfa açar; `npm --prefix frontend run build` ve `go build ./...` temiz
- [x] `.env` Git'e girmiyor (`git status` ile doğrulandı); `.env.example` yalnızca yer tutucu içeriyor
- [x] CLAUDE.md'deki "Komutlar" bölümü birebir çalışıyor

**Bağımlılık:** yok. **Tahmini risk:** düşük (TypeScript 7 / Vite 8 uyumsuzluğu çıkarsa 6.x'e düşülür; karar DEVLOG'a yazılır).

**İş paketleri**
| Paket | Dosya sahipliği | Model |
|---|---|---|
| A. Backend iskelesi | `backend/**`, `go.work` | sonnet |
| B. Frontend iskelesi | `frontend/**` (i18n boş JSON dahil) | sonnet |
| C. Compose + env + gitignore | `docker-compose.yml`, `.env.example`, `.gitignore` | haiku |
| D. Dokümanlar | `docs/*.md`, `ROADMAP.md` | opus (şartname), sonnet (diğerleri) |

---

## Faz 1 — Çalışan Dikey Dilim

> Faz 4.5 bu fazdaki `Competition`/`Stage`/`Team` modellerini Quiz/Oyun modeliyle, `DisplayKey`'i display biletiyle ve `/host/:competitionId` adresini `/host/:gameId` ile değiştirir. Aşağıdaki işaretli maddeler bu fazda yapılanı kaydeder; güncel sözleşme PC'dedir.

**Kapsam:** Tek etaplı, n gruplu bir oyunun uçtan uca çalışması. Yönetici kimliği yok (geliştirme seed'i ve geçici host PIN'i ile). Durum makinesi (PC "Oyun Durum Makinesi" durumları: lobby/question_shown/answering/paused/locked/revealed/scoreboard/stage_results/finished/aborted), display/host/play ekranları, SSE, cevap sızıntısı ve süre testleri; şartnamenin oyun içi iş paketlerinin tamamı (host eylemleri, cevap override, puan düzeltme/geri alma, eşitlik kararı).

**Yapılacaklar**
- [x] Modeller (PC adlarıyla): Competition, Theme/ThemeAsset, Stage, Team (arayüzde "grup"), StageTeam, Question, Option, MediaAsset, GameSession, SessionQuestion, Answer, ScoreEvent (değişmez log), HostSession, PlayerDevice, DisplayKey, SessionTransition; çok dilli metinler baştan JSONB `LocalizedText`; `AutoMigrate`
- [x] Durum makinesi (sunucuda, tek yerde): geçersiz önceki durumdan geçiş 409 `invalid_transition`, çift gönderim `request_id` ile idempotent, `from_version` ile iyimser kilit (`version_conflict`); oda modeli: DB satır kilidi (`SELECT … FOR UPDATE` oturum, `FOR SHARE` cevap) + oturum başına zamanlayıcı haritası *(servis katmanı; HTTP/SSE bağlama sonraki parçalarda)*
- [x] Host eylemleri (`POST /host/game/:sid/actions/:action`): `create_session`, `show_question`, `start_timer`, `pause`, `resume`, `add_time`, `close`, `reopen`, `reveal`, `show_scoreboard`, `skip`, `void_question`, `rekey`, `set_locale`, `set_players_enabled`, `end_stage`, `reopen_stage`, `finalize` (+ `tie_resolution`), `abort`; `system_deadline` sistem eylemi
- [x] Host cevap girişi/override/silme (`/host/game/:sid/answers`), manuel puan (`score-adjustments`), puan olayı geri alma (`reverse`); puan olayları değişmez log
- [x] Play uçları: `POST /play/join` (grup kodu, `/play#c=<kod>`), cevap gönderme (tek cevap/grup/soru, ilk cevap kesin: ikinci gönderim 409 `already_answered`; pencere = `deadline + ANSWER_GRACE_MS`, dışı reddedilir), cihaz iptali (`DELETE /play/session`)
- [x] Grup kodu ve cihazlar: kod üretimi (8 karakter Crockford, `ABCD-EFGH`), `rotate-code`, cihaz listesi/iptali (admin, host), grup kodu/QR kartı çıktısı (yazdırılabilir; QR kütüphanesi `search-first` ile seçilir)
- [x] DisplayKey üretme/iptal (`/display#k=<anahtar>`; admin ve host ucu), `revoked` olayı
- [x] Display ucu: yalnızca halka açık durum (soru metni, şıklar, süre, skor tablosu); doğru cevap `reveal` öncesinde yok
- [x] SSE hub (bellek içi, tek replica): yalnız `changed {"v":n}` ve `revoked` olayları; rol bazlı gizleme durum ucu DTO'sunda (display/play/host); 150 ms birleştirme, 20 sn ping, 10 dk akış ömrü
- [x] Süre: sunucu zaman damgasıyla geri sayım; istemci yalnızca gösterir
- [x] Puan: doğru cevap = sabit puan; puan kuralı arayüzü (interface) ilk günden var, tek uygulama `fixed@1`
- [x] Sistem uçları: `GET /health` (canlılık, DB'siz, zarfsız), `GET /health/ready` (DB), `GET /api/v1/version`
- [x] FE: `/display#k=<anahtar>`, `/host/:competitionId`, `/play#c=<kod>` ekranları (işlevsel, cilasız); `fetch` + `ReadableStream` ile SSE bağlantısı ve yeniden bağlanma (EventSource değil)
- [x] `cmd/seed`: demo yarışma, 2–20 grup parametresi, örnek sorular (idempotent). Kural: demo veri üretimde reddedilir; ilk yönetici oluşturma (`SEED_ADMIN_EMAIL` + `SEED_ADMIN_PASSWORD`) üretimde de izinlidir
- [x] Testler: durum makinesi birim testleri; **cevap sızıntısı entegrasyon testi** (play/display yanıtları, SSE olayları, log çıktısı reveal öncesi doğru cevabı içermez); **süre testleri** (pencere dışı reddi, istemci saatinden bağımsızlık); eşzamanlı cevap yarışı; Playwright: bir oyun akışı (display + host + 3 play)

**Kabul kriterleri**
- [x] 3 grupla tek etaplı 3 soruluk oyun host'tan sonuna kadar oynanır; skor tablosu display'de doğru
- [x] Reveal öncesi hiçbir play/display yanıtında, SSE olayında (olaylar yalnız `changed`/`revoked`; rol bazlı durum ucu DTO'su sızdırmaz) veya logda doğru cevap yok (entegrasyon testi geçer, `-race` ile)
- [x] Süre dolduktan sonra gelen cevap reddedilir; istemci saati oynatılsa da sonuç değişmez
- [x] Aynı gruptan çift gönderim tek kayıt bırakır; host'un çift tıklaması durumu iki kez ilerletmez
- [x] Kapsam eşikleri (backend services ≥ %80, frontend ≥ %70) sağlanır; `go test ./... -race`, Vitest ve Playwright geçer; `docker compose up -d` + seed ile 10 dakikada ayağa kalkar

**Bağımlılık:** Faz 0. **Tahmini risk:** **yüksek** (durum makinesi, eşzamanlılık, SSE rol ayrımı, sızıntı yüzeyi). Şartname netleşmeden uygulamaya geçilmez.

**İş paketleri**
| Paket | Dosya sahipliği | Model |
|---|---|---|
| A. Modeller + durum makinesi + servis | `backend/internal/{models,services}/game*`, `internal/repository/` | opus |
| B. SSE hub ve olay sözleşmesi | `backend/internal/realtime/**`, `docs/PROJECT_CONTEXT.md` "Gerçek Zamanlı Katman (SSE)" bölümü (yalnızca ekleme) | opus |
| C. HTTP uçları ve middleware (rol/PIN geçici; tüm host/play/display/sistem uçları) | `backend/internal/{controllers,middleware}/**`, `cmd/api` | sonnet |
| D. Sızıntı + süre + yarış testleri | `backend/**/*_test.go` (entegrasyon), `docker-compose.yml` `test-db` | opus |
| E. Seed | `backend/cmd/seed/**` | haiku |
| F. Display ekranı | `frontend/src/features/display/**` | sonnet |
| G. Host ekranı | `frontend/src/features/host/**` | sonnet |
| H. Play ekranı | `frontend/src/features/play/**` | sonnet |
| I. API/SSE istemci katmanı (ortak) | `frontend/src/api/**`, `src/lib/sse.ts` | sonnet |
| J. E2E | `frontend/e2e/**` | sonnet |

(F–H, I tamamlandıktan sonra paralel başlar; tek sahip I'dır.)

---

## Faz 2 — Yönetici Kimliği, Stüdyo, Çok Etaplı İlerleme

> Faz 4.5 bu fazın şu parçalarını yeni modelle değiştirir: host PIN'i, çoklu yönetici ve `/admin/users`, yarışma yaşam döngüsü, clone/prova, display anahtarı. Aşağıdaki işaretli maddeler bu fazda yapılanı kaydeder; güncel sözleşme PC'dedir.

**Kapsam:** Yönetici hesabı (e-posta + şifre, JWT), host PIN'i, yetki katmanları; içerik stüdyosu (yarışma/etap/grup/soru CRUD, soru CSV içe aktarma); yarışma yaşam döngüsü ve dışa aktarma; etaplar arası geçiş kuralları. Tek kiracı: tüm yöneticiler tüm yarışmaları görür ve düzenler (K1).

**Yapılacaklar**
- [x] Auth: giriş (`POST /auth/login`, bcrypt, JWT 12 saat; claim'ler `sub,tv,iat,exp`, rol claim'i yok), roller `admin`/`host`/`player` (+ `display` istemci türü) ve her ucun gereken kimliği açıkça istemesi (`TestEveryRouteDeclaresAuth`); host PIN'i ile host oturumu (6–8 hane, 5 hatada 15 dk kilit, 423)
- [x] Yönetici hesapları: **açık kayıt yok**; ilk yönetici `cmd/seed` ile, diğerleri `POST /admin/users` (liste/silme, `last_admin` ve `cannot_delete_self` kuralları); şifre değiştirme (`PUT /me/password`), tüm oturumları iptal (`POST /me/sessions/revoke-all`, `tv` artar)
- [x] Stüdyo CRUD: yarışma, etap, grup (2–20), soru cümlesi (≤280) + isteğe bağlı metin/pasaj `passage` (şiir, paragraf; ≤600, satır sonları korunur) + şıklar (≤140; çoktan seçmeli, tek doğru şık; tip yapısı genişletilebilir), sıralama (sürükle-bırak veya yukarı/aşağı); içerik tablolarında sert silme + 409 _(medya yükleme ve kaydedilmemiş değişiklik uyarısı sonraya kaldı)_
- [x] Yarışma yaşam döngüsü: readiness (`GET /competitions/:id/readiness`), `ready` / `draft` / `finish` / `archive` / `unarchive`, silmede `confirm_title`, açık oturumu `abort` (admin, `confirm: "ABORT"`)
- [x] Yarışma kopyalama / prova: `POST /api/v1/competitions/:id/clone` (ad "… (prova)"; kopyada oturum/cevap/puan yoktur, soru-etap-grup-tema kopyalanır); kopya yarışma silme akışıyla silinir
- [x] Cevap modu: `players` | `host` | `both` (yarışma/etap/soru bazında, alt düzey üst düzeyi ezer); host oyuncu girişini `set_players_enabled` ile kapatabilir
- [x] Soru CSV içe aktarma (**xlsx desteği yok**, yalnızca CSV): önizleme, satır bazlı hata raporu, hiçbir şey yarım yazılmaz (tek transaction); örnek şablon indirilir. Yarışma JSON içe aktarma ilk sürümde yok (S12)
- [x] Çok etaplı ilerleme: etap bitince geçiş kuralı (ilk X grup; puan taşıma açık/kapalı) → sonraki etabın grupları belirlenir (`finalize`), host onayıyla; `reopen_stage`; `StageTeam` yönetimi, `withdraw`
- [x] Dışa aktarma (ilk sürümde; Faz 6'ya ertelenmez): `GET /competitions/:id/results`, `results.csv`, `sessions/:id/answers.csv`, `sessions/:id/score-events.csv`, `export.json`; CSV formül enjeksiyonu koruması ve UTF-8 BOM, saatler Europe/Istanbul
- [x] Testler: rol matrisi (her uç gereken rolü ister), CSV içe aktarma (bozuk dosya, aşırı büyük, formül/CSV enjeksiyonu), **CSV dışa aktarma formül enjeksiyonu**, geçiş kuralı birim testleri (beraberlik dahil), clone (oturum/cevap/puan kopyalanmaz), yaşam döngüsü durum geçişleri

**Kabul kriterleri**
- [ ] _Faz 4.5'e devredildi:_ tek yönetici sıfırdan quiz kurar, CSV ile 20 soru yükler ve hazır gruplarla çok etaplı (2 etap, 4 grup → ilk 2 grup finale) bir oyunu baştan sona oynatır (Faz 4.5 kabul kriteri 1)
- [x] Tokensız veya yanlış rolde her uç 401/403 verir (otomatik rol matrisi testi)
- [x] Beraberlik (`tie_resolution`), etapta tüm grupların elenmesi, puan taşıma kapalı/açık senaryoları testlidir
- [x] Bozuk içe aktarma dosyası hiçbir kayıt bırakmaz ve satır numaralı hata döner
- [x] Host PIN'i yanlış girilince oran sınırı/kilit devreye girer (5 hatada 15 dk, 423)
- [x] `results.csv`, `answers.csv`, `score-events.csv` ve `export.json` indirilir; `=`/`+`/`-`/`@` ile başlayan hücreler `'` önekiyle kaçırılır (test)
- [x] Prova kopyası alınır, kopyada oturum/cevap/puan yoktur ve kopya silinebilir

**Bağımlılık:** Faz 1. **Tahmini risk:** orta-yüksek (kimlik/güvenlik yüzeyi, geçiş kuralı kenar durumları, dosya ayrıştırma).

**İş paketleri**
| Paket | Dosya sahipliği | Model |
|---|---|---|
| A. Auth + roller + PIN + admin kullanıcı yönetimi | `backend/internal/{services/auth*,middleware/auth*,controllers/auth*}` | opus |
| B. Stüdyo CRUD API | `backend/internal/{controllers,services,repository}/studio*` | sonnet |
| C. İçe aktarma (yalnız CSV) | `backend/internal/services/import*`, `backend/pkg/importer/**` | sonnet |
| C2. Dışa aktarma + clone + yaşam döngüsü | `backend/internal/{services,controllers}/{export,clone,lifecycle}*` | sonnet |
| D. Etap geçiş kuralları | `backend/internal/services/advance*` | opus |
| E. Stüdyo arayüzü | `frontend/src/features/studio/**` | sonnet |
| F. Giriş/PIN/kullanıcı yönetimi ekranları | `frontend/src/features/auth/**` | sonnet |
| G. Rol matrisi ve içe aktarma testleri | `backend/**/*_test.go` (bu paketlere ait), `frontend/e2e/studio*` | sonnet |

---

## Faz 3 — Tema Sistemi ve Geçiş Ekranları

**Kapsam:** Yeniden kullanılabilir tema (logo, renk, yazı tipi, ses/medya), medya kütüphanesi ve etaplar/sorular arası geçiş ekranları. Dosya yükleme güvenliği burada kurulur.

**Yapılacaklar**
- [x] Tema modeli: yeniden kullanılabilir `Theme` (+ `ThemeAsset`), yarışma `theme_id` ile seçer; altı hex anahtar (`background, surface, text, primary, on_primary, accent`); sunucu doğrulaması, kontrast sağlanmazsa 400 `theme_contrast_too_low` (sunucuda otomatik düzeltme yok; DESIGN.md'deki "öneri düzelt" yalnızca stüdyo istemcisinde düğmedir)
- [x] CSS değişkenleri çalışma zamanında `index.css` tokenlarının üzerine yazar (durum yanıtındaki `theme` nesnesinden); bileşenlerde sabit renk yok
- [x] Yazı tipi: PC'deki yerleşik yazı tipi anahtarları (kendi barındırılan, harici CDN yok) + yüklenen yazı tipi dosyası seçeneği (yalnızca `woff2`, ≤ 2 MiB)
- [x] Yükleme (`pkg/mediaproc`, tek uç `POST /api/v1/media`): görsel (JPEG/PNG/WebP, ≤ 5 MiB; yeniden kodlama, metadata atılır), ses (MP3/OGG/WAV/M4A, ≤ 10 MiB; yalnızca bayt imzası + boyut, süre/LUFS denetimi yok), yazı tipi; **SVG logo reddedilir (415)**; rastgele dosya adı, yol gezinmesi engeli, `/uploads` volume'ü; gövde sınırı yalnızca bu rotada 12 MiB (nginx ile uyumlu), diğer gövdeler 64 KiB
- [x] Medya sunumu: medya `web` (nginx) tarafından `/uploads/<2 hex>/<rastgele ad>` altında sunulur (`nosniff`, sabit `Content-Type`, CSP `sandbox`, `immutable`, `autoindex off`; Range desteği nginx'te); kimliksiz erişilir, güvenlik tahmin edilemez adlardan gelir; medya preload yoktur (gelecek soru URL'si sızar, bilinen sınırlama)
- [x] Medya kütüphanesi: liste/etiket/silme (`media_in_use` 409 + `usage_count`), başlangıçta çalışan yetim dosya temizliği (diskte kaydı olmayan dosyalar)
- [x] Geçiş ekranları: etap girişi/logo ekranı ve yarışma finali istemci türetmesidir (yeni sunucu durumu yok; `scoreboard`/`stage_results` ve `finished` görünümleri); etap sonu skor tablosu, elenen/geçen gruplar, soru arası (display'de; host kontrollü); hareket azaltma tercihine saygı
- [x] Ses çalma yalnızca display istemcisinde: tarayıcı otomatik çalma kısıtı için display açılışında tam ekran **'Başlat' katmanı** (host "sesi aç" adımı yok); play ve host ses indirmez/çalmaz, durum yanıtlarında ses URL'si yoktur (K4)
- [x] Testler: yükleme güvenliği (yanlış uzantı/içerik, yol gezinmesi `../`, aşırı büyük, çift uzantı, SVG yüklemenin 415 ile reddi), tema anahtar/hex doğrulaması, kontrast hesabı birim testi (400), medya silme/yetim temizliği

**Kabul kriterleri**
- [x] Yönetici bir tema oluşturur (logo, altı renk, yazı tipi) ve yarışmaya atar; display/host/play yeniden derleme olmadan temayı uygular; aynı tema birden çok yarışmada kullanılabilir
- [x] `.php`/`.html` gibi uzantı veya sahte içerik ve SVG yükleme reddedilir; `../` içeren ad yazma dizininden çıkamaz (test)
- [x] Soruya ve şıklara ses eklenir; display'de 'Başlat' katmanından sonra çalar; play ve host ses indirmez
- [x] Geçiş ekranları host kontrolüyle ilerler; hareket azaltma açıkken animasyon yok _(hareket azaltma yalnız birim testiyle doğrulandı, tarayıcıda emülasyonla denenmedi)_
- [x] Düşük kontrastlı tema kaydı sunucuda 400 `theme_contrast_too_low` verir; stüdyo arayüzü önceden uyarır

**Bağımlılık:** Faz 2 (stüdyo ve yarışma modeli). Dosya yükleme güvenliği için `security-review` skill'i zorunlu. **Tahmini risk:** orta-yüksek (yükleme yüzeyi, ses otomatik çalma, tema kontrastı).

**İş paketleri**
| Paket | Dosya sahipliği | Model |
|---|---|---|
| A. Yükleme servisi + doğrulama (`pkg/mediaproc`) + medya kütüphanesi | `backend/pkg/mediaproc/**`, `backend/internal/controllers/media*` | opus |
| B. Tema modeli/API | `backend/internal/{models,services,controllers}/theme*` | sonnet |
| C. Tema uygulama katmanı | `frontend/src/theme/**`, `src/index.css` (yalnızca ortak token ekleme, tek sahip) | sonnet |
| D. Tema/medya stüdyo ekranları | `frontend/src/features/studio/theme*`, `studio/media*` | sonnet |
| E. Geçiş ekranları + display 'Başlat' katmanı/ses | `frontend/src/features/display/transitions/**`, `host/` geçiş kontrolleri | sonnet |
| F. Yükleme güvenlik testleri | `backend/pkg/mediaproc/*_test.go` | opus |

---

## Faz 4 — i18n Tamamlama, Erişilebilirlik, Performans

**Kapsam:** TR/EN arayüz tamamlanır, içerik dili (soru/şık/yarışma adı çok dilli) desteklenir, erişilebilirlik ve performans hedefleri sağlanır.

**Yapılacaklar**
- [x] Arayüz çevirileri TR ve EN eksiksiz; `i18n-sync` ile anahtar eşitliği denetimi (CI adımı); tarayıcı dili algılama + elle seçim (kalıcı tercih)
- [x] İçerik dili: soru/şık/etap/yarışma metinleri dil başına girilir (JSONB `LocalizedText`, model Faz 1'den beri); eksik dilde varsayılan dile düşme; display dili host tarafından `set_locale` ile seçilir, play ekranı `?lang=` ile kendi dilini seçer; i18n anahtarları `snake_case`, dosyalar `locales/{tr,en}/<ns>.json`
- [x] Tarih/sayı biçimi yerel ayara göre; çoğul kuralları (`i18next` plural)
- [x] Erişilebilirlik (WCAG 2.2 AA; ekran okuyucuyla elle deneme bekliyor): klavye ile tüm host akışı, odak yönetimi, `aria-live` ile süre/skor duyuruları (aşırı konuşmayan), kontrast, hedef boyutu, `prefers-reduced-motion`; play ekranı ekran okuyucuyla kullanılabilir
- [x] Display için büyük ekran okunabilirliği (uzaktan okuma yazı boyutları, 16:9 ve 4:3), tam ekran modu
- [x] Performans: SSE yeniden bağlanma (bağlanınca tam durum çekme; `Last-Event-ID` okunmaz; 45 sn sessizlikte yeniden kurma, üstel geri çekilme), 20 grup × yüksek olay hızında hub yükü, play ekranı düşük bant genişliğinde (JS bütçesi, rota bazlı kod bölme, gzip yalnızca statik dosyalara)
- [x] Yük testi: 20 grup + 1 display + 1 host aynı anda; cevap gönderim gecikmesi ölçümü (p95)
- [x] Testler: eksik çeviri anahtarı, axe-core, klavye akışı, yeniden bağlanma, Lighthouse bütçesi (CI'da main push'unda)

**Kabul kriterleri**
- [x] TR/EN anahtar sayıları eşit; eksik anahtarda test başarısız olur
- [x] Tarayıcı dili Türkçe/İngilizce olan cihazlar doğru dilde açılır; diğer dillerde varsayılan dil
- [x] axe taramasında ciddi/kritik ihlal yok (display, host, play, stüdyo) — kapsanan durumlar DEVLOG'da
- [x] Host akışı yalnızca klavyeyle tamamlanabilir
- [x] 20 grup eşzamanlı cevap gönderiminde p95 < 300 ms (yerel Docker, ölçüm DEVLOG'da), SSE kopup bağlanınca durum doğru toparlanır
- [x] Play ana JS paketi sıkıştırılmış < 150 KB (hedef; sapma DEVLOG'da gerekçelendirilir)

**Bağımlılık:** Faz 2 (içerik modeli), Faz 3 (tema/geçiş ekranları çevrilecek). **Tahmini risk:** orta (içerik dili modeli JSONB `LocalizedText` olarak karara bağlandı ve Faz 1 şemasında vardır; bu fazda yalnızca arayüz/doğrulama tamamlanır; bkz. Açık Kararlar).

**İş paketleri**
| Paket | Dosya sahipliği | Model |
|---|---|---|
| A. Çeviri doldurma (TR/EN) | `frontend/src/locales/**` | haiku (mekanik), sonnet (gözden geçirme) |
| B. İçerik dili modeli + API | `backend/internal/{models,services}/i18n*`, stüdyo alanları | opus |
| C. İçerik dili stüdyo arayüzü | `frontend/src/features/studio/i18n*` | sonnet |
| D. Erişilebilirlik denetimi ve düzeltmeler | `frontend/src/**` (bileşen başına sahip belirlenir, tek seferde bir özellik klasörü) | sonnet |
| E. Yük testi ve SSE sağlamlaştırma | `backend/internal/realtime/**`, `backend/test/load/**` | opus |
| F. axe/Lighthouse/klavye e2e | `frontend/e2e/a11y*` | sonnet |

---

## Faz 4.5 — Yeniden Tasarım (Quiz/Oyun, Açık Giriş, Çift Kumanda)

**Kapsam:** [docs/REDESIGN.md](./docs/REDESIGN.md) kararları (K1–K5) ve P1–P6 adımları. İçerik (**Quiz**) ile canlı oynatma (**Oyun**) ayrılır; oyun açılınca sorular anlık kopyalanır. İki katılım modu: **açık giriş** (6 haneli oyun PIN'i/QR + grup adı, tek etap) ve **hazır gruplar** (basılı kod, isteğe bağlı çok etap). Tek yönetici hesabı; host PIN'i, clone/prova, display anahtarı ve yönetici kullanıcı yönetimi kaldırılır. Host bilgisayar ve telefonda aynı anda; "Ekranı aç" anahtarsız. Play'de soru/şık metni yoktur (yalnız harf + renk + şekil düğmeleri). Üretimde veri olmadığı için veri göçü yoktur (PC S31); geliştirme seed'i yeni modele yeniden yazılır. Faz 5, bu fazın kabul kriterleri sağlanmadan başlamaz.

**Yapılacaklar**
- [x] **P1 — Şartname:** PC (Quiz/Game varlıkları ve anlık kopya, iki mod, tek yönetici, host oturumu/telefon eşleştirme/display bileti, oyun PIN'i kaba kuvvet koruması, K5 sızıntı kuralları ve L1–L9 + L2b testleri, API ve S28–S40) ve DESIGN.md (stüdyo kabuğu ve Kahoot tarzı editör, tema galerisi, şık kimlikleri, display QR/görsel kutusu, host telefon düzeni ve çakışma notu, play harf düğmeleri, tek klavye haritası) güncellendi; ana oturumda doğrulanıp commit edilir
- [x] **P2 — Backend:** `Quiz` + `Game` (+ `GameStage`, `GameTeam`, `GameQuestion`, `GameOption`) modelleri; `POST /quizzes/:id/games` tek transaction (kilit sırası quiz → game → stage → session; anlık kopya, ilk oturum `lobby`, host token); açık giriş (`/play/pin`, `/play/join` PIN + grup adı, ad benzersizliği, 20 grup sınırı, host grup çıkarma); oyun PIN'i üretimi ve IP başına hız sınırı/kilit; `AccessTicket` (display 5 dk, host_pair 2 dk; tek kullanım, hash) + `DisplaySession`; `HostSession.origin`, oyun başına ≤ 3 host oturumu, `host_devices`/`display_connected`; `applied: false` + `last_transition`; tek yönetici (`users_single_row` indeksi, `cmd/seed -reset-admin-password`). Ölü kod silinir: host PIN'i, `HostPINAttempt`, `/admin/users`, clone, yarışma yaşam döngüsü, `DisplayKey`. `PlayState` soru tipinde metin/görsel alanı tanımsız (derleme zamanı koruması)
- [x] **P3 — Stüdyo:** sol menü kabuğu (Quizler, Temalar, Hesap), quiz kartları, "Oyna" diyaloğu (mod seçimi, grup seçimi, etap planı, hazırlık sorunları), soru editörü (soru şeridi sürükle-bırak, otomatik kayıt, satır içi görsel/ses yükleme; mevcut `MediaUploader` yeniden kullanılır; 2026-12-12: tek sütunlu sade düzen, ayar düğme grubu ve canlı display önizlemesi — PR #26, DESIGN §5.4), hazır gruplar ve grup kartı, oyun geçmişi ve sonuçlar. `AdminsPage` silinir
- [x] **P4 — Host:** `/host/:gameId` duyarlı arayüz (bilgisayar + telefon), "Ekranı aç" (eşzamanlı `window.open` + display bileti, engellenince bağlantı/kopyala), "Telefonu bağla" QR diyaloğu ve `/host/pair`, bağlı kumanda/ekran göstergeleri ve çıkarma, çakışmada bilgi notu (hata ekranı yok), açık giriş lobisinde grup listesi ve "Çıkar", tüm ekranlarda `?` ile açılan tek kısayol haritası
- [x] **P4 kalanı:** host "Eylemler ▾" menüsü (etap grupları, gerekçeyle çekme, oyundan çıkarma), host kısayolları `D`, `M`, `Z`, `1–9`/`A–F`, `Delete`; stüdyo `N`, `P`, `/`, Alt+Q/T/H
- [ ] **Faz 4.5 artığı (Faz 5'i engellemez):** haritadaki host tuşları `P`, `O`, `X`, `E`, `G`, `F`, `+` bağlı değil ve `T` haritadan farklı (+10 sn); stüdyo kartlarında ok/Enter gezintisi; host'a hazır grup listesi ve kalan soru listesi veren uç yok (sonradan grup ekleme ve "Soru seç" bu yüzden yok)
- [x] **P5 — Tema ve display:** tema galerisi (hazır şablonlar S1–S3 ve K4–K6'yı birim testle geçer) + birkaç ayar + "Gelişmiş"; display lobisinde sabit 20 rem QR kartı (≤ %30 genişlik, ≤ %45 yükseklik) ve açık girişte PIN, lobi dışında PIN çipi; soru görseli sabit kutuda (`object-fit: contain`, ≤ %40 yükseklik); şık etiketlerinde harf + renk + şekil; play'de harf düğmeleri, PIN → grup adı ve kod akışları, "Ekrana bakın"
- [x] **P6 — Uçtan uca doğrulama:** iki mod için e2e, sızıntı testleri, hız sınırı testleri, çift kumanda testi; ardından Faz 5
- [x] Testler: L1–L9 ve L2b (play yanıt ve SSE gövdelerinde soru/şık metni yok; doğru cevap `revealed` öncesi play/display'e gitmez), anlık kopya (oyun açıldıktan sonra quiz düzenlemesi oyunu değiştirmez), PIN benzersizliği ve oyun bitince PIN'in boşalması, bilet tek kullanımı ve ömrü, `version_conflict`/`applied: false` iki kumanda yarışı (E8), tek yönetici kısıtı, rol matrisi (`TestEveryRouteDeclaresAuth`) yeni uçlarla
- [x] Dokümanlar: CLAUDE.md "Karar özeti" ve "Kritik kurallar" yeni modele göre güncellenir (host PIN'i, çoklu yönetici, prova = clone, "Yarışma → etaplar" ifadeleri); DEVLOG girdisi

**Kabul kriterleri**
- [x] **Hazır gruplar:** tek yönetici sıfırdan quiz kurar, CSV ile 20 soru yükler, 4 hazır grup ve 2 etaplı plan (ilk 2 grup finale) ile oyunu açar ve baştan sona oynatır (e2e)
- [x] **Açık giriş:** oyuncular display QR'ı ya da PIN ile girip grup adı yazar; aynı ad ikinci kez reddedilir (`team_name_taken`); host lobide bir grubu çıkarır; oyun tek etapta biter; oyun bitince PIN geçersizdir (e2e)
- [x] **Sızıntı:** L1–L9 ve L2b yeşil; play hiçbir yanıtta, SSE olayında ya da logda soru/şık metni almaz; doğru cevap `reveal` öncesi play/display'e gitmez
- [x] **PIN koruması:** IP başına dakikada 60 istek sınırı ve 10 dakikada 50 hatalı denemede 10 dakika kilit testle doğrulanır (429); sistem genelinde dakikada 300 hatalı deneme üstü uyarı logu yazılır; PIN `crypto/rand` ile üretilir
- [x] **Çift kumanda:** bilgisayar ve eşleşmiş telefon aynı oyunu aynı anda yönetir; aynı eylem iki cihazdan gelince ikincisi hata ekranı değil "Zaten yapıldı" notu görür; eşleştirme QR'ı tek kullanımlıktır ve 2 dk sonra geçersizdir; bir cihaz diğerini çıkarabilir
- [x] **Ekranı aç:** host "Ekranı aç" (W) ile display'i anahtar girmeden ikinci pencerede açar; display penceresinin `sessionStorage`'ında host token'ı kalmaz; bilet ikinci kez kullanılamaz
- [x] **Display düzeni:** lobide QR kartı 1080p ve 4K'da aynı oranda (≤ %30 genişlik, ≤ %45 yükseklik); dikey, yatay ve çok küçük görsel sabit kutuda taşmadan gösterilir (Playwright ekran görüntüsü)
- [x] **Klavye:** her ekranda `?` aynı haritayı açar; stüdyo → host → display → stüdyo geçişleri yalnız klavyeyle yapılır
- [x] **Tek yönetici:** ikinci yönetici oluşturulamaz (veritabanı kısıtı + uç yok); `cmd/seed -reset-admin-password` şifreyi sıfırlar
- [x] TR/EN anahtar eşitliği, axe (ciddi/kritik ihlal yok) ve Faz 4 performans bütçeleri yeni ekranlarda korunur

**Bağımlılık:** Faz 4. P2 → (P3, P4, P5 paralel) → P6. **Tahmini risk:** yüksek (şema yeniden kurulumu, sızıntı yüzeyinin yeniden doğrulanması, açık giriş kaba kuvvet yüzeyi, iki kumanda eşzamanlılığı).

**İş paketleri**
| Paket | Dosya sahipliği | Model |
|---|---|---|
| A. Şartname (P1) | `docs/PROJECT_CONTEXT.md`, `docs/DESIGN.md`, `ROADMAP.md` | opus |
| B. Modeller, oyun açılışı ve anlık kopya | `backend/internal/{models,repository}/**`, `backend/internal/services/{game,quiz}*` | opus |
| C. Açık giriş, PIN, hız sınırı, biletler, host oturumları | `backend/internal/services/{auth,join,ticket,host_session}*`, `backend/internal/middleware/**`, `backend/pkg/tokens/**` | opus |
| D. HTTP uçları, DTO'lar, ölü kod temizliği | `backend/internal/{controllers,dto}/**`, `backend/cmd/**` | sonnet (sızıntı DTO'ları opus incelemesiyle) |
| E. Stüdyo (P3) | `frontend/src/features/studio/**` | sonnet |
| F. Host (P4) | `frontend/src/features/host/**` | sonnet |
| G. Display + play + tema (P5) | `frontend/src/features/{display,play,theme}/**` | sonnet |
| H. Ortak API/SSE tipleri ve çeviriler (tek sahip) | `frontend/src/api/**`, `frontend/src/locales/**` | sonnet |
| I. E2E ve sızıntı/hız sınırı testleri (P6) | `frontend/e2e/**`, `backend/**/*_test.go` (B–D'ye ait olmayanlar) | sonnet; sızıntı ve eşzamanlılık testleri opus |

---

## Faz 5 — Dağıtım, Yedekleme, İzleme, Prova

**Kapsam:** ilkbyte VPS üzerinde `docker compose` ile canlıya alma, `https://sorla.msheker.dev`, yedek/geri yükleme, izleme ve etkinlik öncesi **prova** (prova = aynı quiz'le oynanan normal bir oyun, PC S24). Ayrıntılı kurulum: [docs/DEPLOY.md](./docs/DEPLOY.md).

**Yapılacaklar**
- [x] Üretim imajları: `backend/Dockerfile` (çok aşamalı, distroless/nonroot, Go 1.27.5), `frontend/Dockerfile` (Node 26 LTS alpine derleme + `nginx-unprivileged:1.31-alpine`), `nginx.conf.template` (gerçek SSE yolları, gzip yalnızca statik, `^/api/v1/media$` için 12m gövde sınırı, `/uploads` sunumu, dev uçları 404, PC güvenlik başlıkları)
- [x] Üretim `docker-compose.prod.yml`: db + api + web, healthcheck, volume'ler (`pgdata`, `uploads`; `web` uploads'u salt okunur bağlar), kaynak sınırları; yerelde gerçek imajlarla denendi (2026-12-06)
- [x] TLS/reverse proxy kararı uygulanır (DEPLOY.md karar noktaları); DNS `sorla.msheker.dev` — karar: ortak edge Caddy (`ops/edge`, AlterF1 ile aynı sunucu); sunucuda kurulu (2026-12-11 doğrulandı)
- [x] Yedekleme: `pg_dump` zamanlaması, `uploads` yedeği, sunucu dışına kopya, **geri yükleme testi** — `ops/backup.sh`/`restore.sh` yazıldı, her yedek geçici konteynere geri yüklenip denenir (`verify-backup.sh`) ve şifreli olarak R2'ye kopyalanır (2026-12-18, canlıda; DEPLOY §10.3)
- [ ] İzleme: disk/bellek uyarısı kaldı. Biten: dış sağlık ve gece yedeği uyarısı (`monitor.yml`, 2026-12-27; DEPLOY §12), log döndürme (`json-file` max-size), API slog JSON
- [x] **Sürümlü migration:** ilk üretim dağıtımından **önce** mevcut şemadan baseline migration üretilir, AutoMigrate üretimde kapatılır — `internal/models/migrations/0001_baseline.sql` + `models.MigrateSQL`, eşdeğerlik testi `TestMigrateSQLMatchesAutoMigrate` (2026-12-06)
- [ ] **Prova:** etkinlikten önce aynı quiz gerçek ekipmanla (projeksiyon, okul ağı, telefonlar) normal bir oyun olarak oynanır; prova oyunu sonra silinir ya da geçmişte kalır (PC S24). Kopyalama, `is_rehearsal`, tek tıkla sıfırlama, bot istemci ve özel prova oturumu yoktur; puan günlüğü değişmezliği korunur
- [x] **Seed kuralı:** demo veri üretimde reddedilir; ilk yönetici oluşturma (`SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD`) izinlidir; üretimde `docker compose run --entrypoint /app/seed api` (DEPLOY §6)
- [ ] Sürüm yükseltme ve geri alma prosedürü denenir (imaj etiketi + şema geri uyumluluğu)
- [ ] Etkinlik günü kontrol listesi (DEPLOY.md) bir prova günüyle doğrulanır

**Kabul kriterleri**
- [x] `https://sorla.msheker.dev` HTTPS ile açılır; `/health` ve `/health/ready` 200; `/api/v1/version` beklenen commit; HTTP → HTTPS yönlenir
- [ ] `/api/v1/dev/*` dışarıdan 404 (üretimde rota kayıtlı değil, nginx ayrıca keser); `docker compose ps` içinde yalnızca web portu dışarıya açık (db ve api değil)
- [ ] Akış 10 dakikada sunucu tarafından kapanır ve istemci ≥ 3 yeniden bağlanma turunda sağlıklı kalır (durum doğru, ping 20 sn, proxy zaman aşımı kaynaklı kopma yok); gzip `text/event-stream`'e uygulanmaz
- [x] Yedekten **ayrı bir ortamda** geri yükleme yapıldı; satır sayıları eşleşti; uploads açıldı (2026-12-18, R2 kopyasından)
- [ ] Bir imaj yükseltmesi ve bir geri alma, canlı veriyi bozmadan denendi
- [ ] Prova: üretimde bir quiz 20 grupla (Faz 4 yük testi aracı) açık giriş modunda baştan sona oynandı; prova oyunu silindi ve aynı quiz'in sonraki oyununda önceki oyunun oturum/cevap/puanı görünmüyor

**Bağımlılık:** Faz 4.5 (en azından Faz 2 sonrası erken staging mümkün; ilkbyte ayrıntıları bilinmediği için Faz 2 sırasında bir ön kurulum denemesi önerilir). **Tahmini risk:** orta (ilkbyte ortamı bilinmiyor: root erişimi, Docker kurulumu, port/güvenlik duvarı, IPv6, yedek depolama; bkz. DEPLOY.md karar noktaları).

**İş paketleri**
| Paket | Dosya sahipliği | Model |
|---|---|---|
| A. Dockerfile'lar + nginx | `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf.template`, `.dockerignore` | sonnet |
| B. Compose prod + env | `docker-compose.prod.yml`, `.env.example` | sonnet |
| C. Yedek/geri yükleme betikleri | `ops/*.sh`, `ops/edge/**`, `.github/workflows/deploy.yml` | sonnet |
| D. Prova doğrulaması (normal oyun + silme, e2e) | `frontend/e2e/rehearsal*` | sonnet |
| E. Baseline migration ve AutoMigrate kapatma | `backend/internal/models/migrations/**`, `migrate_sql.go` | opus |
| F. Dağıtım dokümanı güncelleme | `docs/DEPLOY.md` | sonnet |

---

## Faz 5.5 — Yarışma (etap sistemi quiz'den ayrılır)

**Kapsam:** `docs/COMPETITIONS.md` (Y1–Y10). Quiz'den açılan oyun hızlı oyundur (açık giriş, tek tur); hazır gruplar ve çok etaplı eleme yeni **Yarışma** içeriğine taşınır. Eşitlik çözümü ayrı iş: `docs/TIEBREAK.md`.

**İşler**
- [x] A: yarışma şeması (0009), CRUD ve etap uçları
- [x] B: grupların taşınması (0010 + veri göçü), yarışma oyunu açılışı, quiz sadeleşmesi, sahiplik/medya/tema denetimleri
- [x] C: stüdyo Yarışmalar menüsü ve düzenleyicisi; quiz "Oyna" sadeleşmesi; çeviriler; e2e
- [ ] D: eşitlik (TIEBREAK.md), ayrı PR; şartname PC §6.6 ve bağlı bölümler
  - [x] D0: şartname ve karar notu
  - [x] D1: şema (0012: `game_questions.stage_id` NULL + havuz kısmi UNIQUE, `session_questions.tiebreak_team_ids`); yarışma oyunu açılışında havuz kopyası; medya/kullanım denetimleri havuzu kapsar
  - [x] D2: sıralama (eşitlik olayları toplamdan ayrı, 3. anahtar), `start_tiebreak`, tur içi geçiş kısıtları, `skip`→`stage_results`, `reopen_stage` 409 `tiebreak_started`, cevap kabulünde `not_in_tiebreak`; state DTO'ları (`tie`, `tiebreak_team_ids`, `results.tiebreak`, `tiebreak_points`); CSV/JSON sonuç sütunu
  - [x] D3: sızıntı testleri (L1 `tie`, L3 havuz, L3b, L6)
  - [x] D4: host eşitlik paneli ve tur akışı, display "Eşitlik turu N", play izleyici ekranı, stüdyoda yarışma Genel'de eşitlik quiz'i seçimi; çeviriler, sürüm notu, e2e

**Kabul kriterleri**
- [x] Mevcut hazır gruplar ve kart kodları göçten sonra çalışır (göç testi)
- [x] Cevap sızıntısı testleri yarışmadan açılan oyunda da geçer
- [x] Bir yarışma iki etapla uçtan uca oynanır (e2e `full-flow`)

---

## Faz 5.6 — Keşfet (hesaplar arası paylaşım, görev ve paketler)

**Kapsam:** `docs/EXPLORE.md` (X1–X45; PC S54–S72). Hesaplar quizlerini herkese açar, başkaları önizler, dener ve kopyalar. Yanında moderatör görevi, hesap paketleri, bildirme ve kaldırma, stüdyo bildirimleri (zil). Adımlar main'e tek tek birleşmez; Keşfet bütün olarak yayınlanır (S67).

**İşler**
- [ ] 1: görev, paket, sınırlar, hesap adı ve hesap bildirimleri (sunucu)
- [ ] 2: Yönetim ve Hesap ekranları, bildirim zili
- [ ] 3: paylaşma, liste, önizleme, cevaplar (sunucu)
- [ ] 4: kopyalama ve Keşfet demosu (sunucu)
- [ ] 5: bildirme, kaldırma ve kilit, tamamen silme (sunucu)
- [ ] 6: stüdyo ekranları (Keşfet menüsü, paylaşma, bildirme, kaldırılanlar)
- [ ] 7: e2e, arayüz denetimi, yardım, sürüm notu

**Kabul kriterleri**
- [ ] Paylaşılmayan hiçbir içerik başka hesaba, moderatöre ya da site sahibine görünmez (kiracı ve izin listesi testleri)
- [ ] Önizleme doğru cevap taşımaz; hiçbir Keşfet yanıtında e-posta, quiz sahibine giden hiçbir yanıtta bildirenin kimliği, hiçbir bildirimde işlemi yapanın kimliği yoktur
- [ ] Mevcut hesaplar Standart, mevcut quizler özel olur; kimse hak kaybetmez (dolu veritabanı migration testi)
- [ ] Paylaş → bul → dene → kopyala → oyna → bildir → kaldır akışı uçtan uca geçer (e2e)

---

## Faz 6 — Sonrası: Puan Kuralı Eklentileri, Yeni Soru Tipleri

**Kapsam:** Çekirdek bitmiş ve canlıda kararlıyken eklenecekler. Her biri ayrı küçük sürüm; ayrı kabul kriterleri.

**Aday işler**
- [ ] Puan kuralı eklentileri (mevcut eklenti arayüzüyle): eksi puan (yanlış cevap), hız bonusu (sunucu zamanına göre), **çift puan joker**; **puan olayları değişmez log** kuralı korunur
- [ ] Yeni soru tipleri: doğru/yanlış, eşleştirme, sıralama, sayısal tahmin, görselde nokta; tip yapısı şema ve arayüzde genişletilebilir
- [ ] Sonuç dışa aktarma Excel/PDF biçimleri, katılım sertifikası (CSV ve JSON dışa aktarma ilk sürümde, Faz 2)
- [ ] Quiz şablonları ve quiz/oyun geçmişinde arama; quiz JSON içe aktarma (S12; ilk sürümde yok)
- [ ] Birden çok API replika gerekirse PostgreSQL LISTEN/NOTIFY ile SSE (şu an tek replika kısıtı)
- [ ] Turnuva/bracket görünümü, sponsor ekranları (canlı seyirci ekranı ilk sürümde yok: S22)

**Kabul kriterleri (her iş için)**
- [ ] Yeni kural/tip mevcut oyunları bozmaz (geri uyumluluk testi)
- [ ] Cevap sızıntısı ve süre testleri yeni tip için de eklenir
- [ ] TR/EN çeviriler ve erişilebilirlik denetimi geçer

**Bağımlılık:** Faz 5. **Tahmini risk:** değişken; puan kuralları düşük-orta, yeni soru tipleri orta (sızıntı yüzeyi büyür).

**İş paketleri:** her aday iş için ayrı paket; kuralı yazan opus (eşzamanlılık/zaman), ekran ve test sonnet, çeviri haiku.

---

## Açık Kararlar

| Konu | Seçenekler | Öneri / karar zamanı |
|---|---|---|
| **Sürümlü migration'a ne zaman geçilir** | GORM `AutoMigrate` vs `golang-migrate`/goose | **Karar verildi (PC S23):** Faz 1–4'te AutoMigrate; **ilk üretim dağıtımından önce** mevcut şemadan baseline sürümlü migration'a geçilir ve üretimde AutoMigrate kapatılır. Tetikleyiciler: (a) ilk üretim dağıtımı, (b) sütun silme/yeniden adlandırma ihtiyacı, (c) iki ortamda şema farkı. Açık kalan: araç seçimi (`search-first`) |
| **TypeScript 7 uyumu** | TS 7.x (yerel derleyici) vs 6.x | Faz 0'da denenir: `tsc`/Vite/Vitest/Playwright/ESLint-typescript ve `typescript-eslint` uyumu doğrulanır. Uyumsuzlukta 6.x'e sabitlenir; karar DEVLOG'a yazılır, Faz 4'te tekrar denenir |
| **AutoMigrate riski** | Sessiz şema kayması, `NOT NULL`/unique eklerken mevcut veride hata, sütun silmez, eşzamanlı başlatmada yarış | Tek replika ve başlangıçta çalıştırma; her şema değişikliğinden önce yedek; `CHECK`/kısıtlar için elle SQL gerekebilir. Yukarıdaki geçiş kararıyla ilk üretim dağıtımından önce sona erer |
| **TLS / reverse proxy seçimi** | (1) host'ta Caddy (otomatik Let's Encrypt) → konteynerdeki nginx; (2) host nginx + certbot; (3) konteyner içi proxy (Caddy/Traefik konteyneri) + TLS; (4) CDN/proxy önde (Cloudflare turuncu bulut) | ilkbyte sunucu ayrıntılarına (80/443 serbest mi, root erişimi, mevcut servisler) bağlı; Faz 2 sırasında ön kurulumla netleşir. Ayrıntılı karşılaştırma [docs/DEPLOY.md](./docs/DEPLOY.md) |
| **İçerik dili veri modeli** | — | **KARARLI:** JSONB `LocalizedText` (`{"tr": "...", "en": "..."}`); Faz 1 şemasında baştan vardır (PC "Çok dilli içerik modeli") |
| **Host yetkisi ve oyun PIN'i** | — | **KARARLI (Faz 4.5):** host PIN'i yoktur; host oturumu admin girişinden ya da tek kullanımlık telefon eşleştirme biletinden türetilir (PC "Host oturumu, telefon eşleştirme ve display biletleri"). Oyun PIN'i 6 hane, `crypto/rand`, açık oyunlar arasında benzersiz; IP başına hız sınırı ve kilit (PC "Grup kodu ve oyun PIN'i", "Hız sınırlama") |
| **SSE yeniden bağlanma** | — | **KARARLI:** bağlanınca tam durum çekme; `Last-Event-ID` okunmaz, olay geçmişi tutulmaz (PC "Yeniden bağlanma ve kaçırılan olaylar"). Faz 4'te yük ölçümü yalnızca eşikleri ayarlar |
| **Kesinleşmiş etabı yeniden açma (S06)** | PC varsayılanı: hayır | **Üretim öncesi gözden geçirilecek** açık karar; varsayılan korunur |
| **Eşitlik bozucu (S08/S09)** | Puan → doğru sayısı → eşitlik turu puanı → host kararı; hız bozucu değil | S09 karar (2026-12-14, TIEBREAK.md); S08 açık, varsayılan korunur |
| **Seed ikilisi distroless imajda** | ikinci ikili / ayrı imaj / api alt komutu | Açık; DEPLOY.md Bölüm 14; `api -healthcheck` bayrağı ile birlikte karara bağlanır (ikisi de PC'ye işlenmedi) |
| **Çok replika** | Tek replika vs LISTEN/NOTIFY | Tek replika (CLAUDE.md); yalnızca Faz 6'da ihtiyaç doğarsa |
| **Yük sınırı ve oran sınırlama** | Proxy düzeyi (`limit_req`) vs uygulama düzeyi | Giriş, grup kodu ve oyun PIN'i için uygulama düzeyi (Faz 2, Faz 4.5; PC "Hız sınırlama"); Faz 5'te proxy düzeyi genel sınır |
| ~~Yedek hedefi~~ | **Karara bağlandı (2026-12-18):** Cloudflare R2, şifreli (`rclone crypt`) | DEPLOY §10.3 |
