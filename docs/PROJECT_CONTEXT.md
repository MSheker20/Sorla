# PROJE TEKNİK ŞARTNAMESİ: Sorla

> Bu belge Sorla'nın teknik sözleşmesidir: varlıklar, oyun durum makinesi, cevap sızıntısı kuralları, puanlama, SSE ve REST sözleşmesi, güvenlik ve kenar durum kararları. `CLAUDE.md`'deki yığın, karar özeti ve kritik kurallarla çelişen bir ifade bulunursa `CLAUDE.md` geçerlidir ve bu belge düzeltilir.
> Kodlama kuralları `docs/CODING_RULES.md`, görsel kimlik `docs/DESIGN.md`, faz planı `ROADMAP.md`, dağıtım `docs/DEPLOY.md` içindedir; burada tekrarlanmaz.
> Bu belgedeki "ilk sürüm" ifadesi ilk yayınlanabilir sürümü, yani ROADMAP'teki Faz 1–5'in toplamını anlatır; "Faz N" ifadesi yalnızca ROADMAP fazlarını gösterir. İlk sürüm dışı bırakılan konular açıkça "sonra" diye işaretlidir. Kararlar ve hâlâ açık sorular **§12 Kararlar ve Açık Sorular** tablosundadır; durumu "Varsayılan" ya da "Açık" olan bir konuya dokunan kod varsayılan davranışı uygular ve `// AÇIK SORU: Sxx` yorumu taşır.

---

## 1. Proje Özeti ve Roller

**Sorla**, okullar ve topluluklar için canlı sunulan, çok gruplu, çoktan seçmeli bir bilgi yarışması platformudur. Bir yarışma etaplardan oluşur; her etapta 2–20 grup (teknik adı `Team`) aynı anda aynı soruları cevaplar. Etap sonunda ayarlanan kurala göre ilk X grup sonraki etaba geçer, puanlar isteğe bağlı olarak taşınır.

### 1.1 Roller

| Rol | Kimlik | Nasıl elde edilir | Yetki |
|---|---|---|---|
| `admin` | Yönetici hesabı (e-posta + şifre) | `POST /auth/login` → JWT | Tüm içerik (yarışma, etap, grup, soru, medya, tema), host PIN'i belirleme, host/display/player oturumlarını iptal etme, sonuç dışa aktarma. Oyun kontrol uçlarını doğrudan **çağıramaz** (bkz. S01); host olmak için PIN girer. |
| `host` | Yarışma başına host oturumu | `POST /host/sessions` (yarışma kimliği + PIN) → opak host token | Bir yarışmanın oyununu yönetir: oturum açma, soru gösterme, süre, kapatma, cevabı açma, puan düzeltme, cevap girme (`host`/`both` modunda), etap bitirme. İçeriği **düzenleyemez**. |
| `player` | Grup cihazı | `POST /play/join` (grup kodu ya da QR) → opak player token | Yalnızca kendi grubunun adına, açık penceredeki soruya bir cevap gönderir; kendi grubunun durumunu ve genel skor tablosunu görür. |
| `display` | Projeksiyon ekranı | Admin ya da host'un ürettiği display anahtarı (URL parçası) | Yalnızca okuma: oyunun herkese açık görünümü. Hiçbir değişiklik yapamaz. |

Yetki sırası `admin > host > player` (CLAUDE.md). Bu sıra "admin her host ucunu çağırır" anlamına gelmez; her uç gerekli kimlik türünü açıkça ister (§9.1). `display` bir rol değil, salt okunur bir istemci türüdür ve sırada yer almaz.

### 1.2 Ekranlar

| Ekran | Yol (frontend) | Kimlik | Cihaz | Amaç |
|---|---|---|---|---|
| Yönetici stüdyosu | `/studio/*` | admin JWT | Masaüstü | Yarışma, etap, grup, soru, medya, tema yönetimi; host PIN; QR/kod çıktısı; sonuçlar. |
| Host paneli | `/host/:competitionId` | host token | Dizüstü/tablet | Canlı oyunu yönetir; doğru cevabı ve tüm grupların cevaplarını görür. |
| Display | `/display#k=<anahtar>` | display anahtarı | Projeksiyon/TV | Soru, şıklar, geri sayım, kim cevapladı, cevabın açılması, skor tablosu. |
| Play | `/play` (kodla) ya da `/play#c=<kod>` (QR) | player token | Telefon/tablet | Grubun cevap ekranı. |

Anahtar ve kodlar URL'nin `#` sonrası parçasında taşınır; tarayıcı bu parçayı sunucuya göndermez, böylece nginx ve API loglarına düşmez. Frontend parçayı okur, `Authorization` başlığıyla kullanır ve `history.replaceState` ile adres çubuğundan siler.

### 1.3 Tipik akış

1. Admin stüdyoda yarışma, tema, etaplar, gruplar ve soruları hazırlar; yarışmayı `ready` yapar; host PIN'ini belirler; grup kodlarını/QR'ları yazdırır; display bağlantısı üretir.
2. Host `/host/:competitionId` sayfasında PIN'i girer, etabı seçip oyun oturumu açar (`lobby`).
3. Gruplar kodla katılır; display'de hangi grupların bağlandığı görünür.
4. Host sırayla: soruyu göster → süreyi başlat → (süre biter ya da host kapatır) → cevabı aç (puanlar yazılır) → skor tablosu → sonraki soru.
5. Son sorudan sonra host etabı bitirir; sıralama ve ilerleme hesaplanır; eşitlik varsa host karar verir; etap kesinleşir.
6. Admin sonuçları CSV olarak dışa aktarır.

---

## 2. Teknoloji Yığını

Sürümler CLAUDE.md'de 2026-11-30 itibarıyla doğrulanmıştır; kurulumda yeniden doğrulanır. Burada listelenmeyen bir kütüphane eklenmeden önce `search-first` skill'i ile araştırılır ve bu bölüm güncellenir.

- **Backend:** Go 1.27.4, Gin 1.12, GORM 1.31 + `gorm.io/driver/postgres` 1.6, pgx 5.13, golang-jwt 5.4, `log/slog`. Görsel boyut okuma/yeniden kodlama standart kütüphane `image/jpeg`, `image/png` ile; ek paketler §2.1'de.
- **Dizin yapısı:** `backend/` altında, kökte `go.work`. `cmd/api`, `cmd/seed`; `internal/{config,controllers,middleware,models,realtime,repository,services}`; `pkg/` altında bağımsız paketler: `pkg/scoring` (puan kuralları, §6), `pkg/mediaproc` (yükleme doğrulama, §9.6), `pkg/i18ntext` (çok dilli metin tipi, §3.1), `pkg/tokens` (opak token üretme/özetleme).
- **Veritabanı:** PostgreSQL 19 (`postgres:19-alpine`). Tüm zaman alanları `TIMESTAMPTZ`, UTC yazılır. Kimlikler `UUID` (`gen_random_uuid()`, v4). Geliştirmede şema `AutoMigrate` ile kurulur; ilk üretim dağıtımından önce baseline sürümlü migration'a geçilir (S23, ROADMAP). O zamana dek GORM etiketiyle ifade edilemeyen kısmi benzersiz indeksler, CHECK kısıtları ve tetikleyiciler AutoMigrate'ten hemen sonra idempotent SQL ile (`CREATE ... IF NOT EXISTS`, `CREATE OR REPLACE`) kurulur (`internal/models/schema_extras.go`).
- **Frontend:** `frontend/` — Vite 8, React 19.3, TypeScript 7.x (uyumsuzlukta 6.x), Tailwind v4, shadcn tarzı bileşenler, TanStack Query 5, React Router 8, i18next 27 + react-i18next 18 + i18next-browser-languagedetector, motion 14. Testler Vitest 5, Playwright 1.65. Tasarım tokenları yalnızca `src/index.css`'te.
- **Gerçek zamanlı:** SSE, hafif `changed` olayları (§7). Hub bellek içi; API **tek replica**.
- **Dağıtım:** ilkbyte VPS, `docker compose` (db + api + web). `web` = nginx-unprivileged 1.31-alpine; statik dosyaları, `/uploads` altındaki medyayı ve `/api` → API vekilliğini sunar. Adres `https://sorla.msheker.dev`.
- **Diller:** TR ve EN (arayüz + içerik).

### 2.1 Ek bağımlılıklar

CLAUDE.md yığınında olmayan, bu şartnamenin gerektirdiği paketler. Sürümler kurulumda `go get` / `npm view` ile doğrulanır ve CLAUDE.md'ye işlenir; aşağıda sürüm yazılmayanlar için sürüm henüz doğrulanmamıştır.

| Paket | Taraf | Gerekçe |
|---|---|---|
| `golang.org/x/crypto/bcrypt` | backend | Admin şifresi (cost 12) ve host PIN'i (cost 10) özeti (§9.2, §9.3). |
| `golang.org/x/image/webp` | backend | WebP görselleri çözüp PNG'ye yeniden kodlamak (§9.6); standart kütüphanede WebP çözücü yok. |
| `@fontsource-variable/archivo` | frontend | Ana yazı tipi, self-host (DESIGN.md §3.2; harici CDN yok, §9.8). |
| `@fontsource/ibm-plex-mono` | frontend | Mono yazı tipi, self-host (DESIGN.md §3.2). |
| QR kütüphanesi (öneri: `qrcode.react`; alternatif `qrcode`) | frontend | Grup kodu kartındaki QR'ı (`/play#c=<KOD>`, §9.4) tarayıcıda üretmek. **Açık:** seçim kurulumda `search-first` ile kesinleşir. 2026-11-30 npm kaydı: `qrcode.react` 4.2.0 (ISC, React SVG bileşeni; yazdırmada ölçeklenir), `qrcode` 1.5.4 (MIT, canvas/SVG/dataURL). |

---

## 3. Veri Modeli

Genel kurallar:
- Her tabloda `id UUID PK DEFAULT gen_random_uuid()`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`; değiştirilebilir tablolarda `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
- Silme: içerik tabloları (yarışma, etap, soru, şık, grup, tema, medya) **sert silinir**, ancak canlı/oynanmış veriye bağlıysa silme 409 döner (her varlıkta yazılı). Oyun verisi (oturum, cevap, puan olayı) yalnızca yarışmanın bütünüyle silinmesiyle (§3.19 sonundaki silme kuralı) gider.
- Metin alanları kayıttan önce baştan/sondan kırpılır; uzunluk sınırları **rune** sayısıyla ölçülür.
- Sıralama alanları (`position`) 0'dan başlayan, aynı üst kayıt içinde benzersiz tamsayılardır; yeniden sıralama tek uçta, tek transaction'da tüm listeyi yazar.

### 3.1 Çok dilli içerik modeli (`LocalizedText`)

- Tip: `JSONB`, şekil `{"tr": "…", "en": "…"}`. Go tarafında `pkg/i18ntext.Text` (`map[Locale]string`, `Locale` ∈ {`tr`, `en`}), `driver.Valuer`/`sql.Scanner` uygular.
- Desteklenen dil kümesi sabittir: `tr`, `en`. Başka anahtar 400 (`unsupported_locale`).
- Boş string ile anahtarın olmaması eşdeğerdir; kayıtta boş değerler JSON'dan atılır.
- Her yarışmanın `content_locales` (izinli içerik dilleri, en az 1) ve `default_locale` (`content_locales` içinde) alanı vardır.
- **Yazma doğrulaması:** Her `LocalizedText` alanında `default_locale` değeri zorunludur (boşsa 400 `missing_default_locale`). `content_locales` dışındaki bir dil gönderilirse 400. Diğer diller isteğe bağlıdır.
- **Okuma çözümlemesi (play/display/host):** İstenen dil `L` için sonuç sırasıyla: `text[L]` → `text[default_locale]` → sabit sırada (`tr`, `en`) ilk boş olmayan. Yanıt yalnızca çözülmüş metni ve `locale` alanını taşır (`{"text": "…", "locale": "en"}`); `locale` istenenden farklıysa istemci "çeviri yok" rozeti gösterebilir. Admin uçları ham `LocalizedText`'i döner.
- `default_locale` değiştirilirse yeni varsayılan dilde metni boş olan kayıtlar **silinmez ve bozulmaz**; değişiklik isteği bu kayıtların sayısını `missing_default_count` olarak döner ve yarışma `ready` durumuna geçerken doğrulama (§3.3) bunları engeller.
- Sınırlar (her dil için ayrı): yarışma/etap/grup adı 1–80, soru metni (soru cümlesi) 1–280, **metin/pasaj** (şiir, paragraf, alıntı) 0–600, şık metni 1–140, açıklama 0–1000 rune. Uzun metin sorusu, kısa soru cümlesi + ayrı `passage` alanı olarak girilir (§3.8); 600'ü aşan metin bu sürümde desteklenmez (projeksiyonda okunurluk sınırı, DESIGN.md §8.6).

### 3.2 `User` (yönetici)

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `email` | VARCHAR(254) | NOT NULL; küçük harfe çevrilip saklanır; UNIQUE |
| `name` | VARCHAR(80) | NOT NULL, 1–80 |
| `password_hash` | VARCHAR(100) | NOT NULL, bcrypt (cost 12). JSON'da asla yer almaz (`json:"-"`). |
| `ui_locale` | VARCHAR(5) | NULL olabilir; `tr`/`en`. Stüdyo dili tercihi. |
| `token_version` | INTEGER | NOT NULL DEFAULT 1; şifre değişince ve "tüm oturumları kapat"ta artar; JWT'deki `tv` claim'i ile eşleşmeyen token 401. |
| `failed_login_count` | INTEGER | NOT NULL DEFAULT 0 |
| `locked_until` | TIMESTAMPTZ | NULL; §9.5 |
| `last_login_at` | TIMESTAMPTZ | NULL |
| `created_at`, `updated_at` | | |

- Rol alanı yoktur: tablodaki her kullanıcı `admin`'dir. Açık kayıt yoktur. İlk yönetici `cmd/seed` ile `SEED_ADMIN_EMAIL` + `SEED_ADMIN_PASSWORD` ortam değişkenlerinden oluşturulur (varsa dokunulmaz); diğerlerini mevcut bir admin ekler.
- Tüm adminler tüm yarışmaları görür ve düzenler (tek kiracılı kurulum; karar S02). Sahiplik denetimi yoktur; `created_by` yalnızca bilgi amaçlı kaydedilir.
- Son kalan admin silinemez (409 `last_admin`). Admin kendini silemez (409).

### 3.3 `Competition`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `title` | LocalizedText | NOT NULL |
| `description` | LocalizedText | NULL olabilir |
| `status` | VARCHAR(16) | NOT NULL DEFAULT `draft`; CHECK ∈ (`draft`,`ready`,`live`,`finished`,`archived`) |
| `content_locales` | TEXT[] | NOT NULL DEFAULT `{tr}`; 1–2 öğe, ⊆ {tr,en} |
| `default_locale` | VARCHAR(5) | NOT NULL DEFAULT `tr`; `content_locales` içinde |
| `answer_mode` | VARCHAR(8) | NOT NULL DEFAULT `players`; CHECK ∈ (`players`,`host`,`both`) |
| `players_enabled` | BOOLEAN | NOT NULL DEFAULT true; false ise play ekranı kapalıdır, etkin mod `host`'a zorlanır (§4.6) |
| `theme_id` | UUID | NULL; FK → `themes.id` ON DELETE SET NULL; NULL ise varsayılan Sorla teması (DESIGN.md) |
| `host_pin_hash` | VARCHAR(100) | NULL; bcrypt; NULL iken host girişi 409 `host_pin_not_set` |
| `host_pin_set_at` | TIMESTAMPTZ | NULL |
| `host_pin_failed_count` | INTEGER | NOT NULL DEFAULT 0; yarışma GENELİ ardışık hatalı PIN sayacı (§9.3) |
| `host_pin_locked_until` | TIMESTAMPTZ | NULL; yarışma geneli kilit (§9.3) |
| `created_by` | UUID | FK → `users.id` ON DELETE SET NULL |
| `created_at`, `updated_at` | | |

**Durumlar:**
- `draft` → `ready`: `POST /competitions/:id/ready`. Doğrulama: en az 1 etap; her etapta en az 1 soru; her soruda 2–6 şık ve tam 1 doğru şık; ilk etapta en az 2 grup; tüm `LocalizedText` alanlarında `default_locale` dolu; etap ilerleme kuralları tutarlı (§3.5). Başarısızlıkta 422 `competition_not_ready` döner (yanıtta yalnızca bu kod bulunur); sorunların ayrıntılı listesi `GET /competitions/:id/readiness` ile alınır (§8.3).
- `ready` → `draft`: oyun oturumu yoksa serbest (`POST /competitions/:id/draft`; oturum varsa 409 `competition_has_sessions`). **Otomatik düşüş (karar):** `ready` yarışmada içerik (etap, grup, soru, şık, ilerleme kuralı, etap-grup ataması, grup çekme; yarışma başlığı/içerik dilleri) düzenlenirse yarışma kendiliğinden `draft`'a düşer; readiness yeniden sağlanıp `ready` verilene dek oturum açılamaz (409 `competition_not_ready`). Host PIN, tema, açıklama, `answer_mode`/`players_enabled` ve katılım kodu yenileme düzenlemeleri durumu etkilemez. **Grup çekme (`withdraw`) istisnası:** yarışmayı yalnızca readiness'ı bozuyorsa (ilk etapta etkin grup 2'nin altına inerse) `draft`'a düşürür; bozmuyorsa durum ve `updated_at` değişmez (canlı akışta host'un çekmesi yarışmayı düşürmez). İçerik düzenleme uçlarının (etap/grup/soru oluşturma-düzenleme-silme-sıralama, etap-grup ataması, withdraw, soru içe aktarma commit) başarı yanıtı yarışmanın düzenleme sonrası durumunu zarfın yanında taşır: `{"success": true, "data": …, "competition": {"status": "draft"}}` (§8.1); istemci düşüşü ayrıca sormadan görür.
- `ready` → `live`: ilk oyun oturumu açıldığında sistem yapar.
- `live` → `finished`: son etap kesinleşince sistem yapar, ya da admin `POST /competitions/:id/finish` ile (açık oturum yoksa; varsa 409 `session_open`).
- `finished` → `archived` (`/archive`) ve geri (`/unarchive`, `archived` → `finished`): admin.
- Tablo dışındaki her geçiş (ör. `draft`'ta `finish`, `ready`'de `ready`, `live`'da `archive`) 409 `invalid_status` verir; `draft` isteği oturumu olan yarışmada durumdan bağımsız 409 `competition_has_sessions` verir.
- `live` ve `finished` yarışmada içerik düzenleme kısıtları §11'dedir.

**Kopyalama ve prova (karar S24):** Ayrı bir prova modu yoktur. Prova, yarışmanın kopyasını (`POST /competitions/:id/clone`, §8.3) alıp kopyada oynamaktır. Kopya her durumdaki yarışmadan alınabilir ve tek transaction'da yazılır:
- Yeni `Competition`: `status = draft`; `title` her içerik dilinde sonuna ` (prova)` (TR) / ` (rehearsal)` (EN) eklenerek, 80 rune'u aşarsa baştaki metin kırpılarak; diğer ayarlar ve `theme_id` aynen (tema yeniden kullanılabilir kayıttır, kopyalanmaz). `host_pin_hash` kopyalanmaz (PIN yeniden belirlenir).
- Kopyalanan: etaplar (`status = pending`, `completed_at` NULL), sorular, şıklar, gruplar (her gruba **yeni** `join_code` üretilir), `entry = manual` olan ve `withdrawn` olmayan `StageTeam` satırları (`status = active`, `final_rank` NULL, konumlar 0'dan sıkıştırılır; çekilmiş grup kopyada oynanabilir kadroya girmez). Medya kayıtları kopyalanmaz; aynı `MediaAsset`'lere referans verilir.
- Kopyalanmayan: `GameSession`, `SessionQuestion`, `Answer`, `ScoreEvent`, `SessionTransition`, `HostSession`, `PlayerDevice`, `DisplayKey`.
- Prova kopyası işi bitince normal yarışma silme akışıyla (§3.19 sonu) silinir; puan log'unun değişmezliği bu yolla korunur ("tek tıkla sıfırla", bot istemci, `is_rehearsal` alanı yoktur).

İndeksler: (`status`, `updated_at DESC`).

### 3.4 `Theme` ve `ThemeAsset`

`Theme` yarışmalardan bağımsız, yeniden kullanılabilir bir kayıttır.

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `name` | VARCHAR(80) | NOT NULL, UNIQUE (yönetici arayüzündeki ad; çok dilli değildir) |
| `colors` | JSONB | NOT NULL; şekil aşağıda |
| `font_family` | VARCHAR(40) | NOT NULL DEFAULT `system`; yerleşik yazı tipi anahtarlarından biri (DESIGN.md listesi) ya da `custom` |
| `created_at`, `updated_at` | | |

`colors` şekli (tümü `#RRGGBB`, büyük/küçük harf duyarsız, kayıtta küçük harf):
```json
{ "background": "#…", "surface": "#…", "text": "#…", "primary": "#…", "on_primary": "#…", "accent": "#…" }
```
- Doğrulama: altı anahtarın tümü zorunlu; WCAG kontrast oranı `text`/`background` ≥ 4.5, `text`/`surface` ≥ 4.5, `on_primary`/`primary` ≥ 4.5. Aşmayan tema 400 `theme_contrast_too_low` (sunucuda hesaplanır; frontend aynı hesabı canlı gösterir). Sunucu renkleri **otomatik düzeltmez**; yalnızca kabul eder ya da reddeder. DESIGN.md'deki parlaklık kaydırma algoritması yalnızca stüdyo istemcisinde "öneri düzelt" düğmesi olarak çalışabilir; sonucu yine bu doğrulamadan geçer.
- Grup renkleri temadan gelmez (§3.6); temanın değiştirdiği tokenlar yalnızca bu altısıdır. Altı anahtarın CSS değişkenlerine eşlemesi ve yerleşik `font_family` anahtarlarının listesi DESIGN.md'dedir (tasarım otoritesi DESIGN.md; bu belge yalnızca anahtar adlarını ve doğrulamayı tanımlar). DESIGN.md'deki tema ayarlarından bu altı renk, `font_family` ve `ThemeAsset` türleri dışındakiler (ör. beklenen grup sayısı, görüntü genişliği/uzaklık, Sorla wordmark'ını gizleme, etap/soru başına ek süre) ilk sürümde yoktur.

`ThemeAsset` (tema başına tür başına en fazla bir kayıt):

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `theme_id` | UUID | NOT NULL; FK → `themes.id` ON DELETE CASCADE |
| `kind` | VARCHAR(24) | NOT NULL; CHECK ∈ (`logo`, `background_image`, `font_regular`, `font_bold`, `sound_join`, `sound_question`, `sound_start`, `sound_tick`, `sound_tick_end`, `sound_lock`, `sound_answer`, `sound_correct`, `sound_wrong`, `sound_board`, `sound_stage`, `sound_final`, `sound_offline`) |
| `media_asset_id` | UUID | NOT NULL; FK → `media_assets.id` ON DELETE RESTRICT |
| `created_at` | | |

- UNIQUE(`theme_id`, `kind`).
- `sound_*` türleri DESIGN.md §7.1'deki 13 ses yuvasıdır (`join`, `question`, `start`, `tick`, `tick-end`, `lock`, `answer`, `correct`, `wrong`, `board`, `stage`, `final`, `offline`); yuva adındaki tire `kind` değerinde alt çizgiye çevrilir (`tick-end` → `sound_tick_end`). Boş yuva hata değildir: display o yuvada DESIGN.md'deki sentezlenmiş varsayılan sesi çalar. Sesler yalnızca display'de çalar (S25, §5.1).
- `kind` ile medya türü uyumlu olmalı: `logo`/`background_image` → `image`; `font_*` → `font`; `sound_*` → `audio`. Uyumsuzluk 400 `asset_kind_mismatch`.
- `font_family = custom` ise `font_regular` zorunludur; yoksa tema kaydı 400.
- Bir tema `live` durumdaki bir yarışmaya bağlıysa da değiştirilebilir (canlıda logo düzeltmek gerçek ihtiyaçtır); commit sonrası temayı kullanan her `live` yarışmaya `changed` olayı gider (display/play/host durum yanıtını yeniden çeker). Yarışmanın `theme_id`'si PATCH ile değişince de (yarışma `live` ise) aynı olay gider. **Silme (karar, 2026-12-01):** temayı herhangi bir durumdaki en az bir yarışma kullanıyorsa 409 `theme_in_use` + `usage_count`; önce yarışmalardan ayrılır (`theme_id: null`), sonra silinir (sessiz `SET NULL` ile bir yarışmanın teması kaybolmaz; FK yine `ON DELETE SET NULL` kalır, yalnızca emniyet ağıdır).
- **Doğrulama sırası:** gövde biçimi (`validation_failed`: eksik/bilinmeyen anahtar, hex biçimi, ad 1–80 rune ve kontrol karakteri yok, bilinmeyen `font_family`/varlık `kind`, olmayan medya) → kontrast (`theme_contrast_too_low`) → medya türü (`asset_kind_mismatch`) → ad çakışması (`theme_name_taken`). `font_family` boşsa `system`. `font_regular`, `font_family = custom` değilken de tutulabilir (yalnız kullanılmaz); `custom` iken `font_regular` kümesinden çıkarılamaz. Ad, kırpılmış haliyle büyük/küçük harf duyarlı benzersizdir.
- **Kontrast `details` (400 `theme_contrast_too_low`):** gövdede `"details": [{"rule": "S1"|"S2"|"S3", "pair": ["<ön plan anahtarı>", "<arka plan anahtarı>"], "ratio": 4.47, "min": 4.5}]`; yalnızca başarısız çiftler listelenir, `ratio` iki ondalığa **aşağı** yuvarlanır (eşiği olduğundan fazla göstermez). Sunucu yalnızca üç zorunlu eşiği (S1–S3) uygular; DESIGN §4.3'teki K1–K12 stüdyo önerileridir, sunucuda denetlenmez (accent/background ≥ 3 gibi).

### 3.5 `Stage` (etap)

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `competition_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `position` | SMALLINT | NOT NULL; UNIQUE(`competition_id`, `position`) |
| `title` | LocalizedText | NOT NULL |
| `answer_mode` | VARCHAR(8) | NULL (yarışmadan miras); CHECK ∈ (`players`,`host`,`both`) |
| `scoring_rule` | VARCHAR(40) | NOT NULL DEFAULT `fixed`; kayıtlı kural kimliği (§6.1); bilinmeyen değer 400 |
| `advance_count` | SMALLINT | NULL ya da ≥ 1. NULL: bu etaptan ilerleme yok (son etap ya da bağımsız etap). |
| `carry_points` | BOOLEAN | NOT NULL DEFAULT false; true ise ilerleyen grupların bu etaptaki toplamı sonraki etaba başlangıç puanı olarak geçer (§6.5) |
| `status` | VARCHAR(12) | NOT NULL DEFAULT `pending`; CHECK ∈ (`pending`,`live`,`completed`) |
| `completed_at` | TIMESTAMPTZ | NULL |
| `created_at`, `updated_at` | | |

- İlerleme kuralı kaynak etapta tanımlıdır: "bu etaptan ilk `advance_count` grup bir sonraki (`position + 1`) etaba geçer".
- Doğrulama: `advance_count` ≥ 1 ise sonraki etap var olmalıdır (yoksa `ready` doğrulaması hata verir); `advance_count` etaptaki aktif grup sayısından küçük olmalıdır (eşit ya da büyükse herkes geçer; bu bir hata değil, `readiness` uyarısıdır).
- Son etapta `advance_count` NULL olmalıdır.
- `carry_points` yalnızca `advance_count` doluysa anlamlıdır; değilse yok sayılır ve kayıtta false'a çekilir.

### 3.6 `Team` (grup)

Gruplar yarışma düzeyindedir; etaplara `StageTeam` ile bağlanır.

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `competition_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `name` | LocalizedText | NOT NULL |
| `color` | VARCHAR(24) | NOT NULL; CHECK ∈ (`team-1` … `team-20`): DESIGN.md §3.1.4 grup paletinin token anahtarı; DESIGN.md her anahtarın `--g-*` değişkenlerine eşlemesini tanımlar. Serbest hex kabul edilmez (renk körlüğü ve kontrast paletle garanti edilir). |
| `shape` | VARCHAR(16) | NOT NULL; CHECK ∈ (`circle`,`square`,`triangle`,`diamond`,`plus`,`star`,`triangle_down`,`cross`,`pentagon`,`half_disc`): DESIGN.md §3.1.4'teki 10 temel şekil, aynı sırayla |
| `fill` | VARCHAR(8) | NOT NULL DEFAULT `solid`; CHECK ∈ (`solid`,`ring`): dolu / halka. 10 şekil × 2 dolgu = 20 kimlik |
| `logo_asset_id` | UUID | NULL; FK → `media_assets.id` ON DELETE RESTRICT; tür `image` |
| `join_code` | CHAR(8) | NOT NULL; UNIQUE (tüm sistemde); §9.4 |
| `join_code_rotated_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| `created_at`, `updated_at` | | |

- Grup kimliği üç ipucudur (DESIGN.md §3.1.4): **numara** = etaptaki `StageTeam.position + 1` (saklanmaz, etap başına türetilir), **şekil** = `shape` + `fill`, **renk** = `color`. Stüdyo yeni gruba sıradaki boş kimliği önerir (grup i, 0 tabanlı: `color = team-(i+1)`, `shape` = CHECK listesinde 0 tabanlı `i mod 10` sıradaki şekil, `fill = i < 10 ? solid : ring`); admin değiştirebilir.
- Benzersizlik etap düzeyindedir (yarışmada 20'den fazla grup olabildiği için yarışma düzeyinde değil): aynı etabın `StageTeam` satırlarında aynı `color` iki kez bulunamaz (409 `team_color_taken`) ve aynı (`shape`, `fill`) çifti iki kez bulunamaz (409 `team_shape_taken`). Servis katmanında, etap satırı `FOR UPDATE` ile kilitliyken denetlenir (§3.7); grup düzenlemesi (`PATCH /teams/:id`) grubun bulunduğu her etap için aynı denetimi yapar.
- `join_code` admin arayüzünde düz metin olarak görünür ve yazdırılır (bu yüzden özetlenmez; gerekçe §9.4).
- Yarışma başına grup sayısı ≤ 40 (etaplar arası yedek gruplar için 20'nin iki katı); bir etapta ≤ 20 (StageTeam).
- Silme: grubun herhangi bir `Answer` ya da `ScoreEvent` kaydı varsa 409 `team_has_history`; bunun yerine etapta `withdrawn` yapılır (§11).

### 3.7 `StageTeam`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `stage_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `team_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `position` | SMALLINT | NOT NULL; display'deki sıra; ekranlardaki grup numarası `position + 1`'dir (§3.6) |
| `status` | VARCHAR(12) | NOT NULL DEFAULT `active`; CHECK ∈ (`active`,`withdrawn`,`advanced`,`eliminated`) |
| `entry` | VARCHAR(12) | NOT NULL DEFAULT `manual`; CHECK ∈ (`manual`,`advanced`) — admin mi ekledi, önceki etaptan mı geldi |
| `final_rank` | SMALLINT | NULL; etap kesinleşince yazılır |
| `withdrawn_at` | TIMESTAMPTZ | NULL |
| `withdraw_reason` | VARCHAR(200) | NULL; çekme gerekçesi (kırpılmış, 1–200 karakter); denetim izi |
| `withdrawn_by` | VARCHAR(8) | NULL; CHECK ∈ (`admin`,`host`); çeken rol; denetim izi |
| `created_at`, `updated_at` | | |

- UNIQUE(`stage_id`, `team_id`); UNIQUE(`stage_id`, `position`).
- Withdraw idempotenttir: zaten çekilmiş kayıtta ilk `withdrawn_at`/`withdraw_reason`/`withdrawn_by` korunur. Çekme bir `SessionTransition` yazmaz (host `last_transition` göstergesini etkilemesin); denetim izi bu sütunlardır.
- Etap başına `active` + `advanced` + `eliminated` satır sayısı ≤ 20 (servis katmanında, etap satırı `FOR UPDATE` ile kilitli kontrol edilir). Aynı kilit altında §3.6'daki renk ve şekil benzersizliği de denetlenir; `finalize` ilerleyen grupları sonraki etaba eklerken çakışma çıkarsa ekleme yapılır ve host/stüdyo uyarı gösterir (kimlik çakışması oyunu durdurmaz, numara yine ayırt eder); otomatik yeniden atama yapılmaz, admin grubu düzenler.
- Başlangıç puanı bu tabloda tutulmaz; `carry_in` puan olayıdır (§6.5). Tek gerçek kaynak puan olay log'udur.

### 3.8 `Question`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `stage_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `position` | SMALLINT | NOT NULL; UNIQUE(`stage_id`, `position`) |
| `type` | VARCHAR(20) | NOT NULL DEFAULT `multiple_choice`; CHECK ∈ (`multiple_choice`). Yeni tip eklemek: CHECK genişletilir, `services/questiontypes` altına tip doğrulayıcısı eklenir. |
| `text` | LocalizedText | NOT NULL; soru cümlesi, 1–280 rune |
| `passage` | LocalizedText | NULL; isteğe bağlı metin/pasaj (şiir, paragraf, alıntı), 1–600 rune. Satır sonları korunur (düz metin; HTML/markdown yorumlanmaz). `text` ile aynı anda, `question_shown`'dan itibaren görünür; sızıntı kuralı `text` ile aynıdır (§5). |
| `explanation` | LocalizedText | NULL; cevap açıldıktan sonra gösterilir (sızıntı kapsamında, §5) |
| `time_limit_sec` | SMALLINT | NOT NULL DEFAULT 20; CHECK 5–300 |
| `points` | INTEGER | NOT NULL DEFAULT 10; CHECK 1–10000 |
| `answer_mode` | VARCHAR(8) | NULL (etaptan miras) |
| `audio_asset_id` | UUID | NULL; FK → `media_assets` ON DELETE RESTRICT; tür `audio` |
| `image_asset_id` | UUID | NULL; FK → `media_assets` ON DELETE RESTRICT; tür `image` |
| `created_at`, `updated_at` | | |

- Soru tek istekte şıklarıyla birlikte oluşturulur/güncellenir (§8.5); şıklar "tam liste yerine koyma" ile yazılır.
- Düzenleme kısıtı: soru bir oturumda `shown` ya da sonrası durumdaysa (bkz. `SessionQuestion`) metin/şık/doğru cevap değişikliği 409 `question_already_played`; doğru cevabı değiştirmenin tek yolu host'un `rekey` eylemidir (§4.8).

### 3.9 `Option` (şık)

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK (v4 rastgele; sıra ya da doğruluk bilgisi taşımaz) |
| `question_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `position` | SMALLINT | NOT NULL; 0–5; UNIQUE(`question_id`, `position`). Etiket (A–F) konumdan türetilir, saklanmaz. |
| `text` | LocalizedText | NOT NULL |
| `is_correct` | BOOLEAN | NOT NULL DEFAULT false |
| `audio_asset_id` | UUID | NULL; FK → `media_assets` ON DELETE RESTRICT; tür `audio` |
| `created_at`, `updated_at` | | |

- Soru başına 2–6 şık; tam 1 `is_correct = true` (çoklu doğru yok, S03). Kısmi benzersiz indeks: UNIQUE(`question_id`) WHERE `is_correct`. "En az bir doğru" servis katmanında doğrulanır (400 `exactly_one_correct_required`).
- Şık sırası yazıldığı gibidir; karıştırma yoktur (S04).

### 3.10 `MediaAsset`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `kind` | VARCHAR(8) | NOT NULL; CHECK ∈ (`image`,`audio`,`font`) |
| `mime` | VARCHAR(40) | NOT NULL; bayt imzasından belirlenir (§9.6), istemci başlığından değil |
| `storage_key` | VARCHAR(64) | NOT NULL, UNIQUE; 128 bit rastgele (32 hex) + uzantı, ör. `3f9a…c1.png`. Dosya yolu `/uploads/<ilk 2 hex>/<storage_key>`. |
| `size_bytes` | INTEGER | NOT NULL |
| `sha256` | CHAR(64) | NOT NULL; indeksli (yinelenen yüklemede yeni kayıt açılır ama arayüz uyarır) |
| `width`, `height` | INTEGER | NULL; yalnızca `image` |
| `original_name` | VARCHAR(120) | NOT NULL; yalnızca görüntüleme amaçlı; yol ayırıcılar ve kontrol karakterleri atılmış, 120 rune'a kısaltılmış |
| `label` | VARCHAR(80) | NULL; adminin verdiği ad |
| `uploaded_by` | UUID | FK → `users.id` ON DELETE SET NULL |
| `created_at` | | |

- Medya yarışmadan bağımsız, ortak kütüphanedir.
- Silme: herhangi bir FK (soru, şık, grup logosu, tema varlığı) bağlıysa 409 `media_in_use` + kullanım sayısı. Silinince dosya diskten de silinir (transaction commit'inden sonra; dosya silme hatası loglanır, kayıt silinmiş kalır, haftalık değil başlangıçta çalışan yetim dosya temizliği diskte kaydı olmayan dosyaları siler). Yetim temizliği yalnızca `<2 hex>/<storage_key>` biçimindeki ve **1 saatten eski** dosyaları ile 1 saatten eski `.tmp-*` yarım yazımları siler (süren bir yüklemenin dosyası, kaydı commit edilmeden silinmesin); tanınmayan dosyalara ve sembolik bağlara dokunmaz. Kaydı olup dosyası diskte olmayanlar yalnızca loglanır (E23).
- Medya dosyaları **kimliksiz** sunulur (nginx, `/uploads/…`, `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`). Gizlilik URL'nin tahmin edilemezliğine dayanır; play/display'e bir medya URL'si yalnızca §5'teki tabloya göre o içerik görünür olduğunda verilir.

### 3.11 `GameSession` (oda durumu)

Bir etabın bir canlı oynanışıdır. Oyun durumunun tek kaynağıdır.

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `competition_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `stage_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `status` | VARCHAR(16) | NOT NULL DEFAULT `lobby`; CHECK ∈ (`lobby`,`question_shown`,`answering`,`paused`,`locked`,`revealed`,`scoreboard`,`stage_results`,`finished`,`aborted`) |
| `version` | BIGINT | NOT NULL DEFAULT 1; **yalnızca host'un iyimser kilidi** için. Durum geçişlerinde (sistem geçişi `system_deadline` dahil), ayar/içerik eylemlerinde (`add_time`, `set_locale`, `set_players_enabled`, `void_question`, `rekey`) ve puan olayı yazan her işlemde (reveal puanlaması, `manual`, `reversal`, `carry_in`) +1. **Cevap kabulü ve host cevap girişi/override/silme `version`'ı artırmaz** (aksi halde cevaplar akarken host'un eylemleri sürekli `version_conflict` alırdı). |
| `rev` | BIGINT | NOT NULL DEFAULT 1; SSE olay kimliği ve durum anlık görüntüsünün tazeliği. **Her** başarılı değişiklikte +1 (geçişler `version` ile birlikte `rev`'i de artırır; cevap kabulü yalnızca `rev`'i artırır). Cevap yolunda `FOR SHARE` kilit yükseltmesi (deadlock) yüzünden artış, cevap transaction'ı commit edildikten sonra ayrı ve atomik bir `UPDATE … SET rev = rev + 1` ile yapılır. |
| `current_sq_id` | UUID | NULL; FK → `session_questions.id`; gösterilen/oynanan soru |
| `content_locale` | VARCHAR(5) | NOT NULL; açılışta yarışmanın `default_locale`'ı; host değiştirebilir |
| `players_enabled` | BOOLEAN | NOT NULL; açılışta yarışmadan kopyalanır; host soru dışı durumlarda değiştirebilir |
| `answers_open_at` | TIMESTAMPTZ | NULL; geçerli sorunun pencere açılışı (sunucu saati) |
| `deadline_at` | TIMESTAMPTZ | NULL; geçerli pencerenin kapanışı |
| `paused_remaining_ms` | INTEGER | NULL; yalnızca `paused` iken dolu |
| `tie_resolution` | JSONB | NULL; host'un elle sıralama kararı (§6.6) |
| `started_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| `ended_at` | TIMESTAMPTZ | NULL; `finished`/`aborted` anı |
| `created_by_host_session` | UUID | FK → `host_sessions.id` ON DELETE SET NULL |
| `created_at`, `updated_at` | | |

- Kısmi benzersiz indeks: UNIQUE(`competition_id`) WHERE `status NOT IN ('finished','aborted')` — bir yarışmada aynı anda en fazla bir açık oturum.
- Kısmi benzersiz indeks: UNIQUE(`stage_id`) WHERE `status = 'finished'` — bir etap en fazla bir kez kesinleşir.
- `deadline_at` iyimser hesaplanmaz; her açılış/uzatma/devam işleminde sunucu `now()` üzerinden yazar.

### 3.12 `SessionQuestion`

Oturumda bir sorunun oynanış kaydı. Soru içeriği burada kopyalanmaz; `Question`'a referans verir (oynanan soru düzenlenemediği için yeterlidir, §3.8).

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `session_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `question_id` | UUID | NOT NULL; FK ON DELETE RESTRICT |
| `ordinal` | SMALLINT | NOT NULL; oturumda gösterim sırası (1'den) |
| `status` | VARCHAR(12) | NOT NULL; CHECK ∈ (`shown`,`answering`,`locked`,`revealed`,`skipped`,`voided`) |
| `answer_mode` | VARCHAR(8) | NOT NULL; gösterim anında çözülen etkin mod (§4.6), sonra değişmez |
| `points` | INTEGER | NOT NULL; gösterim anındaki `Question.points` kopyası (puan hesabı sabit kalsın) |
| `correct_option_id` | UUID | NOT NULL; gösterim anındaki doğru şık; `rekey` ile değişir |
| `scoring_rule` | VARCHAR(40) | NOT NULL; gösterim anındaki etap kuralı |
| `shown_at` | TIMESTAMPTZ | NOT NULL |
| `first_opened_at` | TIMESTAMPTZ | NULL; ilk pencere açılışı (hız ölçümünün tabanı) |
| `closed_at` | TIMESTAMPTZ | NULL |
| `revealed_at` | TIMESTAMPTZ | NULL |
| `scoring_generation` | SMALLINT | NOT NULL DEFAULT 0; her puanlama (reveal, rekey) +1 |

- UNIQUE(`session_id`, `question_id`) — bir soru bir oturumda bir kez oynanır; `skipped` soru yeniden gösterilirse aynı satır `shown`'a döner, yeni satır açılmaz.
- UNIQUE(`session_id`, `ordinal`).

### 3.13 `Answer`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `session_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `sq_id` | UUID | NOT NULL; FK → `session_questions.id` ON DELETE CASCADE |
| `team_id` | UUID | NOT NULL; FK ON DELETE RESTRICT |
| `option_id` | UUID | NOT NULL; FK → `options.id` ON DELETE RESTRICT; `sq.question_id`'ye ait olmalı (servis doğrular, 400 `option_not_in_question`) |
| `source` | VARCHAR(8) | NOT NULL; CHECK ∈ (`player`,`host`) |
| `player_device_id` | UUID | NULL; `source = player` iken dolu |
| `host_session_id` | UUID | NULL; `source = host` iken dolu |
| `accepted_at` | TIMESTAMPTZ | NOT NULL; sunucunun kabul anı (`now()`, transaction içinde) |
| `response_ms` | INTEGER | NULL; `accepted_at - sq.first_opened_at` milisaniye; `source = host` iken NULL (host'un yazma anı grubun cevap süresini temsil etmez) |
| `request_id` | UUID | NOT NULL; istemcinin ürettiği idempotency anahtarı (tüm uçlarda gövde alanı adı `request_id`; `Idempotency-Key` başlığı yoktur) |
| `voided_at` | TIMESTAMPTZ | NULL; host'un geçersiz kılması ya da değiştirmesi |
| `voided_by_host_session` | UUID | NULL |
| `void_reason` | VARCHAR(200) | NULL |
| `created_at` | | |

- Kısmi benzersiz indeks: UNIQUE(`sq_id`, `team_id`) WHERE `voided_at IS NULL` — grup başına soru başına tek geçerli cevap. Eşzamanlı ikinci ekleme bu indeksle reddedilir (§4.7).
- UNIQUE(`session_id`, `request_id`) — tekrar gönderimde aynı satır döner.
- İndeks: (`sq_id`, `voided_at`).
- Doğruluk (`is_correct`) bu tabloda saklanmaz; `option_id = sq.correct_option_id` ile hesaplanır (rekey sonrası tutarlılık için).
- Geçersiz kılınan satır silinmez; `voided_at` yalnızca bir kez yazılır (NULL → değer). Bu tablo değişmez log değildir ama satırlar silinmez.

### 3.14 `ScoreEvent` (değişmez puan log'u)

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `seq` | BIGSERIAL | NOT NULL, UNIQUE; global ekleme sırası (sıralı okuma ve dışa aktarma için) |
| `session_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `stage_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `team_id` | UUID | NOT NULL; FK ON DELETE RESTRICT |
| `sq_id` | UUID | NULL; FK → `session_questions.id`; soruya bağlı olaylarda dolu |
| `kind` | VARCHAR(16) | NOT NULL; CHECK ∈ (`answer`,`manual`,`reversal`,`carry_in`) |
| `delta` | INTEGER | NOT NULL; CHECK `delta <> 0`; CHECK -100000..100000 |
| `reverses_event_id` | UUID | NULL; FK → `score_events.id`; `kind = reversal` iken zorunlu; UNIQUE (bir olay en fazla bir kez geri alınır) |
| `rule_id` | VARCHAR(40) | NULL; `kind = answer` iken kural kimliği + sürüm, ör. `fixed@1` |
| `idempotency_key` | VARCHAR(120) | NOT NULL, UNIQUE; biçim aşağıda |
| `reason` | VARCHAR(200) | NULL; `manual` ve `reversal` için zorunlu (1–200) |
| `actor_type` | VARCHAR(8) | NOT NULL; CHECK ∈ (`system`,`host`,`admin`) |
| `actor_id` | UUID | NULL; host oturumu ya da admin kimliği |
| `created_at` | | |

- **Değişmezlik:** `UPDATE` her koşulda, `DELETE` yalnızca oturum değişkeni `sorla.allow_purge = 'on'` değilse bir tetikleyiciyle reddedilir (`BEFORE UPDATE OR DELETE … RAISE EXCEPTION`). Bu değişkeni yalnızca yarışma silme servisi kendi transaction'ında `SET LOCAL` ile açar. Repository katmanında güncelleme/silme metodu yoktur.
- `idempotency_key` biçimleri:
  - `answer:{sq_id}:{team_id}:g{scoring_generation}`
  - `reversal:{reverses_event_id}`
  - `carry:{stage_id}:{team_id}`
  - `manual:{request_id}`
- Ters kayıt kuralı: `reversal` olayının `delta`'sı geri aldığı olayın `-delta`'sıdır; `team_id`, `session_id`, `stage_id`, `sq_id` aynıdır. Bir `reversal` geri alınamaz (409 `cannot_reverse_reversal`); yanlış geri almayı düzeltmek için yeni bir `manual` olay eklenir.
- İndeksler: (`session_id`, `team_id`), (`stage_id`, `team_id`), (`sq_id`).
- Grup toplamı = `SUM(delta) WHERE stage_id = ? AND session_id = <etabın geçerli oturumu> AND team_id = ?`. `aborted` oturumların olayları silinmez ama sıralamaya katılmaz.

### 3.15 `HostSession`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `competition_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `token_hash` | CHAR(64) | NOT NULL, UNIQUE; ham token'ın SHA-256 hex özeti |
| `label` | VARCHAR(60) | NULL; cihaz adı (istemci gönderir, ör. "Sahne tableti") |
| `expires_at` | TIMESTAMPTZ | NOT NULL; oluşturma + 12 saat; her istekte kalan süre 1 saatin altındaysa +12 saat kayar, mutlak üst sınır oluşturma + 48 saat |
| `last_seen_at` | TIMESTAMPTZ | NOT NULL; en fazla dakikada bir yazılır |
| `revoked_at` | TIMESTAMPTZ | NULL |
| `ip`, `user_agent` | VARCHAR(64), VARCHAR(200) | denetim için; UA kısaltılır |
| `created_at` | | |

- Yarışma başına aynı anda en fazla 3 geçerli host oturumu. 4.'sü açılınca `last_seen_at`'i en eski olan iptal edilir ve ona SSE `revoked` olayı gider.
- PIN değişince o yarışmanın tüm host oturumları aynı transaction'da iptal edilir.
- Host PIN'i `Competition.host_pin_hash` alanındadır (§3.3, §9.3).

**`HostPINAttempt` (`host_pin_attempts`)** — (yarışma, istemci) başına hatalı PIN sayacı (§9.3): `competition_id` (UUID, FK ON DELETE CASCADE) + `client_key` (VARCHAR(64); IPv4 adresi ya da IPv6 /64 öneki) birleşik PK; `failed_count` INTEGER NOT NULL DEFAULT 0; `locked_until` TIMESTAMPTZ NULL; `updated_at`. Başarılı girişte o istemcinin satırı, PIN yeniden belirlenince/kaldırılınca yarışmanın tüm satırları silinir; kilidi bitmiş ve 24 saattir dokunulmamış satırlar hatalı denemelerde budanır.

### 3.16 `PlayerDevice`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `team_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `competition_id` | UUID | NOT NULL; FK ON DELETE CASCADE (sorgu kolaylığı) |
| `token_hash` | CHAR(64) | NOT NULL, UNIQUE |
| `label` | VARCHAR(40) | NULL |
| `last_seen_at` | TIMESTAMPTZ | NOT NULL |
| `revoked_at` | TIMESTAMPTZ | NULL |
| `created_at` | | |

- Grup başına en fazla 5 geçerli cihaz. 6. katılım 409 `team_device_limit`; admin/host bir cihazı iptal edebilir.
- Grup kodu döndürülünce (rotate) o grubun tüm cihazları iptal edilir.
- Token, yarışma `finished`/`archived` olduktan 24 saat sonra geçersizdir.

### 3.17 `DisplayKey`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `competition_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `key_hash` | CHAR(64) | NOT NULL, UNIQUE |
| `label` | VARCHAR(60) | NULL |
| `created_by_type`, `created_by_id` | VARCHAR(8), UUID | `admin` ya da `host` |
| `revoked_at` | TIMESTAMPTZ | NULL |
| `last_seen_at` | TIMESTAMPTZ | NULL |
| `created_at` | | |

- Yarışma başına en fazla 5 geçerli anahtar. Ham anahtar yalnızca oluşturma yanıtında bir kez döner.

### 3.18 `SessionTransition` (geçiş log'u ve idempotency)

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `session_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `version_after` | BIGINT | NOT NULL |
| `action` | VARCHAR(24) | NOT NULL; §4.3'teki eylem adı ya da `system_deadline` |
| `from_status`, `to_status` | VARCHAR(16) | NOT NULL |
| `params` | JSONB | NULL; ör. `{"seconds": 10}` |
| `actor_type`, `actor_id` | VARCHAR(8), UUID | `host` / `system` / `admin` |
| `request_id` | UUID | NULL; host'un gönderdiği; UNIQUE(`session_id`, `request_id`) |
| `created_at` | | |

- Yalnızca ekleme yapılır; denetim ve "son eylem" gösterimi için kullanılır.

### 3.19 İlişki özeti

```
User ──(created_by)── Competition ──< Stage ──< Question ──< Option
                         │   │          │            └── MediaAsset (audio, image)
                         │   │          └──< StageTeam >── Team ── MediaAsset (logo)
                         │   └── Theme ──< ThemeAsset ── MediaAsset
                         ├──< Team ──< PlayerDevice
                         ├──< HostSession
                         ├──< DisplayKey
                         └──< GameSession ──< SessionQuestion ──< Answer
                                   │                 └──< ScoreEvent
                                   └──< SessionTransition
```

Yarışma silme (`DELETE /competitions/:id`): yalnızca `status ∈ (draft, ready, finished, archived)` ve açık oturum yokken; tek transaction'da `SET LOCAL sorla.allow_purge = 'on'` sonrası CASCADE. `live` iken 409 `competition_live`. İstek gövdesinde `{"confirm_title": "<varsayılan dildeki başlık>"}` zorunludur (yanlışsa 400 `confirmation_mismatch`).

---

## 4. Oyun Durum Makinesi

### 4.1 Durumlar

| Durum | Anlamı | Display'de | Cevap kabulü |
|---|---|---|---|
| `lobby` | Oturum açık, gruplar bağlanıyor | Gruplar ve bağlantı durumları, katılım talimatı | Yok |
| `question_shown` | Soru ve şıklar görünür, süre başlamadı | Soru, şıklar, sorunun sesi çalınabilir | Yok |
| `answering` | Pencere açık, geri sayım işliyor | Geri sayım, hangi grup cevapladı (şıksız) | `player` (mod izin veriyorsa, son tarihe kadar) ve `host` |
| `paused` | Pencere donduruldu | "Duraklatıldı", kalan süre sabit | Yalnızca `host` |
| `locked` | Pencere kapandı, cevap açılmadı | "Süre doldu", kim cevapladı | Yalnızca `host` (geç yazım) |
| `revealed` | Doğru cevap açık, puanlar yazıldı | Doğru şık, grupların seçimleri, açıklama, soru puanları | Yok |
| `scoreboard` | Ara skor tablosu | Sıralama | Yok |
| `stage_results` | Etap bitti, sıralama hesaplandı, kesinleşmedi | Final sıralaması, ilerleyenler (eşitlik varsa "karar bekleniyor") | Yok |
| `finished` | Etap kesinleşti (son durum) | Final sıralaması, ilerleyenler | Yok |
| `aborted` | Oturum iptal edildi (son durum) | "Oturum sonlandırıldı" | Yok |

Sunucu durumları yalnızca bunlardır. Display'in etap girişi/logo ekranı ve yarışma finali ayrı sunucu durumu **değildir**; istemci bunları mevcut durumlardan türetir: etap girişi = oturumun `lobby` görünümü ve etap geçişleri sırasında `scoreboard`/`stage_results` görünümleri, yarışma finali = son etabın `finished` görünümü (yarışma `finished` ise). Görünüm adları ve PC durumu → ekran eşlemesi DESIGN.md'dedir.

### 4.2 Diyagram

```mermaid
stateDiagram-v2
    [*] --> lobby: create_session (host)
    lobby --> question_shown: show_question
    question_shown --> answering: start_timer
    question_shown --> scoreboard: skip
    answering --> locked: close / süre doldu (system)
    answering --> paused: pause
    paused --> answering: resume
    paused --> locked: close
    answering --> revealed: reveal (önce kapatır)
    paused --> revealed: reveal (önce kapatır)
    locked --> revealed: reveal
    locked --> answering: reopen
    answering --> scoreboard: skip
    paused --> scoreboard: skip
    locked --> scoreboard: skip
    revealed --> scoreboard: show_scoreboard
    revealed --> question_shown: show_question
    scoreboard --> question_shown: show_question
    revealed --> stage_results: end_stage
    scoreboard --> stage_results: end_stage
    stage_results --> scoreboard: reopen_stage
    stage_results --> finished: finalize
    lobby --> aborted: abort
    question_shown --> aborted: abort
    answering --> aborted: abort
    paused --> aborted: abort
    locked --> aborted: abort
    revealed --> aborted: abort
    scoreboard --> aborted: abort
    stage_results --> aborted: abort
    finished --> [*]
    aborted --> [*]
```

### 4.3 Geçiş tablosu

Tüm host eylemleri `POST /api/v1/host/game/:sessionId/actions/:action` ile yapılır (§8.9). Gövde her zaman `{"from_version": <int>, "request_id": "<uuid>", ...parametreler}` içerir.

| Eylem | Kaynak durum(lar) | Hedef | Tetikleyen | Ön koşul / yan etki |
|---|---|---|---|---|
| `create_session` | — | `lobby` | host | `POST /host/game/sessions {stage_id}`. Yarışma `ready` ya da `live`; etap `pending`; önceki etap (varsa) `completed`; açık oturum yok; etapta ≥ 2 `active` grup. Etap → `live`, yarışma → `live`. |
| `show_question` | `lobby`, `revealed`, `scoreboard` | `question_shown` | host | Parametre `question_id` isteğe bağlı; yoksa etapta `position` sırasıyla henüz `SessionQuestion`'ı olmayan ilk soru, o da yoksa ilk `skipped` soru. Hiç soru kalmadıysa 409 `no_questions_left`. `SessionQuestion` oluşturulur (`status = shown`, `answer_mode`, `points`, `correct_option_id`, `scoring_rule` dondurulur). |
| `start_timer` | `question_shown` | `answering` | host | `answers_open_at = now`, `deadline_at = now + time_limit_sec`; `sq.first_opened_at` boşsa `now`; `sq.status = answering`. Sistem zamanlayıcısı kurulur. |
| `pause` | `answering` | `paused` | host | `paused_remaining_ms = max(0, deadline_at - now)`; `deadline_at = NULL`. Kalan < 500 ms ise 409 `too_late_to_pause`. |
| `resume` | `paused` | `answering` | host | `deadline_at = now + paused_remaining_ms`; `paused_remaining_ms = NULL`. |
| `add_time` | `answering`, `paused` | aynı | host | Parametre `seconds` 5–120. `answering`: `deadline_at += seconds`; `paused`: `paused_remaining_ms += seconds*1000`. Sorunun toplam ek süresi en fazla 300 sn (aşarsa 409 `time_extension_limit`). |
| `close` | `answering`, `paused` | `locked` | host | `deadline_at = min(deadline_at, now)` (paused'da `now`); `sq.closed_at = now`; `sq.status = locked`. |
| `system_deadline` | `answering` | `locked` | sistem | `now ≥ deadline_at + ANSWER_GRACE_MS` olduğunda (§4.5). |
| `reopen` | `locked` | `answering` | host | Parametre `seconds` 5–120. Yalnızca soru hiç açılmadıysa (`sq.revealed_at IS NULL`). `deadline_at = now + seconds`. Ek süre sınırına sayılır. |
| `reveal` | `answering`, `paused`, `locked` | `revealed` | host | Açıksa önce pencereyi kapatır (`close` ile aynı yan etkiler, ayrı `SessionTransition` satırı). Puanlama aynı transaction'da çalışır (§6.3); `sq.status = revealed`, `revealed_at = now`, `scoring_generation += 1`. |
| `show_scoreboard` | `revealed` | `scoreboard` | host | — |
| `skip` | `question_shown`, `answering`, `paused`, `locked` | `scoreboard` | host | `sq.status = skipped`; varsa geçerli cevapların hepsi `voided_at = now`, `void_reason = 'question_skipped'`. Puan olayı yoktur (henüz puanlanmadı). Display bu soruda doğru cevabı **göstermez**. |
| `void_question` | `revealed`, `scoreboard`, `stage_results` | aynı | host | Parametre `sq_id` (oturumdaki revealed bir soru), `reason`. O sorunun geri alınmamış tüm `answer` olayları için `reversal` olayı yazılır; `sq.status = voided`. Durum değişmez, `version` artar. |
| `rekey` | `revealed`, `scoreboard`, `stage_results` | aynı | host | Parametre `sq_id`, `correct_option_id` (aynı soruya ait, mevcut doğru şıktan farklı), `reason`. Sorunun geri alınmamış `answer` olayları geri alınır, `sq.correct_option_id` güncellenir, `scoring_generation += 1`, kural yeniden çalıştırılır. `Option.is_correct` (içerik) aynı transaction'da güncellenir. |
| `set_locale` | `lobby`, `question_shown`, `revealed`, `scoreboard`, `stage_results` | aynı | host | Parametre `locale` ∈ `content_locales`. `answering`/`paused`/`locked` iken 409 `not_allowed_during_answering`. |
| `set_players_enabled` | `lobby`, `revealed`, `scoreboard` | aynı | host | Parametre `enabled`. Sonraki gösterilen sorudan itibaren etkili. |
| `end_stage` | `revealed`, `scoreboard` | `stage_results` | host | Gösterilmemiş sorular olduğu gibi kalır (oynanmadı). Sıralama hesaplanır ve yanıtta döner (§6.6). En az bir `revealed` soru yoksa 409 `no_scored_questions`. |
| `reopen_stage` | `stage_results` | `scoreboard` | host | Yanlışlıkla bitirmeyi geri alır; `tie_resolution` temizlenir. |
| `finalize` | `stage_results` | `finished` | host | Kesme noktasında çözülmemiş eşitlik varsa `tie_resolution` parametresi zorunludur (§6.6), yoksa 409 `tie_unresolved`. `StageTeam.status/final_rank` yazılır; etap → `completed`; ilerleyen gruplar sonraki etabın `StageTeam`'ine eklenir; `carry_points` ise `carry_in` olayları sonraki etabın oturumu açılınca yazılır (§6.5). Son etapsa yarışma → `finished`. |
| `abort` | sonlu olmayan her durum | `aborted` | host, admin | Gövdede `{"confirm": "ABORT"}`. Etap → `pending` (oturum yeniden açılabilir); oturumun puan olayları kalır ama hiçbir sıralamaya katılmaz. Tüm player cihazları geçerliliğini korur. |

Bir eylem tablodaki kaynak durumlar dışında çağrılırsa 409 `invalid_transition` (yanıt gövdesinde değil; istemci `GET state` ile güncel durumu çeker).

### 4.4 İyimser kilit ve idempotency

- Her host eylemi transaction içinde `SELECT … FROM game_sessions WHERE id = ? FOR UPDATE` ile oturum satırını kilitler.
- **Tekrar (idempotent replay):** Aynı `request_id` ile `SessionTransition` satırı varsa eylem tekrar uygulanmaz; 200 + güncel host durumu döner. Ağ kopması sonrası yeniden deneme bu yolla güvenlidir.
- **Sürüm çatışması:** `from_version ≠ session.version` ise:
  - Eylemin hedef durumu ile güncel durum aynıysa ve eylem durum değiştiren bir eylemse (ör. iki host cihazı aynı anda `reveal`) → 200 + güncel durum, yeni geçiş yazılmaz, yanıtta `"applied": false`.
  - Diğer hâller → 409 `version_conflict`. Host arayüzü güncel durumu çeker ve kullanıcıya "Durum başka bir cihazdan değişti" gösterir; eylemi otomatik yeniden denemez.
- Parametreli, durum değiştirmeyen eylemler (`add_time`, `void_question`, `rekey`, `set_locale`, `set_players_enabled`) için sürüm eşleşmesi zorunludur (aksi hâlde aynı eylem iki kez uygulanabilir).
- `request_id` biçimsizse 400 `invalid_request_id`.
- **Kilit sırası (ölü kilit önlemi):** aynı transaction'da birden çok satır kilitleyen her yol sabit sırayı izler: **yarışma → etap(lar) → oturum**. Yarışma ve etap `SELECT … FOR NO KEY UPDATE` ile kilitlenir (kilitleyiciler birbirini dışlar; alt tablolara satır eklerken FK denetiminin aldığı KEY SHARE ile çakışmaz). Etap/yarışma satırı yazan oturum eylemleri (`finalize`, `abort`) oturumdan ÖNCE yarışmayı ve etabı kilitler; stüdyo içerik düzenlemeleri (soru, etap-grup, withdraw, içe aktarma) etaptan önce yarışmayı kilitler; `create_session` yarışma → etap sırasıyla kilitler. Birden çok etap aynı anda kilitlenecekse kimlik sırasıyla kilitlenir.
- **Yeniden denenebilir DB hataları:** PostgreSQL ölü kilit (`40P01`) ya da serileştirme hatası (`40001`) alan transaction kısa, artan, rastgele beklemeyle baştan çalıştırılır (toplam en çok 3 deneme; transaction gövdesi yeniden çalıştırılabilir yazılır). Denemeler tükenirse hata tek yerde (`services.Code`) 409 `version_conflict` koduna eşlenir; 500 dönmez. İstemci davranışı yukarıdaki sürüm çatışmasıyla aynıdır (durumu yenile, yeniden dene).

### 4.5 Sunucu saatine dayalı zamanlayıcı

- Karar kuralı: `player` kaynaklı bir cevap ancak `received_at ≤ deadline_at + ANSWER_GRACE_MS` ise kabul edilir. `received_at`, isteği işleyen handler'ın transaction'a girmeden önce aldığı `time.Now()` değeridir (veritabanı kilidi beklenirken geçen süre cevabın aleyhine sayılmaz). `ANSWER_GRACE_MS` yapılandırılabilir, varsayılan 250, aralık 0–1000; ağ gecikmesini telafi eder ve display'deki geri sayımda **gösterilmez**.
- İstemci saati hiçbir karara girmez. Her durum yanıtı `server_now` (RFC 3339, ms hassasiyetli) içerir; istemci `offset = server_now - (istek_gönderim + istek_dönüş)/2` hesaplar ve geri sayımı `deadline_at - (Date.now() + offset)` ile çizer. Bu yalnızca görseldir.
- **Otomatik kapanış:** `start_timer`, `resume`, `add_time`, `reopen` sonrası servis, oturum için tek bir `time.AfterFunc` kurar (önceki iptal edilir; oturum kimliğiyle anahtarlı bellek içi harita). Tetiklendiğinde oturumu kilitler, `status = answering` ve `now ≥ deadline_at + ANSWER_GRACE_MS` ise `locked`'a geçirir (`actor_type = system`, `action = system_deadline`); değilse (süre uzatılmış) yeniden kurar.
- **Tembel kontrol:** Zamanlayıcı kaçsa bile her okuma ve cevap isteği `answering` durumunda `now > deadline_at + ANSWER_GRACE_MS` görürse aynı kapanışı yapar. Böylece doğruluk zamanlayıcıya bağlı değildir.
- **API yeniden başlatma:** Başlangıçta `answering` durumundaki oturumlar taranır: süresi geçmişse kapatılır, geçmemişse zamanlayıcı kurulur. `paused` oturumlara dokunulmaz.
- Veritabanı saati ile API saati arasında fark olmaması için tüm zaman damgaları **API'nin** `time.Now().UTC()` değeriyle yazılır; `DEFAULT now()` yalnızca `created_at` için kullanılır.

### 4.6 Etkin cevap modu

```
etkin_mod = question.answer_mode ?? stage.answer_mode ?? competition.answer_mode
eğer session.players_enabled == false → etkin_mod = "host"
```
Soru gösterildiği anda hesaplanıp `SessionQuestion.answer_mode`'a yazılır ve o soru boyunca değişmez.

| Etkin mod | `player` cevabı | `host` cevabı |
|---|---|---|
| `players` | `answering`, süre içinde | Kabul edilmez (409 `answer_mode_forbids_host`); host yalnızca `override` ile düzeltme yapabilir (§4.7) |
| `host` | Kabul edilmez (409 `answer_mode_forbids_players`) | `answering`, `paused`, `locked` |
| `both` | `answering`, süre içinde | `answering`, `paused`, `locked` |

### 4.7 Cevap kabulü, çift gönderim ve eşzamanlılık

Player cevabı (`POST /play/answers {sq_id, option_id, request_id}`) sırası:
1. Token → cihaz → grup; cihaz iptalse 401.
2. `request_id` için mevcut satır varsa: aynı `team_id` ise 200 + o cevap (idempotent); başka grubunsa 409 `request_id_reused`.
3. Oturum satırı `FOR SHARE` ile okunur (host geçişleri `FOR UPDATE` aldığı için reveal ile yarışamaz).
4. Sırasıyla kontrol: `sq_id == session.current_sq_id` (değilse 409 `question_not_current`); `status == answering` (değilse 409 `answer_window_closed`, paused ise 409 `game_paused`); `received_at ≤ deadline_at + grace` (değilse 409 `answer_window_closed`); etkin mod player'a izin veriyor; grup bu etapta `active` (değilse 403 `team_not_in_stage`); şık bu soruya ait.
5. `INSERT`; kısmi benzersiz indeks çakışırsa 409 `already_answered` (yanıt gövdesi `{"success":false,"error":"already_answered","option_id":"…"}`: grubun mevcut cevabının `option_id`'si **üst düzey** alandır, `data` içinde değil; bu, grubun kendi bilgisidir, sızıntı değildir).
6. `version += 1`, SSE `changed`.

Kararlar:
- **Cevap değiştirme yok:** İlk kabul edilen cevap kesindir (karar S05). Aynı grubun farklı `request_id` ile ikinci gönderimi 409 `already_answered` alır. Play'de "cevabı değiştir/geri al" yoktur ve bunu açan bir ayar bulunmaz; grubun cevabını yalnızca host düzeltebilir (aşağıda override/silme).
- **Aynı grubun iki cihazı:** İlk `INSERT` kazanır; ikinci cihaz 409 `already_answered` alır ve arayüz grubun cevabını gösterir.
- **Host ve player aynı anda (`both`):** Aynı kısmi indeks yarışı çözer. Kaybeden taraf 409 `already_answered` alır. Host arayüzü mevcut cevabı gösterir ve "Değiştir" (override) sunar.
- **Host override:** `PUT /host/game/:sid/answers/:teamId {sq_id, option_id, reason, request_id}`; `revealed` öncesi her durumda (`question_shown` hariç) izinli, tüm modlarda. Tek transaction: mevcut geçerli cevap `voided_at = now`, yeni satır `source = host`. `revealed` sonrası cevap değiştirilemez (409 `already_revealed`); düzeltme `manual` puan olayıyla yapılır.
- **Host cevap silme:** `DELETE /host/game/:sid/answers/:teamId?sq_id=…` (gövdede `reason`); `revealed` öncesi. Grup (mod izin veriyor ve pencere açıksa) yeniden cevap verebilir.

### 4.8 Geri alma kuralları (özet)

| Hata | Geri alma yolu | Kısıt |
|---|---|---|
| Süre erken kapandı | `reopen` | Cevap açılmadıysa |
| Yanlış soru gösterildi | `skip` | Cevap açılmadıysa; soru sonra yeniden gösterilebilir |
| Cevap yanlış girildi (host) | override / delete | Cevap açılmadıysa |
| Cevap anahtarı yanlıştı | `rekey` | Etap kesinleşmediyse |
| Soru iptal edilmeli | `void_question` | Etap kesinleşmediyse |
| Tekil puan hatası | `manual` olay ya da `reversal` | Etap kesinleşmediyse (§6.4) |
| Etap erken bitirildi | `reopen_stage` | `finalize` öncesi |
| Cevap açıldı ama açılmamalıydı | **Yok.** Display'e giden bilgi geri alınamaz; `void_question` ile puan etkisi kaldırılabilir. | — |
| Etap kesinleşti, hata fark edildi | **İlk sürümde yok** (S06, üretim öncesi gözden geçirilecek); admin sonuçları dışa aktarıp elle düzeltir. | — |

### 4.9 Host bağlantısı kopması

- Oyun durumu sunucudadır; host'un bağlantısının kopması durumu değiştirmez. `answering` iken süre işlemeye devam eder ve otomatik kapanır; başka hiçbir geçiş kendiliğinden olmaz (`locked`'ta beklenir).
- Sunucu, oturumun host SSE akışı sayısını tutar. Sayı 0 olduktan **15 sn** sonra display ve play durumunda `host_connected: false` görünür (display küçük bir "Sunucu bağlantısı bekleniyor" göstergesi çizer). Bağlantı gelince anında `true`.
- Host aynı token'la yeniden bağlanınca `GET /host/game/state` tüm durumu (doğru cevap ve cevaplar dahil) döner; arayüz kaldığı yerden devam eder.
- Token kaybolduysa (cihaz bozuldu) başka cihazda PIN girilir; yeni host oturumu mevcut oyun oturumunu yönetir (oyun oturumu host oturumuna bağlı değildir).
- Host'un gönderdiği eylem yanıtı ulaşmadıysa aynı `request_id` ile yeniden gönderilir (§4.4).

---

## 5. Cevap Sızıntısı Koruması

Kural (CLAUDE.md): doğru cevap, host "cevabı aç" demeden `play` ve `display` istemcilerine hiçbir yanıtta, SSE olayında veya log çıktısında gönderilmez. Uygulama yöntemi:

- Play ve display yanıtları **ayrı DTO tipleriyle** üretilir (`dto.PlayState`, `dto.DisplayState`); `models.Option`/`models.Question` bu uçlarda asla doğrudan JSON'a çevrilmez. `Option.IsCorrect` modelde `json:"-"` etiketlidir; admin ve host DTO'ları doğruluğu açık bir alanla taşır.
- DTO üreticileri (`services/projection`) tek yerde, duruma göre alan doldurur. Alan "boş/false" değil **hiç yok**tur (JSON'da anahtar bulunmaz); böylece `is_correct: false` gibi anahtar varlığından çıkarım yapılamaz.
- SSE olayları veri taşımaz (§7); sızıntı yüzeyi yalnızca durum uçlarıdır.

### 5.1 Alan görünürlük tablosu

Gösterim: ✔ = döner, ✘ = anahtar yok, "kendi" = yalnızca isteyen grubunki.

| Alan | Display (`lobby`) | Display (`question_shown`/`answering`/`paused`/`locked`) | Display (`revealed`) | Display (`scoreboard`, `stage_results`, `finished`) | Play (`question_shown`…`locked`) | Play (`revealed`) | Host (her durum) |
|---|---|---|---|---|---|---|---|
| Oturum durumu, `version`, `server_now`, `deadline_at`, `remaining_ms` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Soru sırası (`ordinal`) ve etaptaki toplam soru sayısı | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Geçerli soru metni, metin/pasajı (`passage`) ve görseli | ✘ | ✔ | ✔ | ✘ | ✔ (`players_enabled` ise) | ✔ | ✔ |
| Şıkların `id`, etiketi, metni | ✘ | ✔ | ✔ | ✘ | ✔ (`players_enabled` ise) | ✔ | ✔ |
| Soru ve şık ses URL'leri (`audio_url`), temanın `sound_*` varlık URL'leri | ✘ (tema sesleri ✔) | ✔ | ✔ | ✘ (tema sesleri ✔) | ✘ | ✘ | ✘ |
| Şıkların `is_correct` / `correct_option_id` | ✘ | ✘ | ✔ | ✘ | ✘ | ✔ | ✔ |
| `explanation` | ✘ | ✘ | ✔ | ✘ | ✘ | ✔ | ✔ |
| Henüz gösterilmemiş soruların herhangi bir alanı (kimlik dahil) | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | Yalnızca sıradaki sorunun önizlemesi (metin + doğru şık) |
| Grup başına "cevapladı mı" | ✘ | ✔ | ✔ | ✘ | ✘ (yalnızca "kendi") | ✘ | ✔ |
| Grup başına seçilen şık | ✘ | ✘ | ✔ | ✘ | "kendi" | "kendi" + doğru/yanlış | ✔ (canlı) |
| Cevap kaynağı (`player`/`host`) ve `response_ms` | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✔ |
| Şık başına cevap sayısı | ✘ | ✘ | ✔ | ✘ | ✘ | ✘ | ✔ |
| Toplam puan ve sıralama | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Bu soruda kazanılan puan (grup başına) | ✘ | ✘ | ✔ | ✔ (son soru) | ✘ | "kendi" | ✔ |
| Puan olayı listesi (`reason` dahil) | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✔ |
| `skipped` sorunun doğru cevabı | ✘ | ✘ | — | ✘ | ✘ | — | ✔ |
| `voided` sorunun içeriği | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✔ |
| Grupların katılım kodu | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ (yalnızca admin) |
| `host_connected` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |

Notlar:
- Ses yalnızca display'de çalar (S25): play ve host hiçbir ses URL'si almaz, ses indirmez; `PlayState` ve `HostState`'te `audio_url` alanı yoktur ve `theme.assets` içinde `sound_*` anahtarları bulunmaz.
- "Play" sütunu, `players_enabled = false` iken soru içeriği yerine `{"players_disabled": true}` döner; grup yalnızca kendi puanını ve sıralamayı görür.
- Play istemcisi geçerli soru `revealed` olduktan sonra bile önceki sorulara ait ayrıntı almaz; yalnızca geçerli soru.
- Host yanıtı her zaman doğru cevabı içerir; host ekranının projeksiyona yansıtılmaması kullanıcı sorumluluğudur ve host arayüzü doğru şıkkı varsayılan olarak bulanık gösterir, dokununca açar (DESIGN.md).

### 5.2 Diğer sızıntı yüzeyleri

- **Medya:** Şık sesleri doğruluk bilgisi taşımamalıdır; dosya adı `storage_key` rastgeledir ve `original_name` play/display'e hiç dönmez. Ön yükleme yapılmaz: play/display bir sorunun medya URL'sini yalnızca o soru `question_shown` olduğunda alır.
- **Önbellek:** Play/display/host JSON yanıtları `Cache-Control: no-store`.
- **Loglar:** İstek logu yalnızca yöntem, rota şablonu, durum kodu, süre, istek kimliği yazar; gövde yazılmaz. Servis loglarında `correct_option_id`, `is_correct`, şık metni alanları hiçbir seviyede yazılmaz (`slog` için izinli alan listesi; CODING_RULES.md). Host eylem logu yalnızca eylem adı ve sürümü yazar.
- **Hata yanıtları:** `already_answered` yalnızca grubun kendi `option_id`'sini döner; doğruluk bilgisi yoktur.
- **Zamanlama yan kanalı:** Cevap kabul yolunda doğru/yanlış dalı yoktur (doğruluk reveal'da hesaplanır), bu yüzden yanıt süresi doğruluğa göre değişmez.
- **Option kimlikleri:** v4 rastgele; doğru şık her zaman ilk oluşturulan değildir (şıklar tek istekte yazılsa bile kimlikler rastgele olduğundan sıradan çıkarım yapılamaz).

### 5.3 Kabul kriterleri (entegrasyon testleri, `backend/internal/controllers/leak_test.go`)

1. **L1 – Alan izin listesi:** Her play ve display durum ucunun yanıtı, §5.1'deki her durumda üretilir ve JSON anahtar kümesi duruma özgü izin listesine (`testdata/leak_allowlist.json`) birebir eşit olmalıdır. İzin listesinde olmayan bir anahtar testi kırar. Kapsanan durumlar: `lobby`, `question_shown`, `answering`, `paused`, `locked`, `revealed`, `scoreboard`, `stage_results`, `finished`, `aborted`; ayrıca `players_enabled=false`.
2. **L2 – Değer taraması:** `revealed` öncesi her durumda play ve display yanıtlarının ham baytlarında şu dizgeler geçmemelidir: `"is_correct"`, `"correct_option_id"`, `"explanation"`, sorunun `explanation` metninin herhangi bir dildeki değeri. (Doğru şıkkın `id`'si şık listesinde zaten bulunduğu için değer taraması kimlik üzerinden yapılmaz; L1 bunu kapsar.)
3. **L3 – Gelecek sorular:** Etapta 3 soru varken 1. soru `revealed` durumundayken play ve display yanıtlarında 2. ve 3. sorunun `id`'si, metni ve şık `id`'leri geçmemelidir.
4. **L4 – Skip:** `skip` edilen soru için sonraki `scoreboard` ve sonraki sorunun `question_shown` durumunda play/display yanıtında o sorunun `correct_option_id`'si ve şık doğruluğu bulunmamalıdır.
5. **L5 – SSE:** Bir test oturumunda tam akış (lobby → … → finished) boyunca display ve play SSE akışından okunan her olayın `data` alanı yalnızca `{"v": <int>}` ya da `{"v": <int>, "reason": "revoked"}` şemasına uymalıdır.
6. **L6 – Hata yanıtları:** `already_answered`, `answer_window_closed`, `question_not_current` hata gövdeleri L2'deki dizgeleri içermemelidir.
7. **L7 – Log:** Test, `slog` çıktısını belleğe yönlendirir; tam akış boyunca log satırlarında doğru şıkkın metni (herhangi bir dilde) ve `is_correct` / `correct_option_id` anahtarları geçmemelidir.
8. **L8 – Yeni uç koruması:** Router üzerinde `/api/v1/play/*` ve `/api/v1/display/*` altında kayıtlı her GET rotasının L1 test tablosunda karşılığı olmalıdır; olmayan rota testi kırar (yeni uç eklendiğinde sızıntı kararı zorunlu olur).
9. **L9 – Frontend:** Playwright testi display sayfasının DOM'unda ve ağ yanıtlarında `revealed` öncesi doğru şıkkı işaretleyen hiçbir sınıf/öznitelik (`data-correct`) bulunmadığını doğrular.

---

## 6. Puanlama

### 6.1 Eklenti arayüzü (`pkg/scoring`)

```go
package scoring

// Rule, bir sorunun cevaplarından puan değişimleri üretir.
// Saf ve deterministik olmalıdır: G/Ç, saat, rastgelelik yok.
// Aynı girdi her zaman aynı çıktıyı verir (rekey ve testler buna dayanır).
type Rule interface {
	// ID kural kimliği + sürümüdür, ör. "fixed@1". ScoreEvent.rule_id'ye yazılır.
	// Davranış değişirse sürüm artar; eski oturumlar eski sürümle değil,
	// yazıldıkları olaylarla temsil edilir.
	ID() string
	// Key, Stage.scoring_rule'da saklanan kısa addır, ör. "fixed".
	Key() string
	Score(in Input) ([]Delta, error)
}

type Input struct {
	QuestionPoints  int           // SessionQuestion.points
	TimeLimit       time.Duration // soru süresi
	CorrectOptionID uuid.UUID
	FirstOpenedAt   *time.Time    // pencere hiç açılmadıysa nil (host modu)
	Teams           []uuid.UUID   // etapta active gruplar
	Answers         []AnswerView  // yalnızca geçerli (voided olmayan) cevaplar
}

type AnswerView struct {
	TeamID     uuid.UUID
	OptionID   uuid.UUID
	Source     string         // "player" | "host"
	ResponseMS *int           // host kaynaklıda nil
}

type Delta struct {
	TeamID uuid.UUID
	Points int // 0 olan değişimler döndürülmez
}

// Registry: Key → Rule. Uygulama başlangıcında doldurulur; çalışma anında değişmez.
type Registry interface {
	Get(key string) (Rule, bool)
	Keys() []string
}
```

- Kural `Delta.Points == 0` döndürmez; döndürürse servis hata loglar ve o değişimi atar (CHECK `delta <> 0` ile de korunur).
- Kural hata dönerse `reveal` transaction'ı geri alınır ve 500 (`RespondInternal`); durum `locked`'ta kalır.
- Etap ayarlarında seçilebilir kurallar `GET /scoring-rules` ile listelenir (yalnızca `Keys()`).

### 6.2 İlk sürüm kuralı: `fixed@1`

- Cevabı `CorrectOptionID`'ye eşit olan her gruba `+QuestionPoints`.
- Yanlış cevap ve cevapsızlık: değişim yok.
- Kaynak (`player`/`host`) ve süre etkisizdir.
- Sonra eklenecek örnekler (ilk sürümde yok): `negative@1` (yanlışa `-QuestionPoints/2`, aşağı yuvarlanmış), `speed@1` (hız bonusu; yalnızca `player` kaynaklı cevaplarda).

### 6.3 ScoreEvent akışı

`reveal` transaction'ı (oturum satırı `FOR UPDATE`):
1. Pencere açıksa kapatılır.
2. `sq.scoring_generation += 1` (yeni değer `g`).
3. Geçerli cevaplar ve etap grupları okunur; `Rule.Score` çağrılır.
4. Her `Delta` için `ScoreEvent{kind: answer, delta, rule_id, idempotency_key: "answer:{sq}:{team}:g{g}", actor_type: system}` eklenir. Benzersiz anahtar çakışırsa (aynı reveal iki kez) transaction geri alınır ve §4.4'teki idempotent yanıt döner.
5. `sq.status = revealed`, `session.status = revealed`, `version += 1`, `SessionTransition` yazılır.
6. Commit sonrası SSE `changed`.

### 6.4 Düzeltme ve geri alma

- **Manuel düzeltme:** `POST /host/game/:sid/score-adjustments {team_id, delta, reason, request_id}`; `delta` −10000..10000, sıfır değil; `reason` 1–200 rune. Etap kesinleşmediyse (`stage_results` dahil) her durumda. Olay `kind = manual`, `sq_id` NULL ya da isteğe bağlı `sq_id`.
- **Tekil geri alma:** `POST /host/game/:sid/score-events/:eventId/reverse {reason, request_id}`. Olay bu oturuma ait olmalı, `reversal` olmamalı, daha önce geri alınmamış olmalı (`reverses_event_id` UNIQUE; çakışma 409 `already_reversed`). `carry_in` olayları geri alınabilir (bir grubun taşınan puanını sıfırlamak için).
- **Soru iptali / anahtar düzeltme:** §4.3 `void_question`, `rekey`. Ters kayıtlar `actor_type = host`, `reason` host'un yazdığı metin.
- Etap `finished` olduktan sonra puan olayı eklenemez (409 `stage_finalized`).
- Sıralama her zaman `SUM(delta)` ile hesaplanır; önbelleğe alınmış toplam alan yoktur. Gerekirse (S07) `version` anahtarlı bellek içi önbellek eklenir.

### 6.5 Puan taşıma

- Etap N `finalize` edildiğinde, `advance_count` doluysa ilk `advance_count` grup (eşitlik çözümüyle birlikte) N'de `advanced`, kalanlar `eliminated` olur; ilerleyenler N+1'in `StageTeam`'ine `entry = advanced` ile eklenir (zaten varsa — admin elle eklemişse — satır korunur, `entry` değişmez).
- `carry_points = true` ise N+1 için **oturum açılırken** (`create_session`) her ilerleyen gruba `ScoreEvent{kind: carry_in, delta: N'deki toplam, idempotency_key: "carry:{N+1 stage_id}:{team}"}` yazılır; toplam 0 ise olay yazılmaz. N+1'in oturumu iptal edilip yeniden açılırsa `carry_in` yeni oturuma tekrar yazılır (anahtar etap bazlı olduğu için çakışır) — bu yüzden anahtar biçimi oturum değil etap bazlıdır ve sıralama sorgusu `carry_in` olaylarını **oturumdan bağımsız**, etap bazında toplar. Kesin formül:

```
toplam(grup, etap) = Σ delta WHERE stage_id = etap AND team_id = grup
                     AND (kind = 'carry_in'
                          OR (kind = 'reversal' AND reverses_event_id → kind = 'carry_in')
                          OR session_id = etabın aborted olmayan son oturumu)
```

- Negatif toplam taşınır (ilk sürüm kuralında negatif oluşamaz, manuel düzeltmeyle oluşabilir).
- `advance_count` boşsa `finalize` sonraki etabın `StageTeam`'ine kimseyi eklemez ve kimsenin durumunu değiştirmez (yalnız `final_rank` yazılır). Sonraki etapta `active` grup sayısı < 2 kalırsa (ör. `advance_count = 1`) `create_session` 409 `not_enough_teams` döner; admin bekleyen (`pending`) etabın gruplarını elle tamamlar. Hazırlık raporu bu durumu şimdilik önceden uyarmaz (yalnız ilk etabın grup sayısı denetlenir).

### 6.6 Etap sonu sıralama ve eşitlik

Sıralama anahtarları (sırayla):
1. Toplam puan (azalan).
2. Bu etapta doğru cevaplanan soru sayısı (azalan) — `revealed` ve `voided` olmayan sorularda `option_id = correct_option_id` olan geçerli cevaplar.
3. Eşit kalan gruplar aynı sıra numarasını alır (standart yarışma sıralaması: 1, 2, 2, 4).

Hız (cevap süresi) eşitlik bozucu **değildir**: host kaynaklı cevaplarda süre yoktur ve `both` modunda adaletsiz olur (S08).

İlerleme:
- `advance_count = K` için, sırası ≤ K olan gruplar ilerler, **eğer** K. ve K+1. sıradaki gruplar eşit değilse.
- Kesme noktasında eşitlik varsa (sıra numarası ≤ K olan bir grup ile > K olan bir grup aynı sırada): `stage_results` yanıtı `tie: {rank, team_ids, slots}` döner (`slots` = bu eşit gruptan kaç tanesinin ilerleyeceği). Display "Eşitlik – karar bekleniyor" gösterir.
- Host iki yoldan birini seçer:
  - **Elle karar:** `finalize {tie_resolution: {advancing_team_ids: [...]}}` — tam `slots` adet, eşit gruptan seçilmiş. `GameSession.tie_resolution`'a `{advancing_team_ids, decided_by_host_session, decided_at}` yazılır.
  - **Eşitlik sorusu:** `reopen_stage` ile `scoreboard`'a dönüp etabın henüz oynanmamış bir sorusunu gösterir (yedek soru). Bu soru normal puanlanır ve tüm grupların toplamına eklenir. Yalnızca eşit grupların cevap verdiği ayrı bir "eşitlik turu" ilk sürümde yoktur (S09).
- Eşitlik kesme noktasında değilse (ör. 5. ve 6. eşit, K = 3) karar gerekmez; `final_rank` eşit yazılır.
- `advance_count ≥ aktif grup sayısı` ise herkes ilerler.
- `withdrawn` gruplar sıralamaya ve ilerlemeye katılmaz; `final_rank` NULL kalır.

---

## 7. Gerçek Zamanlı Katman (SSE)

### 7.1 Seçim: hafif `changed` olayları

Olaylar veri taşımaz; istemci olay alınca kendi rolünün durum ucunu (`GET /…/state`) yeniden çeker. Gerekçe:
- **Sızıntı:** Rol bazlı görünürlük (§5.1) tek yerde, durum ucunun DTO üreticisinde uygulanır. Veri taşıyan olaylar her olay türü × her rol için ikinci bir izdüşüm kodu gerektirir; bu, sızıntı hatası için ikinci bir yüzey açar ve L1 testinin kapsamını ikiye katlar.
- **Toparlama:** Olay kaybı veya sıra karışıklığı veri tutarsızlığına yol açmaz; her çekme tam ve güncel durumu verir.
- **Maliyet kabul edilebilir:** Bir yarışmada en fazla ~20 grup × 5 cihaz + 5 display + 3 host ≈ 108 istemci. Bir soruda 20 cevap ≈ 20 olay; birleştirme (aşağıda) ile saniyede en fazla ~7 dalga × 108 istek, tek API için düşük yüktür. Gecikme: olay + bir HTTP turu; aynı sunucu içi ağda tipik olarak onlarca milisaniye, geri sayım `deadline_at` ile istemcide çizildiği için gecikmeden etkilenmez.

### 7.2 Uç noktalar

| Uç | Kimlik | Kanal |
|---|---|---|
| `GET /api/v1/host/game/events` | host token | Yarışma kanalı; yarışma host token'ından türetilir, sorgu parametresi yoktur (açık oturum yoksa da açılır; oturum açılınca `changed` gelir) |
| `GET /api/v1/display/events` | display anahtarı | Yarışma kanalı |
| `GET /api/v1/play/events` | player token | Yarışma kanalı + cihaz kanalı (iptal için) |

- Kimlik `Authorization: Bearer <token>` başlığıyla; frontend `fetch` + `ReadableStream` ile okur (EventSource başlık gönderemez). URL'de token yok.
- Yanıt başlıkları: `Content-Type: text/event-stream`, `Cache-Control: no-store`, `X-Accel-Buffering: no`, `Connection: keep-alive`.
- nginx'te bu üç yol için `proxy_buffering off`, `proxy_read_timeout 120s`. nginx `location` önek eşleşmesi joker desteklemediğinden düzenli ifade gerekir: `location ~ ^/api/v1/(host/game|display|play)/events$ { … }`.

### 7.3 Olay biçimi

```
id: 1842
event: changed
data: {"v":1842}

event: revoked
data: {"reason":"revoked"}

: ping
```

- `changed`: `v` = olay anındaki `GameSession.rev` (açık oturum yoksa `0`). İçerik/tema değişikliklerinde de (ör. canlıda tema logosu) gönderilir; o durumda `v` değişmeyebilir ve istemci yine çeker.
- `revoked`: token iptal edildi (cihaz iptali, kod döndürme, PIN değişikliği, display anahtarı iptali, host oturumu sınırı). İstemci token'ı siler ve giriş ekranına döner. Ardından sunucu akışı kapatır.
- `: ping` yorum satırı 20 sn'de bir.
- **Birleştirme:** Hub, kanal başına olayları 150 ms pencereyle birleştirir (pencere içindeki son `v` gönderilir). Durum geçişleri (`version` artıran değişiklikler) birleştirmeyi beklemeden anında gönderilir; yalnızca cevap kabulleri (`rev` artıran ama `version` artırmayan) birleştirilir.

### 7.4 Yeniden bağlanma ve kaçırılan olaylar

- Bağlantı açılır açılmaz sunucu güncel `v` ile bir `changed` gönderir. İstemci her `changed`'de, ayrıca her (yeniden) bağlanmada durumu çeker; bu yüzden `Last-Event-ID` başlığı okunmaz ve olay geçmişi tutulmaz. Kaçırılan olay = bir sonraki çekmede görülen güncel durum.
- İstemci, aldığı `v` mevcut önbellekteki `rev`'den küçük ya da eşitse çekmeyi atlayabilir (TanStack Query `refetch` yine de bağlanmada zorunlu).
- Akış ömrü en fazla 10 dakika; sunucu kapatır, istemci hemen yeniden bağlanır (her bağlanmada token geçerliliği yeniden denetlenir).
- İstemci 45 sn boyunca hiçbir bayt (ping dahil) almazsa bağlantıyı kendisi kapatıp yeniden kurar.
- Yeniden bağlanma gecikmesi: 0,5 sn, sonra 1, 2, 4, 8 sn (üst sınır 8 sn, ±%20 rastgele sapma).
- **Güvenlik ağı:** SSE bağlı değilken (bağlanma denemesi sürüyorken) display ve play durum ucunu 5 sn'de bir çeker.
- Akış sınırı: tüm API'de en fazla 2000 eşzamanlı akış (aşılırsa 503 `stream_limit`); cihaz/anahtar/host token başına en fazla 3 eşzamanlı akış (4.'sü en eskisini kapatır).

### 7.5 Tek replica kısıtı

- Oda modeli: oyun durumunun eşzamanlılığı veritabanı satır kilidiyle çözülür (host geçişleri oturum satırında `SELECT … FOR UPDATE`, cevap kabulü `FOR SHARE`, §4.4, §4.7); bellekte yalnızca oturum başına zamanlayıcı haritası (§4.5) ve SSE hub'ı vardır. Oturum başına tek sahip goroutine modeli yoktur.
- Hub, zamanlayıcı haritası ve hız sınırlayıcılar bellek içidir. API **tek replica** çalışır (`docker compose`'da `api` servisinde ölçekleme yok; DEPLOY.md).
- Birden çok replica gerekirse: zamanlayıcı için veritabanı tabanlı tembel kontrol (§4.5) zaten yeterlidir; hub için PostgreSQL `LISTEN/NOTIFY` (kanal adı `sorla_competition`) ve hız sınırlayıcı için paylaşılan depo gerekir. Bu ilk sürüm kapsamında değildir.

---

## 8. REST API Sözleşmesi

### 8.1 Genel

- Taban yol `/api/v1`. Gövdeler JSON (`Content-Type: application/json`), yüklemeler `multipart/form-data`, dışa aktarmalar CSV.
- Başarı: `{"success": true, "data": …}`; içerik düzenleme uçlarında zarfın yanında `"competition": {"status": "<durum>"}` da bulunur (§3.3). Hata: `{"success": false, "error": "<kod>"}`. `error` alanı **kararlı, snake_case bir koddur**; frontend `errors.<kod>` çeviri anahtarıyla TR/EN metne çevirir. Beklenmeyen hatalar 500 + `internal_error`; ayrıntı yalnızca loga (`RespondInternal`, istek kimliğiyle). Zarf istisnaları: `/health*` (§8.13) ve başarılı CSV yanıtları (§8.12) zarfsızdır.
- Doğrulama hataları 400 + `validation_failed` ya da daha özel bir kod (ör. `missing_default_locale`). Alan bazlı ayrıntı dönmez (karar S10); frontend aynı kuralları istemcide doğrular.
- Her yanıtta `X-Request-ID` başlığı (istemci gönderdiyse ve UUID ise o, değilse yeni).
- Kimlik başlığı: `Authorization: Bearer <token>`. Token türü önekle ayrılır: admin JWT (önek yok, üç parçalı), `shk_` host, `spk_` player, `sdk_` display. Yanlış türde token gerektiren uca gelen token 401 `wrong_token_type`.
- Gövde sınırı: yükleme uçları hariç 64 KiB; soru CSV içe aktarma ucunda 1 MiB + 64 KiB (aşarsa 413 `body_too_large`).
- Ortak kodlar: 401 `unauthorized`, 403 `forbidden`, 404 `not_found`, 409 (aşağıda belirtilen kodlar), 413, 415, 422 `competition_not_ready`, 429 `rate_limited` (+ `Retry-After`), 503 `stream_limit` / `db_unavailable`, 507 `storage_full` (yalnızca `POST /media`, E37).
- Sayfalama: liste uçları `?limit=` (1–200, varsayılan 50) ve `?cursor=` (opak); yanıt `{items, next_cursor}`. Yarışma içi listeler (etaplar, gruplar, sorular) sayfalanmaz (üst sınırlar küçüktür).

### 8.2 Kimlik (admin)

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| POST | `/auth/login` | — | `{email, password}` → `{token, expires_at, user}` | 401 `invalid_credentials` (e-posta yok ve şifre yanlış aynı kod), 423 `account_locked`, 429 |
| GET | `/me` | admin | → `{id, email, name, ui_locale}` | 401 |
| PATCH | `/me` | admin | `{name?, ui_locale?}` → user | 400 |
| PUT | `/me/password` | admin | `{current_password, new_password}` → `{token}` (yeni `tv` ile) | 400 `wrong_password`, 400 `weak_password` |
| POST | `/me/sessions/revoke-all` | admin | → `{token}` | — |
| GET | `/admin/users` | admin | → `[{id, email, name, last_login_at}]` | — |
| POST | `/admin/users` | admin | `{email, name, password}` → user, 201 | 409 `email_taken`, 400 `weak_password` |
| DELETE | `/admin/users/:id` | admin | → `{}` | 409 `last_admin`, 409 `cannot_delete_self` |

- JWT: HS256, `JWT_SECRET` ≥ 32 bayt (daha kısaysa API başlamaz); claim'ler `sub`, `tv`, `iat`, `exp` (12 saat). Yenileme ucu yoktur; süre dolunca yeniden giriş.
- Şifre kuralı: 10–128 karakter ve en çok 72 bayt (bcrypt girdi sınırı; sessiz kırpma yok, aşan 400 `weak_password`); yaygın şifre listesi kontrolü yoktur (S11).
- Doğrulama: yalnızca HS256 kabul edilir (`none`/HS384/RS vb. 401); `exp` ve `iat` zorunlu; `tv` DB'deki kullanıcıyla eşleşmeli; silinmiş kullanıcı 401. `JWT_SECRET` tanımlıysa her ortamda ≥ 32 bayt (kısa olan API'yi başlatmaz); boşsa yalnızca geliştirmede süreç başına rastgele sır kullanılır.
- Giriş sınırı: IP başına 20/dk, IP+e-posta başına 10/dk; e-posta başına 5 ardışık hata → 15 dk kilit (423 `account_locked`, `Retry-After`). Kilit kayıtlı olmayan e-postaya da aynı uygulanır (varlık sızmaz) ve süre boyunca doğru parola da 423 alır. Sayaç bellek içidir (`users.failed_login_count/locked_until` kullanılmaz). `PUT /me/password` yönetici başına 5/dk.
- Başka rolün belirteci (host/player/display ya da admin JWT) yanlış uçta 403 `forbidden`; belirteçsiz/geçersiz 401 `unauthorized`.

### 8.3 Yarışma

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/competitions` | admin | `?status=&limit=&cursor=` (updated_at ↓, id ↓) → `{items: [{id, title, status, updated_at, stage_count, team_count}], next_cursor}` | — |
| POST | `/competitions` | admin | `{title, description?, content_locales, default_locale, answer_mode?, players_enabled?, theme_id?}` → competition, 201 (`answer_mode` varsayılan `players`, `players_enabled` varsayılan true, `status = draft`) | 400 `missing_default_locale`, `unsupported_locale`, `validation_failed` (olmayan `theme_id` dahil) |
| GET | `/competitions/:id` | admin | → competition (+ `host_pin_set: bool`) | 404 |
| PATCH | `/competitions/:id` | admin | aynı alanlar, kısmi → competition (+ `missing_default_count`); `description: {}` açıklamayı, `theme_id: null` temayı temizler | 400, 409 `competition_live` (`content_locales`/`default_locale`/`answer_mode` live iken değişemez; aynı değeri göndermek değişiklik sayılmaz) |
| DELETE | `/competitions/:id` | admin | `{confirm_title}` → `{}`; sırayla: 409 `competition_live` (live), 409 `session_open` (açık oturum), 400 `confirmation_mismatch` (başlık, varsayılan dilde kırpılmış tam eşleşme) | 409 `competition_live`, 409 `session_open`, 400 `confirmation_mismatch` |
| GET | `/competitions/:id/readiness` | admin | → `{ready: bool, problems: [{code, ref_type, ref_id}], warnings: [{code, ref_type, ref_id, locale?}]}`; `ready = problems boş`. `ref_type` ∈ `competition`, `stage`, `team`, `question`, `option`. Sorun kodları: `no_stages`, `stage_no_questions`, `not_enough_teams` (ilk etapta < 2 aktif grup), `option_count`, `exactly_one_correct_required`, `missing_default_text`, `advance_without_next_stage`. Uyarı kodları: `missing_translation` (+`locale`), `advance_count_covers_all_teams`, `host_pin_not_set` | 404 |
| POST | `/competitions/:id/ready` | admin | → competition (`draft` → `ready`) | 422 `competition_not_ready`, 409 `invalid_status` |
| POST | `/competitions/:id/draft` | admin | → competition | 409 `competition_has_sessions` |
| POST | `/competitions/:id/finish` | admin | → competition (`live` → `finished`) | 409 `session_open`, 409 `invalid_status` |
| POST | `/competitions/:id/archive`, `/unarchive` | admin | → competition (`finished` ↔ `archived`) | 409 `invalid_status` |
| POST | `/competitions/:id/clone` | admin | → competition (yeni kopya, `draft`), 201; prova için kullanılır, kopyalanan/kopyalanmayan veriler §3.3 | 404 |
| GET | `/competitions/:id/sessions` | admin | → `[{id, stage_id, status, started_at, ended_at, question_count}]` (`started_at` azalan, en çok 500); `GET /sessions/:id/answers.csv` ve `score-events.csv` (§8.12) bu listedeki kimliklerle çağrılır | 404 (yarışma yok) |
| POST | `/competitions/:id/sessions/current/abort` | admin | `{confirm: "ABORT"}` → `{}`; açık oturumu `aborted` yapar (§4.3) | 404 `no_open_session` (açık oturum yoksa; onaydan önce denetlenir), 400 `confirmation_mismatch` (sürüm yarışması `version_conflict` ile en çok 3 kez yeniden denenir) |

### 8.4 Etap, grup

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/competitions/:id/stages` | admin | → `[stage (+ question_count, team_count)]` | — |
| POST | `/competitions/:id/stages` | admin | `{title, answer_mode?, scoring_rule?, advance_count?, carry_points?}` → stage, 201 (sona eklenir) | 400, 409 `stage_limit` (en fazla 10 etap) |
| PATCH | `/stages/:id` | admin | kısmi → stage | 409 `stage_not_pending` (live/completed etapta yalnızca `title` değişir) |
| DELETE | `/stages/:id` | admin | → `{}` | 409 `stage_has_sessions` |
| PUT | `/competitions/:id/stages/order` | admin | `{stage_ids: [...]}` (tam liste) → stages | 400 `order_mismatch`, 409 `competition_live` |
| GET | `/scoring-rules` | admin | → `["fixed"]` | — |
| GET | `/competitions/:id/teams` | admin | → `[team (+ join_code, device_count)]` | — |
| POST | `/competitions/:id/teams` | admin | `{name, color?, shape?, fill?, logo_asset_id?}` → team (kod üretilir), 201; boş bırakılan `color`/`shape`/`fill` sıradaki boş kimlikle doldurulur (§3.6) | 409 `team_limit` (yarışmada en fazla 40), 400 `asset_kind_mismatch` |
| PATCH | `/teams/:id` | admin | kısmi (`logo_asset_id: null` logoyu kaldırır) → team | 409 `team_color_taken`, 409 `team_shape_taken` (grubun bulunduğu bir etapta, `withdrawn` olmayan gruplarla çakışma, §3.6; kimlik alanları değişmiyorsa denetlenmez) |
| DELETE | `/teams/:id` | admin | → `{}`; etap grup konumları sıkıştırılır | 409 `team_has_history`, 409 `stage_not_editable` (oturumu olan bir etapta kayıtlı) |
| POST | `/teams/:id/rotate-code` | admin | → `{join_code}` (cihazlar iptal, `revoked` olayı) | — |
| GET | `/teams/:id/devices` | admin, host | → `[{id, label, last_seen_at}]`; host yalnızca kendi yarışmasının grubuna erişir | 404 (grup yok ya da host için başka yarışmada) |
| DELETE | `/teams/:id/devices/:deviceId` | admin, host | → `{}` (kapsam kuralı yukarıdakiyle aynı) | 404 |
| GET | `/stages/:id/teams` | admin | → `[stage_team (+ team)]` | — |
| PUT | `/stages/:id/teams` | admin, host* | `{team_ids: [...]}` (sıra = `position`) → stage_teams. `pending` etapta tam değiştirme (önceki etaptan gelen `entry = advanced` kayıtlar listede kalmalı); açık oturumda yalnızca ekleme (mevcutlar kalır, sırası değişmez, yeniler sona). `withdrawn` kayıtlar dokunulmaz ve listede olamaz | 400 `stage_team_limit` (>20), 400 `validation_failed` (tekrar, başka yarışmanın grubu), 409 `stage_not_editable`, 409 `team_color_taken`, 409 `team_shape_taken` |
| POST | `/stages/:id/teams/:teamId/withdraw` | admin, host | `{reason}` (kırpılmış 1–200 karakter) → dar kayıt `{id, stage_id, team_id, position, status, withdrawn_at, withdraw_reason, withdrawn_by}` (grup ayrıntısı, `join_code`, logo YOK: uç host'a açıktır) + zarfta `competition.status`; gerekçe ve çeken rol kalıcı yazılır (§3.7); zaten çekilmişse ilk kayıt döner (idempotent); host yalnızca kendi yarışmasının etabında çalışır | 400 `validation_failed`, 404 (etap/kayıt yok, host için başka yarışma), 409 `stage_finalized` (etap `completed`) |

\* Host bu ucu yalnızca oturum `lobby`'deyken çağırabilir (§11, takım ekleme). Admin `pending` etapta her zaman; `live` etapta yalnızca oturum `lobby`, `revealed` ya da `scoreboard`'dayken ve yalnızca ekleme yönünde (çıkarma `withdraw` ile).

### 8.5 Soru

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/stages/:id/questions` | admin | → `[question (+ options, played: bool)]` | — |
| POST | `/stages/:id/questions` | admin | `{type?, text, passage?, explanation?, time_limit_sec?, points?, answer_mode?, audio_asset_id?, image_asset_id?, options: [{text, is_correct, audio_asset_id?}]}` → question, 201 (`type` varsayılan `multiple_choice`; `time_limit_sec` 20, `points` 10) | 400 `exactly_one_correct_required`, 400 `option_count` (2–6), 400 `asset_kind_mismatch`, 409 `question_limit` (etap başına 200) |
| GET | `/questions/:id` | admin | → question | 404 |
| PUT | `/questions/:id` | admin | POST gövdesiyle tam değiştirme; `options` tam liste (kimliği olan şık güncellenir, olmayan eklenir, listede olmayan silinir) → question | 409 `question_already_played` |
| DELETE | `/questions/:id` | admin | → `{}` | 409 `question_already_played` |
| PUT | `/stages/:id/questions/order` | admin | `{question_ids}` (tam liste) → questions | 400 `order_mismatch` |
| POST | `/questions/:id/duplicate` | admin | `{target_stage_id?}` (aynı yarışmada bir etap; yoksa aynı etap) → question, 201; yeni kimliklerle hedef etabın sonuna | 400 `validation_failed` (hedef etap yok/başka yarışmada), 409 `question_limit` |

Soruda `played` = herhangi bir oturumda `SessionQuestion`'ı var. Oynanmış soru düzenlenemez; adminin önünde iki yol vardır: `duplicate` ile kopyalayıp kopyayı düzenlemek, ya da canlıda `rekey`.

**Soru CSV içe aktarma** (yalnızca CSV; xlsx yok, S12). Yarışma JSON içe aktarma ilk sürümde yoktur.

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| POST | `/stages/:id/questions/import?mode=preview\|commit` | admin | `multipart/form-data`, alan `file` (`.csv`) → `{valid_count, error_count, errors: [{row, column, code}]}`; `commit` başarılıysa 201 + `imported_count`, `question_ids` | 400 `validation_failed` (mode yok/geçersiz), 400 `file_missing`, 413 `file_too_large` (dosya > 1 MiB), 413 `body_too_large` (gövde > 1 MiB + 64 KiB, gövde okunmadan), 415 `unsupported_media_type` (uzantı `.csv` değil ya da xlsx/xls imzası), 404 (etap yok), 422 `import_invalid` (yalnız `commit`; gövde `{success:false, error, valid_count, error_count, errors}`; hiçbir kayıt yazılmaz) |
| GET | `/questions/import-template.csv` | admin | zarfsız CSV (UTF-8 BOM, `attachment`): başlık + 2 örnek satır | — |

- **Dosya:** bellekte ayrıştırılır (diske yazılmaz, rastgele ad gerekmez); en çok 1 MiB, 200 veri satırı, 40 sütun. UTF-8 (BOM tolere edilir; geçersiz UTF-8 ya da NUL baytı reddedilir). `encoding/csv`, katı tırnak kuralı. Ayırıcı başlık satırından seçilir: `,` (varsayılan) ya da `;` (Türkçe Excel). Boş satırlar atlanır; başlıktan kısa satır boş hücreyle tamamlanır, uzun satır hatadır.
- **Sütunlar** (başlık küçük harf, sırası serbest, ihtiyaç duyulmayan isteğe bağlı sütun atlanabilir; `<dil>` = `tr`, `en`): `text_<dil>`, `passage_<dil>`, `option1_<dil>` … `option6_<dil>`, `correct`, `time_limit_sec`, `points`, `answer_mode`, `explanation_<dil>`. Zorunlu: `text_<varsayılan dil>`, `option1_<varsayılan dil>`, `option2_<varsayılan dil>`, `correct`. Yarışmanın `content_locales` dışındaki dil sütunları bulunabilir ama dolu hücre `unsupported_locale` olur.
- **Hücre kuralları** soru oluşturmayla aynıdır (§3.1; tek doğrulama kaynağı `buildQuestion`): soru ≤ 280, pasaj ≤ 600 (satır sonu serbest), şık ≤ 140, açıklama ≤ 1000 rune; soru/şıkta satır sonu ve kontrol karakteri yok; süre 5–300, puan 1–10000, `answer_mode` `players|host|both` (boş = varsayılan). Şıklar 1'den başlayıp aralıksız dolu olmalı (2–6). `correct` = doğru şıkkın numarası (`1`–`6`) ya da harfi (`A`–`F`). Medya (ses/görsel) CSV ile bağlanmaz.
- **Hata raporu:** `row` dosyadaki satır numarasıdır (başlık = 1; çok satırlı hücrede kaydın başladığı satır), 0 = dosya düzeyi; `column` sütun adı (`""` satır düzeyi, `#<sıra>` adı bilinmeyen sütun). Hücre içeriği yanıtta ve logda yer almaz; en çok 100 hata listelenir, `error_count` toplamdır. Hata kodları: `invalid_encoding`, `invalid_csv`, `too_many_columns`, `too_many_rows`, `unknown_column`, `duplicate_column`, `missing_column`, `empty_file`, `too_long` (rune sınırı), ayrıca `validation_failed`, `missing_default_locale`, `unsupported_locale`, `option_count`, `exactly_one_correct_required`, `question_limit` (etapta toplam 200 aşılırsa; `row` 0).
- **Önizleme** DB'ye yazmaz (her zaman 200). **Commit** tek transaction'dır ve etap satırını kilitler: tek hata varsa hiçbir kayıt yazılmaz. Sorular etabın sonuna dosya sırasıyla eklenir; canlı yarışmada da izinlidir (E20) ve canlıysa `changed` bildirimi gider.
- **Formül karakteriyle başlayan hücreler** (`=`, `+`, `-`, `@`) içe aktarmada olduğu gibi kabul edilir (soru metnidir); CSV enjeksiyonu koruması dışa aktarmadadır (§8.12).

### 8.6 Medya

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| POST | `/media` | admin | multipart: `file`, `kind?` (`image`/`audio`/`font`; verilmezse imzadan belirlenir, verilirse tespit edilen türle eşleşmeli), `label?` (≤ 80 rune) → media `{id, kind, mime, url, size_bytes, width?, height?, sha256, original_name, label, usage_count, created_at}`, 201. `size_bytes` saklanan (görselde yeniden kodlanmış) dosyanın boyutudur | 400 `file_missing` (parça yok/boş dosya/multipart değil), 400 `image_too_large_dimensions`, 400 `corrupt_file`, 400 `validation_failed` (geçersiz `kind`/`label`, iki `file` parçası), 413 `file_too_large` (dosya > 10 MiB ya da tür sınırı), 413 `body_too_large` (gövde > 12 MiB + 64 KiB), 415 `unsupported_media_type` (`kind` uyuşmazlığı dahil), 429, 507 `storage_full` |
| GET | `/media` | admin | `?kind=&limit=&cursor=` → `{items: [media], next_cursor}` (`created_at` azalan, `usage_count` = soru sesi/görseli + şık sesi + grup logosu + tema varlığı referansları) | 400 `validation_failed` |
| PATCH | `/media/:id` | admin | `{label}` (boş/null → temizler) → media | 400 `validation_failed`, 404 |
| DELETE | `/media/:id` | admin | → `{}` | 409 `media_in_use` (gövdede `usage_count`), 404 |
| GET | `/uploads/:prefix/:storage_key` | — (nginx) | dosya | 404 |

`url` alanı her zaman `/uploads/<ilk 2 hex>/<storage_key>` biçimindedir. Bu ucun gövde sınırı 12 MiB'dir (nginx `client_max_body_size 12m` yalnızca bu rotada; API 12 MiB + 64 KiB multipart zarfı). `original_name` yalnızca admin yanıtlarında bulunur (§5.2). Geliştirmede (`APP_ENV≠production`) API `/uploads/...`'u nginx ile aynı desen ve başlıklarla kendisi de sunar (Vite proxy'si, §9.7); üretimde yalnızca nginx sunar.

### 8.7 Tema

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/themes` | admin | → `[theme]` (ada göre sıralı, sayfalama yok) | — |
| POST | `/themes` | admin | `{name, colors: {background, surface, text, primary, on_primary, accent}, font_family?, assets?: {<kind>: media_id}}` → theme, 201 | 400 `validation_failed`, 400 `theme_contrast_too_low` (+ `details`), 400 `asset_kind_mismatch`, 409 `theme_name_taken` |
| GET | `/themes/:id` | admin | → theme | 404 |
| PATCH | `/themes/:id` | admin | `{name?, colors?, font_family?, assets?}` kısmi: gönderilen alan olduğu gibi değişir (`colors` altı anahtarın tamamı, `assets` tam küme; `{}` hepsini kaldırır), gönderilmeyen alan değişmez → theme; bağlı `live` yarışmalara `changed` | aynı + 404 |
| DELETE | `/themes/:id` | admin | → `{}` | 409 `theme_in_use` (gövdede `usage_count`), 404 |

Admin `theme` nesnesi: `{id, name, colors, font_family, assets: {<kind>: {media_id, url}}, usage_count (temayı kullanan yarışma sayısı), created_at, updated_at}`. `colors` kayıtta küçük harftir.

Play/display/host istemcileri temayı ayrı uçtan değil, durum yanıtındaki `theme` nesnesinden alır: `{colors, font_family, assets: {<kind>: url}}`. `sound_*` anahtarları yalnızca `DisplayState.theme.assets`'te bulunur (§5.1).

### 8.8 Host oturumu, PIN, display anahtarı

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| PUT | `/competitions/:id/host-pin` | admin | `{pin}` → `{host_pin_set: true}`; mevcut host oturumları iptal | 400 `weak_pin`, 400 `validation_failed` (6–8 rakam değil) |
| DELETE | `/competitions/:id/host-pin` | admin | → `{}`; host oturumları iptal | — |
| GET | `/competitions/:id/host-sessions` | admin | → `[{id, label, created_at, last_seen_at, expires_at}]` (yalnızca geçerli oturumlar) | 404 (yarışma yok) |
| DELETE | `/competitions/:id/host-sessions/:hsId` | admin | → `{}` (host akışına `revoked`) | 404 (oturum yok, başka yarışmada ya da zaten iptal) |
| GET | `/host/competitions/:id/public` | — | → `{title, theme, host_pin_set}` (PIN ekranının başlığı ve teması için) | 404 |
| POST | `/host/sessions` | — | `{competition_id, pin, label?}` → `{host_token, expires_at}`, 201 | 401 `invalid_pin`, 409 `host_pin_not_set`, 423 `pin_locked` (+ `Retry-After`), 429 |
| DELETE | `/host/sessions/current` | host | → `{}` | — |
| GET | `/competitions/:id/display-keys` | admin | → `[{id, label, created_at, last_seen_at}]` | — |
| POST | `/competitions/:id/display-keys` | admin | `{label?}` → `{id, key, display_url}`, 201 (`display_url = https://<host>/display#k=<key>`) | 409 `display_key_limit` |
| POST | `/host/display-keys` | host | aynı (host'un yarışması) | aynı |
| GET | `/host/display-keys` | host | → `[{id, label, created_at, last_seen_at}]` (host'un yarışması) | — |
| DELETE | `/host/display-keys/:keyId` | host | → `{}` (`revoked` olayı) | — |
| DELETE | `/competitions/:id/display-keys/:keyId` | admin | → `{}` (`revoked` olayı) | 404 |

### 8.9 Oyun kontrolü (host)

Tüm uçlar host token ister; token'ın yarışması ile oturumun yarışması eşleşmezse 404 (403 değil; varlık sızdırılmaz).

| Yöntem | Yol | İstek → Yanıt | Hatalar |
|---|---|---|---|
| GET | `/host/competition` | → `{competition: {id, title, default_locale, content_locales, answer_mode, status}, stages: [{id, title, status, advance_count, carry_points, question_count}], teams: [{id, number, name, color, shape, fill, logo_url?}], open_session_id}` (`number` = ilk etabın `StageTeam.position + 1`, ilk etapta olmayan grupta oluşturulma sırası; metinler `default_locale`'a çözülür; `open_session_id` yoksa null; doğru cevap, PIN, grup kodu yok) | — |
| GET | `/host/team-cards` | → `[{id, number, name, color, shape, fill, join_code}]` (host rolü, `no-store`, state hız sınırı; `number` yukarıdaki kural, `number` sırasıyla; `name` `default_locale`'a çözülür). **GEÇİCİ:** admin JWT gelince kodların yazdırılması admin ucu `/competitions/:id/teams` ile yapılır; bu uç yazdırma kolaylığı olarak kalır ya da kaldırılır. `join_code` log'a, play/display yanıtlarına ve SSE'ye girmez (L7 log taraması yeni ucu kapsar) | — |
| POST | `/host/game/sessions` | `{stage_id, request_id}` → HostState, 201 | 409 `session_open`, 409 `stage_not_pending`, 409 `previous_stage_incomplete`, 409 `not_enough_teams`, 409 `competition_not_ready` |
| GET | `/host/game/state` | → HostState (açık oturum yoksa `{session: null}`) | — |
| POST | `/host/game/:sid/actions/:action` | `{from_version, request_id, ...params}` → `{applied: bool, state: HostState}` | 400 `unknown_action`, 400 `validation_failed`, 409 `invalid_transition`, 409 `version_conflict`, 409 eyleme özgü (§4.3) |
| POST | `/host/game/:sid/answers` | `{sq_id, team_id, option_id, request_id}` → answer, 201 | 409 `already_answered` (+ mevcut `option_id`), 409 `answer_window_closed`, 409 `answer_mode_forbids_host`, 409 `already_revealed` |
| PUT | `/host/game/:sid/answers/:teamId` | `{sq_id, option_id, reason, request_id}` → answer | 409 `already_revealed`, 409 `question_not_current` |
| DELETE | `/host/game/:sid/answers/:teamId` | `{sq_id, reason}` → `{}` | aynı |
| POST | `/host/game/:sid/score-adjustments` | `{team_id, delta, reason, sq_id?, request_id}` → score_event, 201 | 409 `stage_finalized` |
| POST | `/host/game/:sid/score-events/:eventId/reverse` | `{reason, request_id}` → score_event, 201 | 409 `already_reversed`, 409 `cannot_reverse_reversal`, 409 `stage_finalized` |
| GET | `/host/game/:sid/score-events` | → `[score_event]` (seq sırasıyla) | — |
| GET | `/host/game/events` | SSE (§7) | 503 |

`HostState` şekli (özet):
```json
{
  "server_now": "2026-…Z",
  "session": { "id", "stage_id", "status", "version", "rev", "content_locale", "default_locale", "content_locales": ["tr","en"], "players_enabled",
               "deadline_at", "remaining_ms", "host_connected", "last_transition": {"action", "at", "actor_type"} },
  "question": { "sq_id", "question_id", "ordinal", "total", "answer_mode", "points", "time_limit_sec",
                "text": {"tr","en"}, "passage": {"tr","en"} | null, "image_url", "explanation",
                "options": [{"id", "label", "text", "is_correct"}],
                "correct_option_id", "extension_seconds_used" },
  "next_question": { "question_id", "text", "correct_option_id" },
  "teams": [{ "id", "number", "name", "color", "shape", "fill", "logo_url", "status", "connected_devices",
              "answer": {"option_id", "source", "accepted_at", "response_ms"} | null,
              "total", "question_delta", "rank" }],
  "option_counts": { "<option_id>": 3 },
  "results": { "ranking": [...], "tie": {"rank", "team_ids", "slots"} | null } ,
  "theme": { ... }
}
```
Host tüm içerik dillerini ham alır (`text` LocalizedText); display'in hangi dili gösterdiğini `content_locale` belirtir. HostState'te ses URL'si yoktur; host ses indirmez, sesler display'de çalar (S25).

### 8.10 Player

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| POST | `/play/join` | — | `{code, label?}` → `{player_token, team: {id, name, color, shape, fill, logo_url}, competition: {id, title}}`, 201 | 404 `invalid_code` (biçimsiz, yok, döndürülmüş kodlar aynı yanıt), 409 `team_device_limit`, 409 `competition_closed` (`finished`/`archived` + 24 sa), 429 |
| GET | `/play/state` | player | `?lang=tr|en` → PlayState | 401 |
| POST | `/play/answers` | player | `{sq_id, option_id, request_id}` → `{option_id, accepted_at}`, 201 (idempotent tekrar 200) | §4.7 kodları, 429 |
| DELETE | `/play/session` | player | → `{}` (cihaz iptal) | — |
| GET | `/play/events` | player | SSE | 503 |

Kod girişinde büyük/küçük harf ve boşluk/tire yok sayılır (`ab12-cd34` = `AB12CD34`); karışan karakterler (`0/O`, `1/I/L`) alfabe dışında olduğu için normalleştirmede `O→0`, `I→1`, `L→1` eşlemesi uygulanır (§9.4).

`PlayState` şekli (özet; alan varlığı §5.1'e tabidir):
```json
{
  "server_now", "team": {...}, "session": {"status", "version", "rev", "deadline_at", "remaining_ms", "time_limit_ms" (geçerli sorunun toplam süresi, uzatmalar dahil; soru yoksa null), "host_connected", "players_disabled"},
  "stage": {"name": {"text","locale"}, "ordinal", "stage_count"},
  "question": {"sq_id", "ordinal", "total", "text": {"text","locale"}, "passage": {"text","locale"} | null, "image_url",
               "options": [{"id","label","text":{"text","locale"}}],
               "can_answer": bool, "correct_option_id"(yalnızca revealed), "explanation"(yalnızca revealed)},
  "my_answer": {"option_id", "accepted_at", "correct"(yalnızca revealed)} | null,
  "my_delta"(yalnızca revealed), "scoreboard": [{"team_id","number","name","color","shape","fill","total","rank"}],
  "available_locales": ["tr","en"], "theme": {...}
}
```
PlayState'te ses URL'si yoktur (S25). `lang` verilmezse oturumun `content_locale`'ı kullanılır. `can_answer` sunucunun o andaki kararıdır (durum + mod + grubun cevabı yok); geri sayım sıfıra inince istemci butonları da kilitler, ama kesin karar POST yanıtındadır.

### 8.11 Display

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/display/state` | display | → DisplayState | 401 |
| GET | `/display/events` | display | SSE | 503 |

DisplayState, PlayState'in grup-özel alanları olmayan ve §5.1 Display sütunlarına göre doldurulan biçimidir; `session.time_limit_ms` (PlayState ile aynı) ve `stage` nesnesini `{name: {text,locale}, ordinal, stage_count, advance_count (null olabilir), carry_in (önceki etap puan taşıyorsa), is_last, tie_pending (yalnızca `stage_results`'ta kesme noktasında eşitlik karar beklerken true; hangi grupların eşit olduğu verilmez)}` taşır; ek olarak geçerli soru ve şıkların `audio_url` alanlarını (§5.1'e göre), `theme.assets` içindeki `sound_*` URL'lerini, `teams[].answered` (`answering`/`paused`/`locked`/`revealed`; `question_shown`'da yok), `teams[].option_id` ve `option_counts` (yalnızca `revealed`), lobby'de `teams[].connected` alanlarını taşır. Dil her zaman oturumun `content_locale`'ıdır; arayüz dili de odur (§10.1).

### 8.12 Sonuçlar ve dışa aktarma

| Yöntem | Yol | Rol | Yanıt |
|---|---|---|---|
| GET | `/competitions/:id/results` | admin | `{stages: [{stage_id, title, status, ranking: [{team_id, name, total, correct_count, rank, status}], tie_resolution}]}` |
| GET | `/competitions/:id/results.csv` | admin | `text/csv; charset=utf-8`, UTF-8 BOM ile; sütunlar: `stage_position, stage_title, rank, team_name, total, correct_count, status` |
| GET | `/sessions/:id/answers.csv` | admin | `ordinal, question_text, team_name, option_label, correct, source, accepted_at, response_ms, voided` |
| GET | `/sessions/:id/score-events.csv` | admin | `seq, created_at, team_name, kind, delta, question_ordinal, reason, actor_type, reverses_seq` |
| GET | `/competitions/:id/export.json` | admin | Yarışmanın tam içeriği (etap, soru, şık, grup — kodlar hariç, tema adı, medya `storage_key`'leri) — yedek/aktarma için; yarışma JSON içe aktarma ilk sürümde yok (S12) |

- CSV metinleri `default_locale` dilindedir. CSV formül enjeksiyonu koruması (`pkg/csvsafe`): (1) **Tüm METİN hücreleri her zaman çift tırnak içinde yazılır** (başlıklar, grup/etap/soru adı, gerekçe, `status`, `kind`, `source`, zaman, `true|false`, şık harfi); TR yerel ayarlı Excel `;` ile böler, tırnaksız `ok;=HYPERLINK(…)` iki hücreye ayrılıp ikincisi formül olurdu. (2) Değeri `=`, `+`, `-`, `@`, sekme ya da CR ile başlayan hücrenin başına `'` eklenir. (3) Hücre içinde `,`, `;`, TAB, CR ya da LF'den **hemen sonra** `=`, `+`, `-`, `@` gelirse o alt alanın başına da `'` eklenir (ayırıcıdan sonra boşluk varsa eklenmez; boşlukla başlayan hücre formül başlatmaz). Gerçek sayı sütunları (`stage_position`, `rank`, `total`, `correct_count`, `delta`, `response_ms`, `seq`, `ordinal`, `question_ordinal`, `reverses_seq`) tırnaksız sayı olarak yazılır ve kaçırılmaz (negatif puan `-5` kalır); boş sayı hücresi tırnaksız boştur. `export.json` ve `/results` JSON'u ham metindir (kaçırma yok). `Content-Disposition: attachment; filename="sorla-<kısa-id>-<results|answers|score-events|export>.csv|json"` (kısa kimlik = UUID'nin ilk 8 hanesi; dosya adı yalnızca `[a-z0-9.-]`). Yanıtlar `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`.
- CSV'ler UTF-8 BOM ile başlar, satır sonu CRLF'tir (metin hücresindeki CR atılır, LF CRLF yazılır; baştaki `'` yine eklenir); akıtılarak yazılır (cevaplar ve puan olayları DB'den satır satır okunur, belleğe doldurulmaz). `answers.csv`: `option_label` şık konumundan harftir (`A`–`F`), `correct`/`voided` `true|false`, iptal edilmiş cevaplar da yer alır. `results.csv`: `stage_position` 1 tabanlıdır, sıralama `rank` artan; çekilmiş (`withdrawn`) grup en sonda, `rank` boş. Akış başladıktan sonra hata olursa durum kodu değişemez: istek kimliğiyle loglanır ve yanıt orada biter.
- `/results` JSON: `{stages: [{stage_id, position, title (çok dilli), status, ranking: [{team_id, name (çok dilli), total, correct_count, rank (çekilmişte null), status}], tie_resolution}]}`; etabın kesinleşmiş ya da açık en son oturumundan hesaplanır, oturumu yoksa `ranking` boştur. `export.json` zarflıdır: `{version: 1, exported_at, competition, teams: [{ref, name, color, shape, fill, logo_storage_key}], stages: [{position, title, status, answer_mode, scoring_rule, advance_count, carry_points, teams: [{team_ref, position, status, entry}], questions: [{…, options: [{position, text, is_correct, audio_storage_key}]}]}]}`; katılım kodu, host PIN'i, kullanıcı/cihaz kimlikleri ve özgün dosya adları yoktur. Dışa aktarma admin yüzeyidir (doğru şık görünür); play/display/host DTO'larıyla ilgisi yoktur.
- Bu uçlar CSV olduğu için yanıt zarfı kullanmaz; hata durumunda zarflı JSON döner.

### 8.13 Sistem

| Yöntem | Yol | Rol | Yanıt |
|---|---|---|---|
| GET | `/health` | — | 200 `{"status":"ok"}`; veritabanına dokunmaz (canlılık) |
| GET | `/health/ready` | — | 200 `{"status":"ready"}` ya da 503 `{"status":"db_unavailable"}`; `SELECT 1`, 2 sn zaman aşımı |
| GET | `/api/v1/version` | — | `{version, commit, built_at}` (build sırasında `-ldflags` ile) |
| POST | `/api/v1/dev/reset-db` | — | Yalnızca `APP_ENV=development` **ve** `ALLOW_DB_RESET=true` iken kayıtlıdır; gövde `{"confirm":"RESET"}`. Üretimde rota hiç kaydedilmez; nginx ayrıca `/api/v1/dev/` yolunu 404 ile keser. |

`/health*` uçları zarf kullanmaz.

---

## 9. Kimlik Doğrulama ve Güvenlik

### 9.1 Uç → kimlik eşlemesi

- Middleware zinciri: `RequireAdmin`, `RequireHost(competitionScope)`, `RequirePlayer`, `RequireDisplay`. Her rota grubu tam olarak birini kullanır; "admin ya da host" gerektiren az sayıdaki uç (`devices`, `withdraw`, `stage teams`) `RequireAdminOrHost` ile açıkça işaretlenir.
- Router testi (`TestEveryRouteDeclaresAuth`): kayıtlı her rota bir kimlik middleware'i ya da açık `Public()` işareti taşımalıdır; yoksa test kırılır.
- Host token yalnızca kendi yarışmasında geçerlidir; başka yarışmanın kaynağına erişim 404.
- Player token yalnızca kendi grubu adına cevap verir; istek gövdesinde `team_id` alanı **yoktur** (grup token'dan türetilir).

### 9.2 Şifreler ve JWT

- bcrypt cost 12; karşılaştırma `bcrypt.CompareHashAndPassword`. E-posta yoksa da sahte bir hash ile karşılaştırma yapılır (zamanlama farkıyla kullanıcı sızdırmamak için).
- JWT §8.2. `JWT_SECRET` ortam değişkeninden; commit edilmez. `tv` uyuşmazlığı ve silinmiş kullanıcı 401.
- Admin JWT frontend'de bellekte + `sessionStorage`'da tutulur (S13); cookie kullanılmaz, bu yüzden CSRF yüzeyi yoktur.

### 9.3 Host PIN

- 6–8 rakam. Reddedilenler (400 `weak_pin`): tüm rakamları aynı (`000000`), ardışık artan/azalan (`123456`, `98765432`).
- bcrypt cost 10 ile saklanır. Düz metin hiçbir yerde saklanmaz/loglanmaz; admin PIN'i göremez, yalnızca yeniden belirler.
- **Deneme sınırı iki katmanlıdır** (yarışma kimliğini her oyuncu bilir; yalnızca yarışma başına küçük bir eşik, tek bir öğrencinin host girişini kilitlemesine — DoS — izin verirdi):
  - **(yarışma, istemci) başına:** istemci anahtarı IPv4 adresi ya da IPv6 /64 önekidir (`host_pin_attempts`, §3.15). `HOST_PIN_IP_MAX_FAILURES` (varsayılan 5) ardışık hata → o istemci için `HOST_PIN_LOCK_MINUTES` (varsayılan 15) dk 423 `pin_locked` (+ `Retry-After`); kilit süresince o istemciden doğru PIN de 423. O istemcinin başarılı girişi kendi sayacını sıfırlar.
  - **Yarışma geneli:** tüm istemcilerin toplam ardışık hatası `HOST_PIN_MAX_FAILURES`'e (varsayılan 50; IP eşiğinin en az kendisi) ulaşınca `host_pin_locked_until = now + HOST_PIN_LOCK_MINUTES` ve yarışmaya yeni host girişi (doğru PIN dahil) 423. Herhangi bir başarılı giriş yarışma sayacını sıfırlar.
  - **Zaten açılmış host oturumları** hiçbir kilitten etkilenmez (kilit yalnızca yeni girişi durdurur). Admin PIN'i yeniden belirleyince ya da kaldırınca iki kilit ve tüm sayaçlar silinir.
  - Eşiği dolduran deneme de 423 döner. Yarışma satırı `FOR NO KEY UPDATE` ile kilitlendiği için aynı yarışmanın denemeleri serileşir (eşzamanlı deneme sayacı atlatamaz).
- **Kaba kuvvet maliyeti (6 haneli PIN, ~10⁶ olasılık, zayıf örüntüler hariç; beklenen deneme ≈ 5 × 10⁵):** Tek IP: en çok 5 hata / 15 dk = 20/saat → beklenen süre ≈ 25.000 saat (~2,9 yıl); bir günde bulma olasılığı ≈ %0,05. Çok IP'li saldırgan (botnet): yarışma geneli eşik 50 / 15 dk = en çok 200/saat → beklenen süre ≈ 2.500 saat (~104 gün); bir günde ≈ %0,5, bir haftada ≈ %3,4. (Önceki tek katmanlı tasarım 20/saat idi; yarışma geneli eşik bilinçli olarak 10 kat yüksektir, karşılığında tek IP host'u kilitleyemez ve yarışma geneli kilit için en az 10 farklı IP/64 gerekir.) 7–8 haneli PIN bu süreleri 10–100 kat uzatır; ayrıca IP başına dakikada 10 istek sınırı vardır. Ayar kuralı: saatlik üst sınır = `HOST_PIN_MAX_FAILURES × 60 / HOST_PIN_LOCK_MINUTES`.
- **Kalan risk (kabul edildi):** Host ile öğrenciler aynı genel IP'yi (okul NAT'ı) paylaşıyorsa bir öğrenci 5 yanlış denemeyle o NAT IP'sinden yeni host girişini 15 dk kilitleyebilir. Azaltımlar: host normalde oyun başlamadan giriş yapar ve açık oturum etkilenmez; admin PIN'i yeniden belirleyerek kilidi anında kaldırır; başka ağdan (mobil veri) giriş etkilenmez.
- IP başına: `/host/sessions` için dakikada 10 istek.
- Başarılı girişte 32 bayt rastgele token (`crypto/rand`), istemciye `shk_` + base64url; veritabanında SHA-256 hex.
- Host token frontend'de `sessionStorage` anahtarı `sorla.session.host`'ta (`{token, competitionId}`) tutulur: sayfa yenilemede oturum korunur, sekme/tarayıcı kapanınca silinir (okul bilgisayarlarında paylaşımlı cihaz riski; karar: sessionStorage). Rol başına tek kayıt vardır.

### 9.4 Grup kodu

- Alfabe: Crockford base32 (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`, 32 karakter; `I L O U` yok). 8 karakter → 32⁸ = 2⁴⁰ ≈ 1,1 × 10¹² olasılık. Üretim `crypto/rand` ile, eşit dağılımlı (modulo yanlılığı olmadan). Benzersiz indeks çakışırsa yeniden üretilir.
- Gösterim `ABCD-EFGH`; girişte tire/boşluk atılır, küçük harf büyütülür, `O→0`, `I→1`, `L→1`.
- Düz metin saklanır: admin kodları istediği zaman görüp yazdırabilmelidir; kod yalnızca bir grubun cevap verme yetkisini verir ve döndürülebilir. Entropi + deneme sınırı tahmini pratik olarak imkânsız kılar: IP başına 10 dakikada 20 başarısız deneme ile tek IP'den bir kodu tahmin etmek için beklenen süre milyonlarca yıldır.
- Deneme sınırı (`/play/join`): IP başına dakikada 60 istek (sınıflar tek NAT IP'si paylaştığı için cömert); IP başına 10 dakikada 20 **başarısız** deneme → o IP'ye 30 dk boyunca `/play/join` 429. Sistem genelinde dakikada 500 başarısız deneme aşılırsa log'a `warn` yazılır.
- QR içeriği: `https://sorla.msheker.dev/play#c=<KOD>`. QR görseli frontend'de üretilir (kütüphane önerisi §2.1; kesin seçim `search-first` ile).
- Player token: 32 bayt, `spk_` öneki, `sessionStorage` anahtarı `sorla.session.play` (`{token, competitionId}`); kapanınca grup kodu/QR ile yeniden girilir.

### 9.5 Hız sınırlama

Bellek içi token bucket (`internal/middleware/limiter.go`), anahtar türleri: IP, token kimliği, e-posta. İstemci IP'si yalnızca güvenilen vekil (compose ağındaki nginx) üzerinden `X-Forwarded-For`'dan alınır (Gin `SetTrustedProxies` ile nginx alt ağı, `TRUSTED_PROXIES`); diğer durumlarda bağlantı adresi. `APP_ENV=production` iken `TRUSTED_PROXIES` boşsa API reddetmez ama başlangıçta belirgin uyarı loglar (tüm istemciler vekilin IP'siyle görünür, IP başına sınırlar herkesi birlikte vurur; DEPLOY §5). IP anahtarı IPv4'te adresin kendisi, **IPv6'da /64 önekidir** (tek abone bütün bir /64'e sahiptir).

Bellek sınırı: kova ve başarısızlık haritalarının her biri en çok 100.000 anahtar tutar. Dolunca yeni anahtar **reddedilmez** ve kilit devre dışı kalmaz: en az yakın kullanılan anahtar atılır (LRU; başarısızlık haritasında önce engelli olmayan en eski kayıt). Doluluk %90'ı aşınca ya da atma olunca dakikada en çok bir kez `warn` loglanır (yalnızca sayılar; anahtar/IP yazılmaz).

| Uç | Sınır | Aşılınca |
|---|---|---|
| `POST /auth/login` | IP başına 20/dk; e-posta başına 5 ardışık hata → hesap 15 dk kilit | 429 / 423 |
| `POST /host/sessions` | IP başına 10/dk; yarışma başına §9.3 | 429 / 423 |
| `POST /play/join` | §9.4 | 429 |
| `POST /play/answers` | Player token başına 5/sn, 60/dk | 429 |
| Host eylemleri | Host token başına 20/sn | 429 |
| `GET /*/state` | Token başına 20/sn | 429 |
| `POST /media` | Admin başına 30/dk | 429 |
| Diğer admin uçları | Admin başına 300/dk | 429 |

### 9.6 Yükleme doğrulaması (`pkg/mediaproc`)

| Tür | Kabul edilen (bayt imzası) | Boyut | Ek kontroller | İşleme |
|---|---|---|---|---|
| `image` | JPEG (`FF D8 FF`), PNG (`89 50 4E 47 0D 0A 1A 0A`), WebP (`RIFF....WEBP`) | ≤ 5 MiB | `image.DecodeConfig` ile çözmeden önce boyut: uzun kenar ≤ 4096 px ve ≤ 16 MP, kısa kenar ≥ 16 px; aşan hiç çözülmez (400 `image_too_large_dimensions`) | Tam çözülüp yeniden kodlanır (EXIF/ICC/metadata atılır): JPEG → JPEG (kalite 85), PNG → PNG, WebP → PNG (standart kütüphanede WebP kodlayıcı yok). EXIF yönü uygulanmaz (S14). |
| `audio` | MP3 (`ID3` ya da çerçeve eşlemesi `FF Ex`/`FF Fx`), OGG (`OggS`), WAV (`RIFF....WAVE`), M4A (4. bayttan `ftyp` + marka `M4A `/`mp42`/`isom`) | ≤ 10 MiB | Süre doğrulaması yok (S15) | Olduğu gibi saklanır; MIME imzadan belirlenir |
| `font` | WOFF2 (`wOF2`) | ≤ 2 MiB | — | Olduğu gibi |

- SVG, GIF, HEIC ve diğer her şey 415. Uzantı ve `Content-Type` başlığı yok sayılır; çift uzantılı ad (`x.php.png`) içerik geçerliyse kabul edilir ama ad yalnızca temizlenmiş görüntü etiketidir (`original_name`), saklanan uzantı imzadan gelir.
- MP3 çerçeve eşlemesi sıkı denetlenir (geçerli sürüm, Layer III, bit hızı ve örnekleme indeksi); gevşek `FF Ex` eşlemesi UTF-16 metni gibi dosyaları kabul ederdi.
- Olduğu gibi saklanan ses ve yazı tipi dosyalarında biçimlendirme/betik imzası (`<script`, `<html`, `<svg`, `<?php`, `<!doctype`, `<iframe`, `<body`, `javascript:`; büyük/küçük harf duyarsız) bulunursa 415 (polyglot savunması; asıl savunma nginx `nosniff` + CSP `sandbox`). Görsellerde yeniden kodlama dosya sonuna eklenmiş içeriği zaten atar.
- Görsel sınırları: uzun kenar ≤ 4096, toplam piksel ≤ 16.000.000, kısa kenar ≥ 16; yeniden kodlanmış çıktı ≤ 20 MiB (WebP → PNG büyümesi), aşan 413 `file_too_large`. Çözücü paniği 400 `corrupt_file`'dır.
- Dosya adı `crypto/rand` ile üretilen 32 hex + imzadan türetilen uzantı (`jpg`, `png`, `mp3`, `ogg`, `wav`, `m4a`, `woff2`; WebP PNG'ye dönüştüğü için `webp` yazılmaz); kullanıcı dosya adı yolda hiç kullanılmaz (yol gezinmesi imkânsız). Orijinal ad son yol bileşenine indirgenir, kontrol/biçim karakterleri (NUL, CR/LF, yön geçersiz kılma) ve geçersiz UTF-8 atılır, 120 rune'a kısaltılır (boşsa `upload`). Yazma: önce aynı dizinde `.tmp-*` geçici dosya, `fsync`, sonra `rename`; her hata yolunda geçici dosya silinir, kayıt yazılamazsa son dosya da silinir. Anahtar `^[0-9a-f]{32}\.(uzantı)$` dışında reddedilir, alt dizin sembolik bağsa yazılmaz, kök `EvalSymlinks` ile sabitlenir. İzinler: dosya 0640, dizin 0750 (nginx grup üzerinden okur; DEPLOY §6 `user: 65532:101`).
- Multipart okuma `http.MaxBytesReader` ile 12 MiB + 64 KiB sınırlı; aşan istek gövdesi okunmadan 413.
- Aynı anda çözülen görsel sayısı semaforla sınırlıdır (bellek koruması): varsayılan **1**, `MEDIA_DECODE_CONCURRENCY` ile 1–8 ayarlanır (16 MP görsel çözülmüşken ≈ 64 MiB; yuva sayısı × bu değer bellek tavanıdır).
- `/uploads` volume'ü nginx tarafından `X-Content-Type-Options: nosniff`, uzantıya göre sabit `Content-Type` ve `Content-Security-Policy: default-src 'none'; sandbox` başlıklarıyla sunulur; `autoindex off`.

### 9.7 Aynı origin ve CORS

- Üretimde frontend ve API aynı origin'dir (`https://sorla.msheker.dev`, nginx `/api` vekilliği). API CORS başlığı **göndermez**; çapraz origin istekleri tarayıcı engeller.
- Geliştirmede Vite proxy'si `/api` ve `/uploads`'u API'ye iletir; yine aynı origin. CORS middleware'i yoktur.

### 9.8 Güvenlik başlıkları (nginx, tüm HTML ve API yanıtları)

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self';
  object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
Cross-Origin-Opener-Policy: same-origin
```
`style-src 'unsafe-inline'` motion kütüphanesinin satır içi stil yazması ve tema renklerinin CSS değişkeni olarak satır içi atanması içindir. Harici yazı tipi/CDN yoktur; yazı tipleri self-host edilir.

### 9.9 Gizli bilgiler

`.env`, `JWT_SECRET`, `SEED_ADMIN_PASSWORD`, veritabanı şifresi ve host PIN'leri commit edilmez. Gerekli ortam değişkenleri ve örnek değerler `backend/.env.example`'da (değerler sahte). Bu şartnamenin adlandırdığı değişkenler: `JWT_SECRET` (§8.2), `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (§3.2), `ANSWER_GRACE_MS` (§4.5), `APP_ENV`, `ALLOW_DB_RESET` (§8.13), `LOG_FORMAT`, `LOG_LEVEL`, `TEST_DATABASE_URL` (ayrıntı CODING_RULES.md), `TRUSTED_PROXIES` (§9.5), `HOST_PIN_IP_MAX_FAILURES`, `HOST_PIN_MAX_FAILURES`, `HOST_PIN_LOCK_MINUTES` (§9.3). Açık kayıt, kayıt bayrağı, PIN pepper'ı ve yapılandırılabilir JWT ömrü yoktur (JWT 12 saat sabit, PIN yalnızca bcrypt).

---

## 10. Çok Dillilik

### 10.1 Arayüz dili tespiti

- **Stüdyo, host, play:** sırasıyla (1) kullanıcının seçimi (`localStorage` `sorla.lang`), (2) admin için `User.ui_locale`, (3) `navigator.languages` içinde `tr` ya da `en` ile başlayan ilk değer, (4) hiçbiri yoksa `en` (S16). i18next-browser-languagedetector `order: ['localStorage', 'navigator']`, `lookupLocalStorage: 'sorla.lang'`, `supportedLngs: ['tr','en']`, `nonExplicitSupportedLngs: true`.
- **Display:** Arayüz dili tarayıcıdan **alınmaz**; oturumun `content_locale`'ıdır (projeksiyon bilgisayarının dili seyirciyle ilgisizdir). Host `set_locale` ile değiştirir; display hem arayüzü hem içeriği o dile çevirir.
- Dil seçici: stüdyo, host ve play'de üst barda; display'de yoktur.
- `<html lang>` aktif dile göre güncellenir.

### 10.2 Çeviri anahtarı düzeni

- Dosyalar: `frontend/src/locales/{tr,en}/{common,studio,host,play,display,errors}.json`. Her ekran kendi namespace'ini ve `common`'u yükler.
- Anahtarlar `alan.öğe` biçiminde, küçük harf ve `snake_case`: `host.controls.reveal`, `play.answer.locked`, `errors.answer_window_closed`.
- API hata kodları birebir `errors.<kod>` anahtarıdır; bilinmeyen kod `errors.unknown` ile gösterilir ve konsola uyarı yazılır.
- Çoğullar i18next `_one`/`_other` sonekleriyle (`team_count_one`, `team_count_other`).
- TR ve EN aynı commit'te eklenir; CI'da iki dil dosyasının anahtar kümelerinin eşitliğini denetleyen test vardır (`i18n-sync` skill'i).
- Sunucu arayüz metni üretmez; yalnızca kodlar ve içerik metinleri döner.

### 10.3 İçerik dili

- Model §3.1. Stüdyoda her `LocalizedText` alanı yarışmanın `content_locales` sırasıyla sekmeli düzenlenir; varsayılan dil sekmesi zorunlu işaretlidir; eksik çeviriler readiness'ta uyarı (hata değil) olarak listelenir.
- Play istemcisi `?lang=` ile kendi dilini seçebilir (yalnızca `content_locales` içinden; değilse yok sayılır ve oturum dili kullanılır). Varsayılan: arayüz dili `content_locales` içindeyse o, değilse oturum dili.
- Ses dosyaları dile bağlı değildir (S17).

### 10.4 Tarih ve sayı biçimi

- Sunucu tüm zamanları UTC RFC 3339 (ms) yazar. İstemci `Intl.DateTimeFormat(aktifDil, {timeZone: tarayıcı saat dilimi})` ile gösterir.
- Sayılar `Intl.NumberFormat(aktifDil)` (TR: `1.250`, EN: `1,250`). Puanlar tamsayıdır.
- Geri sayım saniye cinsinden tamsayı (yukarı yuvarlanmış; 0,2 sn kaldıysa `1`); son 5 saniyede ondalık gösterimi yoktur.
- CSV'de zaman `YYYY-MM-DD HH:MM:SS` biçiminde **Europe/Istanbul** saatiyle yazılır (dışa aktarmayı okuyacak kişi Türkiye'dedir varsayımı; S18).

---

## 11. Hata ve Kenar Durumlar

| # | Durum | Karar |
|---|---|---|
| E1 | Cevap son saniyede, sunucuya süre bittikten sonra ulaşıyor | `received_at ≤ deadline_at + 250 ms` ise kabul, değilse 409 `answer_window_closed`. Play arayüzü "Süre doldu, cevabın alınmadı" gösterir. İstemcinin gönderim anı dikkate alınmaz. |
| E2 | Aynı grubun iki cihazı aynı anda farklı şık gönderiyor | Kısmi benzersiz indeks; ilk commit eden kazanır, diğeri 409 `already_answered` + kazanan `option_id`. İki cihaz da SSE ile grubun cevabını görür. |
| E3 | Aynı cihaz çift tıklıyor / ağ yeniden deniyor | Aynı `request_id` → aynı cevap, 200. Arayüz ilk tıklamadan sonra butonları kilitler. |
| E4 | Host ve player aynı anda aynı grup için cevap giriyor (`both`) | E2 ile aynı; kaybeden 409. Host farklı şık istiyorsa override (§4.7). |
| E5 | Host, `players` modunda bir grubun cevabını girmeye çalışıyor | 409 `answer_mode_forbids_host`; düzeltme yalnızca override ile ve `reason` zorunlu. |
| E6 | Reveal ile son saniye player cevabı yarışıyor | Reveal oturum satırına `FOR UPDATE`, cevap `FOR SHARE` alır; hangisi önce kilitlerse o sıra geçerli. Reveal önce ise cevap 409 `answer_window_closed`; cevap önce ise puanlamaya girer. |
| E7 | Süre bitimi ile host'un `add_time`'ı yarışıyor | Her ikisi oturum satırını kilitler. Zamanlayıcı önce ise durum `locked` olur ve `add_time` 409 `invalid_transition` alır; host `reopen` kullanır. |
| E8 | İki host cihazı aynı anda farklı eylem (biri `reveal`, biri `skip`) | İlk commit eden uygular; diğeri `from_version` eskidiği için 409 `version_conflict`. Aynı eylem ise ikincisi 200 `applied: false`. |
| E9 | Host bağlantısı kopuyor | §4.9: durum korunur, süre biterse kilitlenir, 15 sn sonra display "Sunucu bağlantısı bekleniyor" gösterir. |
| E10 | Display bağlantısı kopuyor | Display yeniden bağlanır ve tam durumu çeker; ses efektleri (ör. reveal sesi) yeniden bağlanmada **çalınmaz** (yalnızca canlı geçişte çalınır; istemci son çaldığı `version`'ı tutar). |
| E11 | Player telefonu kilitleniyor / sekme arka plana gidiyor | Görünür olunca (`visibilitychange`) SSE yeniden kurulur ve durum çekilir; pencere hâlâ açıksa cevap verilebilir. |
| E12 | API süre işlerken yeniden başlıyor | Başlangıç taraması (§4.5). Kesinti süresince gelen cevaplar bağlantı hatası alır; istemci aynı `request_id` ile yeniden dener, kabul edilip edilmeyeceği `received_at`'e göre belirlenir (yeniden deneme anı = yeni `received_at`). |
| E13 | Veritabanı kısa süre erişilemez | Tüm uçlar 503 `db_unavailable`; zamanlayıcı kapanışı başarısız olursa 1 sn sonra yeniden dener; tembel kontrol de kapatır. |
| E14 | Oyun sırasında yeni grup eklemek | Yalnızca oturum `lobby`, `revealed` ya da `scoreboard`'dayken (`PUT /stages/:id/teams`, ekleme yönü). Yeni grup 0 puanla başlar (taşıma yok); kaçırdığı sorular için puan yoktur. Host gerekirse `manual` puan verir. Etap 20 grup sınırı geçerli. |
| E15 | Oyun sırasında grubu çıkarmak | `withdraw`; satır silinmez. Puan olayları kalır ama sıralamaya ve ilerlemeye girmez. Grubun cihazlarının cevap verme yetkisi biter (403 `team_not_in_stage`); play ekranı "Grubunuz bu etaptan çekildi" gösterir. `answering` sırasında çekilirse o sorudaki cevabı da puanlanmaz. Geri alma: yok (karar S19). |
| E16 | Etapta aktif grup 2'nin altına düşüyor | Oyun devam eder (tek grupla da oynanabilir); host arayüzü uyarı gösterir. Oturum açarken ≥ 2 şartı aranır. |
| E17 | Hiç cevap gelmeden reveal | Normal; puan olayı yazılmaz. |
| E18 | Hiçbir grup doğru bilmedi / herkes doğru bildi | Normal; `fixed` kuralında sırasıyla 0 olay / N olay. |
| E19 | Soru oynanırken admin soruyu stüdyoda düzenlemeye çalışıyor | 409 `question_already_played` (gösterildiği andan itibaren). Henüz gösterilmemiş sorular düzenlenebilir; değişiklik o soru gösterildiğinde geçerli olur. |
| E20 | Admin canlı yarışmada yeni soru ekliyor | İzinli (canlı etapta da); `position` sona eklenir; host'un sıradaki soru önizlemesi SSE ile güncellenir. |
| E21 | Admin canlı etapta soru siliyor | Oynanmamışsa izinli; oynanmışsa 409. |
| E22 | Canlıda tema değişiyor | Durum yanıtının `theme` nesnesi değişir; `changed` gönderilir; ekranlar yeni temayı uygular. Kontrast kuralı yine geçerli. |
| E23 | Bir medya dosyası (soru sesi) diskte yok | Durum yanıtı URL'yi yine döner; display yükleme hatasında sesi atlar ve konsola uyarı yazar; oyun durmaz. Host ses indirmediği ve display'den host'a geri kanal olmadığı için host ekranı bu hatayı göremez. |
| E24 | Display'de ses otomatik oynatma tarayıcı tarafından engelleniyor | Display ilk açılışta tam ekran "Başlat" katmanı gösterir; kullanıcı etkileşimiyle ses kilidi açılır. Engel sürerse sessiz devam eder ve köşede "Ses kapalı" gösterir. |
| E25 | Grup kodu sızdı / yanlış kişiye verildi | Admin `rotate-code`: cihazlar anında `revoked` alır; yeni kod dağıtılır. Oyun sırasında yapılırsa o grup yeni kodla yeniden katılana kadar cevap veremez. |
| E26 | Grup 6. cihazla katılmaya çalışıyor | 409 `team_device_limit`; host panelinde cihaz listesi ve "çıkar" düğmesi vardır. |
| E27 | Host PIN unutuldu | Admin yeni PIN belirler; tüm host oturumları kapanır. Oyun oturumu etkilenmez. |
| E28 | Host PIN'i 5 kez yanlış | 15 dk kilit (yarışma başına). Canlı yarışmada bu bir hizmet engelleme yüzeyidir; admin PIN'i yeniden belirleyerek kilidi açar. Zaten açık host oturumları etkilenmez. |
| E29 | Aynı anda ikinci etabın oturumu açılmak isteniyor | 409 `session_open` (yarışmada açık oturum varken). |
| E30 | Önceki etap kesinleşmeden sonraki etap başlatılıyor | 409 `previous_stage_incomplete`. |
| E31 | Etap kesme noktasında eşitlik | §6.6; `finalize` karar olmadan 409 `tie_unresolved`. |
| E32 | Oturum iptal edilip etap yeniden oynanıyor | Yeni oturum; eski oturumun olayları sıralamaya girmez; `SessionQuestion`'lar yeni oturumda yeniden oluşur (sorular "oynanmış" sayılır ve düzenlenemez kalır). `carry_in` olayları etap bazlıdır, yeniden yazılmaz. |
| E33 | Soru metni oturum dilinde eksik | §3.1 geri dönüş: varsayılan dil. Host panelinde soru kartında "Bu dilde çeviri yok" rozeti. Readiness bunu uyarı olarak önceden gösterir. |
| E34 | `content_locales`'tan bir dil canlıda çıkarılmak isteniyor | 409 `competition_live`. |
| E35 | İstemci saati yanlış (dakikalarca ileri/geri) | Geri sayım `server_now` ofsetiyle çizildiği için doğru görünür; karar zaten sunucuda. |
| E36 | Çok uzun süre `paused` kalan oturum | Sınır yok; host token 12 saatte kayar. 24 saatten uzun hiç geçiş olmayan açık oturum host panelinde "Bayat oturum" uyarısıyla gösterilir; otomatik iptal yoktur. |
| E37 | Yükleme sırasında disk dolu | Geçici dosya yazımı hata verir → disk dolu/kota (`ENOSPC`/`EDQUOT`) 507 `storage_full`, diğer yazma hataları 500 `internal_error`; geçici dosya silinir, kayıt açılmaz. `/health/ready` disk durumunu denetlemez (S20). |
| E38 | Kullanıcı medyayı silmeye çalışıyor ama soru kullanıyor | 409 `media_in_use` + `usage_count`. |
| E39 | Display anahtarı yanlışlıkla paylaşıldı | Display yalnızca herkese açık görünümü verir (doğru cevap reveal'dan önce yok); risk düşük. Admin anahtarı iptal eder → `revoked`. |
| E40 | Bir soru `skip` edildikten sonra yeniden gösteriliyor | Aynı `SessionQuestion` satırı `shown`'a döner, `ordinal` değişmez; önceki iptal edilmiş cevaplar geçersiz kalır, gruplar yeniden cevap verir. |
| E41 | Rekey/void, etap `stage_results` iken yapılıyor | İzinli; sıralama ve eşitlik yeniden hesaplanır, varsa `tie_resolution` geçersizleşir ve temizlenir. |
| E42 | Son soru reveal edilmeden `end_stage` | 409 `invalid_transition` (yalnızca `revealed`/`scoreboard`'dan). Host önce `skip` ya da `reveal` yapar. |
| E43 | Etapta hiç soru oynanmadan bitirme | 409 `no_scored_questions`; host oturumu `abort` edebilir. |

---

## 12. Kararlar ve Açık Sorular

Durum sütunu: **Karar** = kullanıcı tarafından karara bağlandı, kod normal yazılır; **Varsayılan** = varsayılan davranış uygulanır ve değişebilir, kod `// AÇIK SORU: Sxx` yorumu taşır; **Açık** = belirtilen zamana kadar yeniden gözden geçirilecek, kod varsayılanı uygular ve `// AÇIK SORU: Sxx` yorumu taşır. Bir durum değiştiğinde bu tablo ve ilgili bölüm aynı değişiklikte güncellenir.

| Kod | Soru | Durum | Karar / varsayılan |
|---|---|---|---|
| S01 | Admin JWT'si host PIN'i olmadan oyun kontrol uçlarını kullanabilmeli mi? ("Host paneli için ek PIN" ifadesi adminin de PIN girmesini mi gerektiriyor?) | Varsayılan | Hayır; admin de PIN girer. Admin yalnızca `abort`'u JWT ile yapabilir. |
| S02 | Birden çok admin varsa yarışmalar sahibine özel mi olmalı (okul/kurum bazlı ayrım)? | Karar | Hayır. Tüm adminler tüm yarışmaları görür ve düzenler (tek kiracı); sahiplik denetimi yoktur (§3.2). |
| S03 | Birden çok doğru şık (ya da "hepsi doğru") desteklenecek mi? | Karar | Hayır; tam 1 doğru. |
| S04 | Şıklar grup ya da oturum başına karıştırılmalı mı? | Karar | Hayır; yazıldığı sıra. |
| S05 | Grup, pencere açıkken cevabını değiştirebilmeli mi? | Karar | Hayır; ilk cevap kesin, ikinci gönderim 409 `already_answered`. "Değiştir/geri al" arayüzü ve bunu açan ayar yoktur (§4.7). |
| S06 | Kesinleşmiş etap yeniden açılabilmeli mi (sonraki etap başlamadıysa)? | Açık | Hayır (varsayılan). Üretim öncesi gözden geçirilecek (ROADMAP açık kararlar). |
| S07 | Sıralama için önbellek/özet tablo gerekli mi? | Karar | Hayır; sıralama her istekte `SUM(delta)` ile hesaplanır (§6.4). |
| S08 | Eşitlik bozucu olarak cevap hızı kullanılacak mı (yalnızca `players` modunda)? | Açık | Hayır (varsayılan); puan → doğru sayısı → host kararı. ROADMAP Faz 2 eşitlik testlerinden önce teyit edilecek. |
| S09 | Yalnızca eşit grupların katıldığı ayrı bir eşitlik turu (ayrı soru havuzu) olacak mı? | Açık | Hayır (varsayılan); host elle karar verir ya da normal bir soruyu daha oynatır. ROADMAP Faz 2 eşitlik testlerinden önce teyit edilecek. |
| S10 | Doğrulama hatalarında alan bazlı ayrıntı (`fields`) zarfa eklenecek mi? | Karar | Hayır; yalnızca kod (400 `validation_failed` ya da daha özel kod). |
| S11 | Admin şifresinde sızmış şifre listesi kontrolü yapılacak mı? | Karar | Hayır; uzunluk kuralı (§8.2). |
| S12 | Yarışma ya da soru içe aktarma ilk sürümde olacak mı? | Karar | Yarışma JSON içe aktarma ilk sürümde yok (dışa aktarma var). Soru CSV içe aktarma ROADMAP Faz 2'de; yalnızca CSV, xlsx yok (§8.5). |
| S13 | Admin JWT'si `sessionStorage` yerine `httpOnly` cookie'de mi tutulmalı? | Karar | `sessionStorage` + Bearer (§9.2). |
| S14 | Görsellerde EXIF yönü uygulanacak mı? | Karar | Hayır; metadata atılır, yön uygulanmaz (§9.6). |
| S15 | Ses dosyalarında süre/ses seviyesi (LUFS, tepe) denetimi olacak mı? | Karar | Hayır; yalnızca bayt imzası ve boyut (≤ 10 MiB) denetlenir (§9.6). |
| S16 | Tarayıcı dili TR/EN değilse arayüz hangi dilde açılmalı? | Karar | `en` (§10.1). |
| S17 | Soru ve şık sesleri dile göre ayrı olabilmeli mi? | Karar | Hayır; tek ses dosyası (§10.3). |
| S18 | CSV dışa aktarmadaki saat dilimi sabit mi, yarışma ayarı mı? | Karar | Sabit Europe/Istanbul (§10.4). |
| S19 | Çekilen (`withdrawn`) grup aynı etaba geri alınabilmeli mi? | Karar | Hayır (§11 E15). |
| S20 | `/health/ready` yükleme diskinin doluluğunu denetlemeli mi? | Karar | Hayır; yalnızca veritabanı (§8.13). |
| S21 | Bir etap içinde gruplar alt gruplara bölünecek mi? | Karar | Hayır; etaptaki tüm gruplar aynı anda. |
| S22 | Seyirci (display dışında, kimliksiz izleme) ekranı olacak mı? | Karar | Hayır; ilk sürümde yok. |
| S23 | `AutoMigrate`'ten sürümlü migration'a geçiş ne zaman? | Karar | İlk üretim dağıtımından önce baseline sürümlü migration'a geçilir (ROADMAP); o zamana dek `AutoMigrate` + `schema_extras.go` (§2). |
| S24 | Prova modu nasıl sağlanır? | Karar | Yarışmayı kopyalamak (`POST /competitions/:id/clone`, §3.3, §8.3). `is_rehearsal` alanı, "tek tıkla sıfırla", bot istemci ve özel prova oturumu yoktur; prova kopyası yarışma silme akışıyla silinir. |
| S25 | Sesler hangi istemcide çalar? | Karar | Yalnızca display. Play ve host ses indirmez; `PlayState`/`HostState`'te ses URL'si yoktur (§5.1). Ses yuvaları DESIGN.md §7.1'deki 13 yuvadır (§3.4). |
| S26 | Uzun metinli sorular (şiir, paragraf) nasıl sunulur? | Karar | Soru cümlesi en çok 280 rune; ayrı isteğe bağlı `passage` alanı en çok 600 rune, satır sonları korunur (§3.8). Sınırlar §3.1'dedir (şık 140). 600'ü aşan metin bu sürümde yoktur; sayfalı metin BACKLOG'da. Display/play düzeni DESIGN.md §8.6. |
| S27 | Cevap kabulü host'un iyimser kilidini bozmalı mı? | Karar | Hayır: `version` (host kilidi) ile `rev` (SSE ve tazelik) ayrıldı (§3.11). Cevap kabulü ve host cevap girişi yalnızca `rev`'i artırır. Uygulamada netleşen iki nokta: `system_deadline` koşulu `now > deadline + ANSWER_GRACE_MS` (zamanlayıcı +1 ms'de tetiklenir, §4.5/E1 ile tutarlı); süre dolduktan sonra eski `from_version` ile gelen `add_time` önce `version_conflict` alır, güncel sürümle gelen `invalid_transition` alır (§4.4, E7 buna uyar). |
