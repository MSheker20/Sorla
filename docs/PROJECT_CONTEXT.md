# PROJE TEKNİK ŞARTNAMESİ: Sorla

> Bu belge Sorla'nın teknik sözleşmesidir: varlıklar, oyun durum makinesi, cevap sızıntısı kuralları, puanlama, SSE ve REST sözleşmesi, güvenlik ve kenar durum kararları. `CLAUDE.md`'deki yığın, karar özeti ve kritik kurallarla çelişen bir ifade bulunursa `CLAUDE.md` geçerlidir ve bu belge düzeltilir.
> Kodlama kuralları `docs/CODING_RULES.md`, görsel kimlik `docs/DESIGN.md`, faz planı `ROADMAP.md`, dağıtım `docs/DEPLOY.md` içindedir; burada tekrarlanmaz.
> Bu belgedeki "ilk sürüm" ifadesi ilk yayınlanabilir sürümü, yani ROADMAP'teki Faz 1–5'in (Faz 4.5 yeniden tasarım dahil) toplamını anlatır; "Faz N" ifadesi yalnızca ROADMAP fazlarını gösterir. İlk sürüm dışı bırakılan konular açıkça "sonra" diye işaretlidir. Kararlar ve hâlâ açık sorular **§12 Kararlar ve Açık Sorular** tablosundadır; durumu "Varsayılan" ya da "Açık" olan bir konuya dokunan kod varsayılan davranışı uygular ve `// AÇIK SORU: Sxx` yorumu taşır.

---

## 1. Proje Özeti ve Roller

**Sorla**, okullar ve topluluklar için canlı sunulan, çok gruplu, çoktan seçmeli bir bilgi yarışması platformudur. İçerik ile oynatma ayrıdır:
- **Quiz** içeriktir: sorular, şıklar, medya, tema, varsayılan ayarlar ve isteğe bağlı hazır gruplar. Quiz hiç "bitmez"; istenildiği kadar oynatılır ve her zaman serbestçe düzenlenir.
- **Oyun** (teknik adı `Game`) bir quiz'in bir oynatılışıdır: katılım modu, oyun PIN'i, gruplar, etaplar, oturumlar, cevaplar, puan olayları ve sonuçlar oyuna aittir. Oyun açılırken quiz'in soruları oyuna **anlık kopya** olarak dondurulur; quiz'de sonradan yapılan değişiklik açık ya da geçmiş oyunu etkilemez.

Oyun açılırken iki **katılım modundan** biri seçilir (§3.3):
- **Açık giriş** (`open`): oyuncular display'deki QR'ı tarar ya da 6 haneli **oyun PIN'ini** girer, grup adını kendileri yazar. Önceden grup yoktur; oyun tek turdur (tek etap).
- **Hazır gruplar** (`teams`): gruplar quiz'de önceden tanımlıdır, her grubun basılı kartındaki 8 karakterli **giriş kodu**/QR'ı ile girilir. Oyun isteğe bağlı olarak çok etaplı eleme olabilir: her etapta 2–20 grup (teknik adı `Team`) aynı anda aynı soruları cevaplar; etap sonunda ayarlanan kurala göre ilk X grup sonraki etaba geçer, puanlar isteğe bağlı taşınır.

### 1.1 Roller

| Rol | Kimlik | Nasıl elde edilir | Yetki |
|---|---|---|---|
| `admin` | Stüdyo hesabı (e-posta + şifre); hesaplar birden çoktur, içerik hesaba özeldir (S42) | `POST /auth/login` → JWT | Tüm içerik (quiz, soru, medya, tema, hazır gruplar), oyun açma (açan cihaz için host oturumu üretilir), host/display/player oturumlarını iptal etme, sonuçları dışa aktarma. Oyun kontrol uçlarını JWT ile **çağıramaz** (S01); oyunu bir host oturumu üzerinden yönetir. |
| `moderator` | `users.duty = moderator` olan stüdyo hesabı (S57) | Site sahibi verir | `admin`'in kendi hesabındaki yetkileri + Keşfet bildirimleri, Keşfet'ten kaldırma, görevli olmayan hesabın paylaşma yetkisini 7/30 gün kapatma (EXPLORE.md). Bildirenin adını da göremez. Hesap ve paket yönetemez; özel quiz, sonuç ve e-posta göremez. |
| `host` | Oyun başına host oturumu | Oyunu açan admin isteğiyle ya da `POST /games/:id/host-sessions` (admin) ya da tek kullanımlık telefon eşleştirme bağlantısı (§9.3) → opak host token | Bir oyunu yönetir: soru gösterme, süre, kapatma, cevabı açma, puan düzeltme, cevap girme (`host`/`both` modunda), grup çıkarma, etap bitirme, display bileti ve telefon eşleştirme bağlantısı üretme. İçeriği **düzenleyemez**. |
| `player` | Grup cihazı | `POST /play/join` (açık girişte oyun PIN'i + grup adı; hazır modda grup kodu ya da QR) → opak player token | Yalnızca kendi grubunun adına, açık penceredeki soruya bir cevap gönderir; kendi grubunun durumunu ve genel skor tablosunu görür. |
| `display` | Projeksiyon ekranı | Host'un ürettiği tek kullanımlık display biletinin (§9.3) değiş tokuşu → opak display token | Yalnızca okuma: oyunun herkese açık görünümü. Hiçbir değişiklik yapamaz. |

Yetki sırası `admin > host > player` (CLAUDE.md). Bu sıra "admin her host ucunu çağırır" anlamına gelmez; her uç gerekli kimlik türünü açıkça ister (§9.1). `display` bir rol değil, salt okunur bir istemci türüdür ve sırada yer almaz. Hesapları yalnız site sahibi yönetir (§3.2, §8.2a). Moderatörlük ve site sahipliği `admin` kimliğinin üstüne eklenen görevlerdir, oyun yetkisi vermez.

### 1.2 Ekranlar

| Ekran | Yol (frontend) | Kimlik | Cihaz | Amaç |
|---|---|---|---|---|
| Yönetici stüdyosu | `/studio/*` | admin JWT | Masaüstü | Quiz kütüphanesi, soru editörü (satır içi görsel/ses yükleme), temalar, hazır gruplar ve grup kartı çıktısı, geçmiş oyunlar ve sonuçlar, hesap (şifre). "Oyna" ile oyun açar. |
| Host paneli | `/host/:gameId` | host token | Bilgisayar ve telefon (duyarlı; ikisi aynı anda bağlı olabilir) | Canlı oyunu yönetir; doğru cevabı ve tüm grupların cevaplarını görür; "Ekranı aç" ile display'i ikinci pencerede açar; "Telefonu bağla" QR'ı gösterir. |
| Host eşleştirme | `/host/pair#t=<bilet>` | eşleştirme bileti | Telefon | Bileti host token'a çevirir ve host paneline yönlendirir. |
| Display | `/display#t=<bilet>` | display bileti → display token | Projeksiyon/TV | Soru, şıklar, görsel, geri sayım, kim cevapladı, cevabın açılması, skor tablosu; açık girişte lobide PIN + QR. |
| Play | `/play` (PIN ya da kod girişi), `/play#p=<PIN>` (açık giriş QR'ı), `/play#c=<kod>` (grup kartı QR'ı) | player token | Telefon/tablet | Grubun cevap ekranı: yalnız şık harfi düğmeleri (soru ve şık metni yok, §5.1). |

Bilet, PIN ve kodlar URL'nin `#` sonrası parçasında taşınır; tarayıcı bu parçayı sunucuya göndermez, böylece nginx ve API loglarına düşmez. Frontend parçayı okur, istek gövdesinde ya da `Authorization` başlığıyla kullanır ve `history.replaceState` ile adres çubuğundan siler.

### 1.3 Tipik akış

1. Admin stüdyoda quiz'i hazırlar (sorular, görsel/ses, tema); hazır grup modu kullanılacaksa grupları tanımlar ve grup kartlarını yazdırır.
2. Admin quiz kartında "Oyna" der, katılım modunu seçer (hazır modda isteğe bağlı etap planı) → oyun açılır, ilk etabın oturumu `lobby`'de başlar ve aynı pencerede host paneli açılır (§8.3).
3. Host "Ekranı aç" ile display'i ikinci pencerede açar ve projeksiyona sürükler; isterse "Telefonu bağla" QR'ı ile telefonunu ikinci kumanda olarak eşler.
4. Gruplar katılır (açık girişte PIN + grup adı, hazır modda kod); display'de katılan gruplar görünür.
5. Host sırayla: soruyu göster → süreyi başlat → (süre biter ya da host kapatır) → cevabı aç (puanlar yazılır) → skor tablosu → sonraki soru.
6. Son sorudan sonra host etabı bitirir; sıralama hesaplanır; eşitlik varsa host karar verir; etap kesinleşir. Son etap kesinleşince oyun `finished` olur.
7. Admin oyunun sonuçlarını Excel dosyası olarak indirir. Quiz aynı ya da düzenlenmiş haliyle yeniden oynatılabilir; prova normal bir oyundur.

---

## 2. Teknoloji Yığını

Sürümler CLAUDE.md'de 2026-11-30 itibarıyla doğrulanmıştır; kurulumda yeniden doğrulanır. Burada listelenmeyen bir kütüphane eklenmeden önce `search-first` skill'i ile araştırılır ve bu bölüm güncellenir.

- **Backend:** Go 1.27.5, Gin 1.12, GORM 1.31 + `gorm.io/driver/postgres` 1.6, pgx 5.13, golang-jwt 5.4, `log/slog`. Görsel boyut okuma/yeniden kodlama standart kütüphane `image/jpeg`, `image/png` ile; ek paketler §2.1'de.
- **Dizin yapısı:** `backend/` altında, kökte `go.work`. `cmd/api`, `cmd/seed`; `internal/{config,controllers,middleware,models,realtime,repository,services}`; `pkg/` altında bağımsız paketler: `pkg/scoring` (puan kuralları, §6), `pkg/mediaproc` (yükleme doğrulama, §9.6), `pkg/i18ntext` (çok dilli metin tipi, §3.1), `pkg/tokens` (opak token ve bilet üretme/özetleme).
- **Veritabanı:** PostgreSQL 19 (`postgres:19-alpine`). Tüm zaman alanları `TIMESTAMPTZ`, UTC yazılır. Kimlikler `UUID` (`gen_random_uuid()`, v4). Geliştirmede şema `AutoMigrate` ile kurulur; üretimde (`APP_ENV=production`) gömülü sürümlü SQL migration'larıyla (`internal/models/migrations/`, `0001_baseline` dahil; S23). Geliştirmede GORM etiketiyle ifade edilemeyen kısmi benzersiz indeksler, CHECK kısıtları ve tetikleyiciler AutoMigrate'ten hemen sonra idempotent SQL ile (`CREATE ... IF NOT EXISTS`, `CREATE OR REPLACE`) kurulur (`internal/models/schema_extras.go`).
- **Frontend:** `frontend/` — Vite 8, React 19.3, TypeScript 7.x (uyumsuzlukta 6.x), Tailwind v4, shadcn tarzı bileşenler, TanStack Query 5, React Router 8, i18next 27 + react-i18next 18 + i18next-browser-languagedetector, motion 14. Testler Vitest 5, Playwright 1.65. Tasarım tokenları yalnızca `src/index.css`'te.
- **Gerçek zamanlı:** SSE, hafif `changed` olayları (§7). Hub bellek içi; API **tek replica**.
- **Dağıtım:** ilkbyte VPS, `docker compose` (db + api + web). `web` = nginx-unprivileged 1.31-alpine; statik dosyaları, `/uploads` altındaki medyayı ve `/api` → API vekilliğini sunar. Adres `https://sorla.msheker.dev`.
- **Diller:** TR ve EN (arayüz + içerik).

### 2.1 Ek bağımlılıklar

CLAUDE.md yığınında olmayan, bu şartnamenin gerektirdiği paketler. Sürümler kurulumda `go get` / `npm view` ile doğrulanır ve CLAUDE.md'ye işlenir; aşağıda sürüm yazılmayanlar için sürüm henüz doğrulanmamıştır.

| Paket | Taraf | Gerekçe |
|---|---|---|
| `golang.org/x/crypto/bcrypt` | backend | Admin şifresi özeti (cost 12, §9.2). |
| `golang.org/x/image/webp` | backend | WebP görselleri çözüp PNG'ye yeniden kodlamak (§9.6); standart kütüphanede WebP çözücü yok. |
| `@fontsource-variable/archivo` | frontend | Ana yazı tipi, self-host (DESIGN.md §3.2; harici CDN yok, §9.8). |
| `@fontsource/ibm-plex-mono` | frontend | Mono yazı tipi, self-host (DESIGN.md §3.2). |
| QR kütüphanesi (öneri: `qrcode.react`; alternatif `qrcode`) | frontend | Grup kodu kartındaki (`/play#c=<KOD>`), display lobisindeki açık giriş (`/play#p=<PIN>`) ve host ekranındaki telefon eşleştirme (`/host/pair#t=<bilet>`) QR'larını tarayıcıda üretmek (§9.3, §9.4). **Açık:** seçim kurulumda `search-first` ile kesinleşir. 2026-11-30 npm kaydı: `qrcode.react` 4.2.0 (ISC, React SVG bileşeni; yazdırmada ölçeklenir), `qrcode` 1.5.4 (MIT, canvas/SVG/dataURL). |

---

## 3. Veri Modeli

Genel kurallar:
- Her tabloda `id UUID PK DEFAULT gen_random_uuid()`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`; değiştirilebilir tablolarda `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
- İki katman vardır: **içerik** (`Quiz`, `Competition`, `CompetitionStage`, `CompetitionTeam`, `Question`, `Option`, `Theme`, `ThemeAsset`, `MediaAsset`) ve **oyun** (`Game` ve altındaki her şey). İçerik tabloları **sert silinir** ve oyunlardan bağımsız düzenlenir; oyun, açıldığı andaki içeriğin anlık kopyasını taşır (§3.3, §3.8). Oyun verisi (oturum, cevap, puan olayı) yalnızca oyunun ya da quiz'in bütünüyle silinmesiyle (§3.19 sonundaki silme kuralı) gider.
- Metin alanları kayıttan önce baştan/sondan kırpılır; uzunluk sınırları **rune** sayısıyla ölçülür.
- Sıralama alanları (`position`) 0'dan başlayan, aynı üst kayıt içinde benzersiz tamsayılardır; yeniden sıralama tek uçta, tek transaction'da tüm listeyi yazar.

### 3.1 Çok dilli içerik modeli (`LocalizedText`)

- Tip: `JSONB`, şekil `{"tr": "…", "en": "…"}`. Go tarafında `pkg/i18ntext.Text` (`map[Locale]string`, `Locale` ∈ {`tr`, `en`}), `driver.Valuer`/`sql.Scanner` uygular.
- Desteklenen dil kümesi sabittir: `tr`, `en`. Başka anahtar 400 (`unsupported_locale`).
- Boş string ile anahtarın olmaması eşdeğerdir; kayıtta boş değerler JSON'dan atılır.
- Her quiz'in `content_locales` (izinli içerik dilleri, en az 1) ve `default_locale` (`content_locales` içinde) alanı vardır.
- **Yazma doğrulaması:** Her `LocalizedText` alanında `default_locale` değeri zorunludur (boşsa 400 `missing_default_locale`). `content_locales` dışındaki bir dil gönderilirse 400. Diğer diller isteğe bağlıdır.
- **Okuma çözümlemesi (play/display/host):** İstenen dil `L` için sonuç sırasıyla: `text[L]` → `text[default_locale]` → sabit sırada (`tr`, `en`) ilk boş olmayan. Yanıt yalnızca çözülmüş metni ve `locale` alanını taşır (`{"text": "…", "locale": "en"}`); `locale` istenenden farklıysa istemci "çeviri yok" rozeti gösterebilir. Admin uçları ham `LocalizedText`'i döner.
- `default_locale` değiştirilirse yeni varsayılan dilde metni boş olan kayıtlar **silinmez ve bozulmaz**; değişiklik isteği bu kayıtların sayısını `missing_default_count` olarak döner ve oyun açılırken oynanabilirlik denetimi (§3.3) bunları engeller. Oyun, açılıştaki dil ayarlarının kopyasıyla oynar.
- Sınırlar (her dil için ayrı): quiz/etap/hazır grup adı 1–80 (açık girişte oyuncunun yazdığı grup adı 1–24, §3.6), soru metni (soru cümlesi) 1–500, **metin/pasaj** (şiir, paragraf, alıntı) 0–600, şık metni 1–140, açıklama 0–1000 rune. Uzun metin sorusu, kısa soru cümlesi + ayrı `passage` alanı olarak girilir (§3.8); 600'ü aşan metin bu sürümde desteklenmez (projeksiyonda okunurluk sınırı, DESIGN.md §8.6).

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
| `disabled_at` | TIMESTAMPTZ | NULL; doluysa hesap dondurulmuştur: giriş ve JWT reddedilir, açık oyunlar sürer |
| `is_platform_owner` | BOOLEAN | NOT NULL DEFAULT false; en çok bir satırda doğru (S50) |
| `duty` | VARCHAR(16) | NOT NULL DEFAULT `member`; CHECK ∈ (`member`,`moderator`) (S57). Site sahibi `is_platform_owner` ile kalır |
| `plan` | VARCHAR(16) | NOT NULL DEFAULT `standard`; CHECK ∈ (`limited`,`standard`,`trusted`,`institution`); hesabın sınırları (§3.2c, S58) |
| `password_pending` | BOOLEAN | NOT NULL DEFAULT false; panelden açılan hesabın sahibi şifresini henüz belirlemedi. Şifre hangi yolla yazılırsa yazılsın kapanır |
| `created_at`, `updated_at` | | |

- **Çok hesap (S42):** hesap = kullanıcı; her hesabın tek girişi vardır, içerik `owner_id` ile hesaba özeldir (`docs/ACCOUNTS.md`); tek istisna sahibinin Keşfet'te paylaştığı quizdir (S54). Açık kayıt ve hesap silme yoktur.
- **Hesap işlemleri** tek serviste (`services.Accounts`) toplanır; site sahibinin panel uçları (§8.2a) ve sunucuda `cmd/seed account create|list|reset-password|disable|enable|set-owner` aynı servisi kullanır. İlk hesap `cmd/seed` ile `SEED_ADMIN_EMAIL` + `SEED_ADMIN_PASSWORD`'den açılır; herhangi bir hesap varsa dokunulmaz.
- **Şifre** stüdyodaki "Hesap" ekranından değişir (`PUT /me/password`). `seed account reset-password` (ve `seed -reset-admin-password`) şifreyi değiştirir, `token_version`'ı artırır (tüm JWT'ler geçersiz), hesabın host ve display oturumlarını iptal eder. Seed ayrı süreçtir: açık host akışı en geç yenilenirken (~10 dk) kapanır, host istekleri hemen reddedilir.
- **Site sahibi (S50):** işareti yalnız `seed account set-owner --email …` verir ya da taşır; hiçbir uç yazamaz. Kısmi benzersiz indeks (`users_one_platform_owner`) ikinci sahibi veritabanında da engeller.

#### 3.2a `PlatformEvent` (hesap işlemlerinin kaydı)

| Alan | Tip | Kural |
|---|---|---|
| `id` | BIGSERIAL | PK; ekleme sırası |
| `source` | VARCHAR(8) | NOT NULL; CHECK ∈ (`panel`,`command`,`link`) |
| `actor_id` | UUID | FK → `users.id` RESTRICT; yalnız ve her zaman `panel`'de dolu |
| `action` | VARCHAR(24) | NOT NULL; `account_created`, `password_link_created`, `password_set` (bağlantı kullanıldı), `password_reset`, `account_disabled`, `account_enabled`, `owner_set`; Faz 5.6 ile `name_changed`, `own_name_changed` (kişi kendi adını değiştirdi), `duty_changed`, `plan_changed`, `override_set`, `override_removed`, `quiz_removed`, `quiz_unlocked`, `quiz_deleted`, `reports_dismissed`, `share_suspended` |
| `account_id` | UUID | NOT NULL; FK → `users.id` RESTRICT; işlemin yapıldığı hesap (quiz işlemlerinde quizin sahibi) |
| `detail` | JSONB | NULL; eski ve yeni değer (Faz 5.6). Ad, görev, paket: `{from, to}`; istisna: `{capability, from, to}`, uçlar `{value, expires_at, reason}` ya da `null`; quiz işlemlerinde `{quiz_id, quiz_title, reason}`, ad işlem anındakidir (S70). Bildiren hesap ve notlar yazılmaz |
| `created_at` | TIMESTAMPTZ | NOT NULL |

- İşlemle aynı transaction'da yazılır; şifre ve bağlantı yazılmaz. Durumu değiştirmeyen istek (zaten dondurulmuş hesabı dondurmak) kayıt üretmez.
- **Yalnız eklenir:** `UPDATE`, `DELETE` ve `TRUNCATE` tetikleyiciyle her koşulda reddedilir (puan olaylarındaki silme istisnası yoktur).

#### 3.2b `AccountLink` (şifre belirleme bağlantısı)

| Alan | Tip | Kural |
|---|---|---|
| `user_id` | UUID | PK; FK → `users.id` CASCADE. Hesap başına tek satır: yeni bağlantı eskisinin üstüne yazar |
| `link_hash` | VARCHAR(64) | NOT NULL, UNIQUE; kodun SHA-256 özeti. Ham kod yalnız üretim yanıtında bir kez döner |
| `expires_at` | TIMESTAMPTZ | NOT NULL; üretimden 48 saat sonra |

- Satır kullanılınca, hesap dondurulunca ya da şifre başka yolla (stüdyo, `cmd/seed`) değişince silinir. Kilit sırası her yerde önce `users`, sonra `account_links`.
- Kullanım: şifre yazılır, `tv` artar, hesabın bütün stüdyo, host ve display oturumları kapanır, giriş kilidi kalkar (bellek içi kilit: bağlantıyı kullanan IP için ve hesabın toplam sayacı). O ana kadar eski şifre çalışır.
- Panelden açılan hesapta bağlantı kullanılana dek rastgele bir şifrenin özeti durur; `password_hash` hiç boş kalmaz, giriş yanıtı ve süresi değişmez.

#### 3.2c Paket ve `AccountOverride` (hesap sınırları, S58)

Hesabın beş yetkisi vardır. Depolama dışındaki dördünü paket belirler; değerleri kodda tek yerde sabittir:

| Paket | `explore` | `share` | `open_games` | `teams_per_game` |
|---|---|---|---|---|
| `limited` (Kısıtlı) | 1 | 0 | 1 | 20 |
| `standard` (Standart) | 1 | 1 | sınırsız | 100 |
| `trusted` (Güvenilir) | 1 | 1 | sınırsız | 100 |
| `institution` (Kurum) | 1 | 1 | sınırsız | 100 |

`media_quota_mb` pakette yoktur (S71).

`account_overrides` pakete ya da site varsayılanına istisna ya da kısıtlama yazar:

| Alan | Tip | Kural |
|---|---|---|
| `user_id` | UUID | NOT NULL; FK → `users.id` |
| `capability` | VARCHAR(16) | NOT NULL; CHECK ∈ `explore`, `share`, `media_quota_mb`, `open_games`, `teams_per_game` |
| `value` | INTEGER | `explore`/`share` için 0 ya da 1; NULL yalnız `open_games`'te (sınırsız) |
| `expires_at` | TIMESTAMPTZ | NULL = kalıcı kayıt, dolu = süreli kayıt |
| `reason` | VARCHAR(200) | NULL |
| `created_by`, `created_at` | | kaydı yazan hesap ve zaman |

- Bir yetkide en çok bir kalıcı ve bir süreli kayıt birlikte durabilir. **Geçerli değer:** süresi dolmamış süreli kayıt → kalıcı kayıt → paket (depolamada site varsayılanı). İstek anında hesaplanır; süre dolunca kendiliğinden döner. Dolan kayıt, bildirimi yazılırken silinir (§3.2d).
- **Depolama varsayılanı:** site sahibi Yönetim'den değiştirir, veritabanında tutulur, yeniden başlatma gerekmez; hiç ayarlanmamışsa `MEDIA_QUOTA_MB` (500). Değişiklik `platform_events`'e yazılır. `media_quota_mb` istisnası 0–1.000.000 arasıdır.
- Sınırın küçülmesi veri silmez ve süren oyunu kesmez: dosyalar kalır, yalnız yeni yükleme, yeni oyun ve yeni paylaşım durur.
- `teams_per_game` ürünün kendi sınırlarını (§3.6: hazır grup 40, açık giriş 100) yükseltmez. Değer açılışta `games.max_teams`'e yazılır. Demo ne açık oyun ne grup sınırına takılır.

#### 3.2d `AccountNotification` (stüdyo zili, S63)

| Alan | Tip | Kural |
|---|---|---|
| `id` | BIGSERIAL | PK; liste sırası ve imleç |
| `user_id` | UUID | NOT NULL; FK → `users.id` CASCADE; bildirimi alan |
| `kind` | VARCHAR(32) | NOT NULL; türler ve `data` biçimleri EXPLORE.md "Stüdyo bildirimleri"; ayrıca `account_requested` `{request_id}`: yeni hesap isteği, yalnız site sahibine (S74); `feedback_received` ve `feedback_resolved` (S75) |
| `data` | JSONB | NOT NULL; işlemi yapanı içermez. Quiz adı anlık kopyadır |
| `created_at`, `read_at` | TIMESTAMPTZ | `read_at` NULL = okunmadı |

- Bildirilen işlemle aynı transaction'da yazılır. Kişinin kendi yaptığı değişiklik bildirim üretmez.
- Süre dolumu zamanlayıcısızdır: bildirimler okunurken bir kez yazılır.

#### 3.2e `AdminSession` (oturumu açık tutulan cihaz, S73)

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK; JWT'deki `sid` |
| `user_id` | UUID | NOT NULL; FK → `users.id` CASCADE |
| `token_hash` | VARCHAR(64) | NOT NULL, UNIQUE; cihaz anahtarının SHA-256 özeti. Ham anahtar yalnız çerezdedir |
| `token_version` | INTEGER | NOT NULL; hesabınkiyle eşleşmeyen satır geçersizdir |
| `label` | VARCHAR(60) | NOT NULL; `User-Agent`'tan "Chrome, Mac"; tanınmazsa boş |
| `created_at`, `last_used_at` | TIMESTAMPTZ | NOT NULL; giriş ve son yenileme |
| `expires_at` | TIMESTAMPTZ | NOT NULL; son yenilemeden 30 gün, en çok `created_at` + 90 gün |

- Satır yalnız girişte kutu işaretlenirse oluşur. Çıkışta, aynı tarayıcıdan yeni girişte ve listeden kapatılınca silinir; o cihazın JWT'leri de hemen düşer.
- Şifre değişimi ve "tüm oturumları iptal et" yalnız işlemi yapan cihazı bırakır (`token_version` yenisine taşınır). Şifre sıfırlama, bağlantıyla şifre belirleme ve dondurma `tv`'yi artırdığı için hepsini düşürür.
- Geçersiz satırlar saatte bir silinir.

#### 3.2f `AccountRequest` (hesap isteği, S74)

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `name` | VARCHAR(80) | NOT NULL |
| `email` | VARCHAR(254) | NOT NULL, UNIQUE: e-posta başına en çok bir bekleyen istek; ilki korunur |
| `place` | VARCHAR(16) | NOT NULL; CHECK ∈ `school`, `club`, `organization`, `personal` |
| `note` | VARCHAR(500) | NOT NULL; not yoksa boş metin |
| `locale` | VARCHAR(5) | NOT NULL; CHECK ∈ `tr`, `en`; açılan hesabın arayüz dili olur |
| `created_at` | TIMESTAMPTZ | NOT NULL |

- Tabloda yalnız bekleyen istekler durur; onaylanınca ya da reddedilince satır silinir.
- Toplam en çok 200 bekleyen istek saklanır.
- Ad, e-posta ve not loga ve bildirime yazılmaz.

#### 3.2g `FeedbackMessage` (geri bildirim, S75)

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | NOT NULL, FK `users` CASCADE; yazan hesap, host ekranında oyunun sahibi |
| `kind` | VARCHAR(16) | NOT NULL; CHECK ∈ `bug`, `idea`, `other` |
| `message` | VARCHAR(2000) | NOT NULL, boş olamaz |
| `page` | VARCHAR(200) | NOT NULL; `/` ile başlayan yol. Sorgu ve `#` parçası kabul edilmez: bilet ya da PIN taşıyabilirler |
| `app_version` | VARCHAR(20) | NOT NULL; istemcinin sürümü |
| `device` | VARCHAR(60) | NOT NULL; `User-Agent`'tan "Chrome, Mac" gibi kısa ad (§3.2e ile aynı) |
| `error` | VARCHAR(300) | NOT NULL; yalnız hata sayfasından yazılanda dolu |
| `created_at` | TIMESTAMPTZ | NOT NULL |
| `resolved_at` | TIMESTAMPTZ | NULL; boşsa bekliyor |

- Toplam en çok 500 bekleyen mesaj saklanır.
- Çözülen satır kalır ve yazana bildirim gider; silinen satır gider, bildirim üretmez.
- Mesaj ve hata metni loga yazılmaz.

### 3.3 `Quiz` ve `Game`

**`Quiz`** (içerik; durum alanı yoktur, "bitmez"):

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `title` | LocalizedText | NOT NULL |
| `description` | LocalizedText | NULL olabilir |
| `content_locales` | TEXT[] | NOT NULL DEFAULT `{tr}`; 1–2 öğe, ⊆ {tr,en} |
| `default_locale` | VARCHAR(5) | NOT NULL DEFAULT `tr`; `content_locales` içinde |
| `answer_mode` | VARCHAR(8) | NOT NULL DEFAULT `players`; CHECK ∈ (`players`,`host`,`both`); oyunun varsayılan cevap modu |
| `players_enabled` | BOOLEAN | NOT NULL DEFAULT true; oyunun varsayılan oyuncu girişi (§4.6) |
| `options_with_timer` | BOOLEAN | NOT NULL DEFAULT false; true ise şıklar display'e soruyla değil süreyle birlikte gelir (§5.1) |
| `grand_final` | BOOLEAN | NOT NULL DEFAULT true; Büyük final (§6.7): son sorularda puanlar salona kapanır, kazanan oyun sonunda adım adım açılır |
| `theme_id` | UUID | NULL; FK → `themes.id` ON DELETE SET NULL; NULL ise varsayılan Sorla teması (DESIGN.md) |
| `cover_asset_id` | UUID | NULL; FK → `media_assets.id` ON DELETE RESTRICT; tür `image`; quiz kartının kapak görseli (yoksa kart ilk soruyu quiz temasıyla çizer) |
| `is_demo` | BOOLEAN | NOT NULL DEFAULT false; hazır demonun geçici quiz'i (aşağıda) |
| `visibility` | VARCHAR(8) | NOT NULL DEFAULT `private`; CHECK ∈ (`private`,`public`); `public` quiz Keşfet'te görünür (S54) |
| `category`, `audience`, `shared_at` | | NULL; `public` iken dolu. Sabit listeler ve kurallar EXPLORE.md "Veri modeli" |
| `removed_at`, `removed_by`, `removed_reason`, `removed_note` | | NULL; doluysa quiz Keşfet'ten kaldırılmış ve kilitlidir (S56) |
| `created_at`, `updated_at` | | |

- Quiz başına en fazla 200 soru (409 `question_limit`).
- **Quiz'den açılan oyun hızlı oyundur** (COMPETITIONS.md Y1): her zaman `join_mode = open`, tek etap, tüm sorular. Hazır gruplar ve çok etaplı eleme yalnız yarışmadadır (§3.3a).
- **Oynanabilirlik** (oyun açılırken denetlenir; ayrıntılı liste `GET /quizzes/:id/readiness`, §8.3): en az 1 soru; tüm `LocalizedText` alanlarında `default_locale` dolu. Sağlanmazsa oyun açma 422 `quiz_not_ready`. Soru ve şık kuralları (2–6 şık, tam 1 doğru) yazma anında doğrulandığı için hazırlıkta yeniden çıkmaz.
- Quiz her zaman düzenlenebilir; açık oyun olması da engel değildir (oyun kendi kopyasını oynatır). `content_locales`/`default_locale` değişikliği de serbesttir; `missing_default_count` (§3.1) yalnızca bir sonraki oyunu engeller.
- Silme: `DELETE /quizzes/:id` gövdesinde `{"confirm_title": "<varsayılan dildeki başlık>"}` (yanlışsa 400 `confirmation_mismatch`); açık oyunu varsa 409 `game_open`; bir yarışmanın etabında ya da eşitlik quiz'i olarak kullanılıyorsa 409 `quiz_in_competition` + `competitions: [{id, title}]` (önce yarışmadan çıkarılır). Quiz'in tüm geçmiş oyunları da silinir (§3.19 sonu).
- **Canlı demo (karar S52, S53):** `POST /demo` hesabın seçtiği quiz ya da yarışmadan `games.is_demo` işaretli bir oyun açar; seçilmezse `quizzes.is_demo` işaretli geçici bir hazır quiz (6 soru, TR ve EN, Büyük final açık) kurar. Oyun gerçektir: kurallar, uçlar, yetkiler, kaynağın ayarları ve sızıntı yasağı aynıdır.
  - **İz bırakmaz:** oyun listelerinde, geçmişte, "Devam"da, "son oynanma"da, anasayfada, Yönetim'in canlı oyunlarında ve hesap sayılarında görünmez; yayın korumasını (DEPLOY §11) durdurmaz. Kaynak quiz ya da yarışma değişmez. Demo, aynı kaynağın açık gerçek oyunuyla yan yana durabilir; kaynağın silinmesini engellemez, silinince demo da kapanır.
  - **Silme:** `DELETE /demo` oyunu cevapları ve oturumlarıyla (hazır demoda quiz'i de) siler, bağlı ekranlara `revoked` gider. Hesap başına tek demo vardır, yeniden başlatmak öncekini siler. Silinmeden kalan demo 3 saat sonra süpürülür (10 dakikada bir bakılır).
  - **Gruplar:** quizde sahte gruplar PIN ile girer. Yarışmada bütün gruplar (en çok 40) oyundadır ve belirteçleri demoyu açan yanıtta gelir: kartla girselerdi aynı yarışmanın gerçek oyununa düşebilirlerdi. Gerçek telefonlar PIN, QR ya da grup kartıyla katılabilir; kart önce açık gerçek oyuna, o yoksa demoya götürür.
  - **Keşfet'teki quizle (S61):** kaynak başka hesabın paylaştığı quiz olabilir; kopyalanmaz. Oyun demoyu açan hesaba aittir (`demo_owner_id`), quiz sahibi onu görmez. Quiz sonradan gizlenirse açık demo sürer, silinirse kapanır.

- **Keşfet (Faz 5.6; `docs/EXPLORE.md`):** `public` quiz, sahibinin geçerli `share` yetkisi varsa öbür hesaplara salt okunur görünür; kural tek bir repository süzgecidir. Paylaşım alanları kopyalanmaz, yedeğe girmez ve `updated_at`'i ilerletmez. Yan tablolar: `quiz_copies` (kim kopyaladı; eklenme sayısının kaynağı) ve `quiz_reports` (bildirimler); ikisi de quizle birlikte silinir.

İndeksler: (`updated_at DESC`).

**`Game`** (bir oynatma):

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `quiz_id` | UUID | NULL; FK → `quizzes.id` ON DELETE CASCADE; hızlı oyunun kaynağı |
| `competition_id` | UUID | NULL; FK → `competitions.id` ON DELETE CASCADE; yarışma oyununun kaynağı (§3.3a) |
| `join_mode` | VARCHAR(8) | NOT NULL; CHECK ∈ (`open`,`teams`); kaynaktan belirlenir (quiz → `open`, yarışma → `teams`), sonra değişmez |
| `status` | VARCHAR(12) | NOT NULL DEFAULT `open`; CHECK ∈ (`open`,`finished`) |
| `pin` | CHAR(6) | NULL; yalnızca `join_mode = open` ve `status = open` iken dolu; 6 rakam (§9.4) |
| `join_closed` | BOOLEAN | NOT NULL DEFAULT false; açık girişte host yeni grup katılımını kapattı (§3.6) |
| `title` | LocalizedText | NOT NULL; açılıştaki quiz başlığının kopyası |
| `content_locales`, `default_locale` | | açılıştaki quiz değerlerinin kopyası; oyun boyunca değişmez |
| `answer_mode` | VARCHAR(8) | NOT NULL; açılıştaki quiz değeri (oyun içinde etap/soru düzeyi bunu ezer, §4.6) |
| `players_enabled` | BOOLEAN | NOT NULL; açılıştaki quiz değeri (her oturum bunu kopyalar) |
| `options_with_timer` | BOOLEAN | NOT NULL DEFAULT false; açılıştaki quiz/yarışma değeri (her oturum bunu kopyalar) |
| `grand_final` | BOOLEAN | NOT NULL DEFAULT false; açılıştaki quiz/yarışma değeri. Bütün etaplar için tektir, oturuma kopyalanmaz; host `set_grand_final` ile değiştirir. Özellikten önce açılmış oyunlarda false'tur, eskisi gibi biterler |
| `theme_id` | UUID | NULL; FK → `themes.id` ON DELETE SET NULL; açılıştaki quiz temasının kimliği (tema kaydının kendisi kopyalanmaz; temada yapılan değişiklik açık oyuna yansır, §3.4) |
| `max_teams` | SMALLINT | NOT NULL DEFAULT 100; 2–100; açılışta hesabın `teams_per_game` değerinden yazılır, sonra değişmez; demoda 100 (§3.2c) |
| `demo_owner_id` | UUID | NULL; FK → `users.id`; yalnız başka hesabın quizinden açılan demoda dolu. Oyunun sahibi önce bu alandan, boşsa kaynaktan okunur (S61) |
| `started_at` | TIMESTAMPTZ | NOT NULL |
| `finished_at` | TIMESTAMPTZ | NULL |
| `created_at`, `updated_at` | | |

- CHECK: `quiz_id` ve `competition_id`'den tam olarak biri dolu; `quiz_id` doluysa `join_mode = 'open'`, `competition_id` doluysa `join_mode = 'teams'`.
- Kısmi benzersiz indeksler: UNIQUE(`quiz_id`) WHERE `status = 'open'` ve UNIQUE(`competition_id`) WHERE `status = 'open'` — kaynak başına aynı anda en fazla bir açık oyun (karar S35; ikincisi 409 `game_open` + gövdede `game_id`). UNIQUE(`pin`) WHERE `status = 'open'` — PIN açık oyunlar arasında benzersizdir; oyun bitince `pin` NULL yapılır ve PIN yeniden kullanılabilir.
- CHECK: `join_mode = 'open'` ise `status = 'open'` iken `pin IS NOT NULL`; `join_mode = 'teams'` ise `pin IS NULL`.
- **Açılış tek transaction'dır** ve kaynak satırları `FOR NO KEY UPDATE` ile kilitler (içerik düzenlemeleriyle serileşir, kopya tutarlıdır). Hızlı oyun (`POST /quizzes/:id/games`, §8.3): quiz kilitlenir; tek `GameStage` (başlık quiz başlığı, tüm sorular). Yarışma oyunu (`POST /competitions/:id/games`, §8.3a): yarışma, ardından etap quiz'leri ve varsa eşitlik quiz'i (tekrarsız) artan kimlik sırasıyla kilitlenir; eşitlik quiz'inin soruları havuza kopyalanır (§3.8); `Game`'in başlık, dil, cevap modu, oyuncu girişi ve tema değerleri yarışmadan gelir; her `CompetitionStage` için bir `GameStage` (§3.5); seçilen yarışma grupları `GameTeam` olarak kopyalanır ve ilk etabın `StageTeam`'ine eklenir (§3.6, §3.7). Her iki yolda sorular, şıklar ve slaytlar `GameQuestion`/`GameOption`/`GameSlide` olarak kopyalanır (§3.8, §3.9); ilk etabın oturumu `lobby` durumunda açılır (§4.3 `create_session` yan etkileriyle); isteği yapan cihaz için bir host oturumu üretilir (§3.15).
- **Durumlar:** `open` → `finished`: son etap `finalize` edilince sistem yapar ya da admin `POST /games/:id/finish` ile (açık oturum varsa 409 `session_open`; gövdede `{"abort_session": true}` verilirse oturum da kapanır: açılmış soru varsa sonuçlar saklanır, yoksa sonuçsuz kapanır; stüdyodaki "Bitir"), ya da host `POST /host/game/finish` ile (§4.3 `finish_game`), ya da 12 saat işlem görmeyince sistem (§4.10). `finished` son durumdur; bitmiş oyun yeniden açılmaz (aynı quiz'den yeni oyun açılır). Tablo dışındaki her geçiş 409 `invalid_status`.
- Oyun açıkken quiz silinemez (409 `game_open`). Bitmiş oyun `DELETE /games/:id` (`{"confirm": "DELETE"}`) ile silinebilir; açık oyunun açık oturumu varsa 409 `session_open`, yoksa açık oyun da silinebilir.
- **Prova (karar S24):** ayrı bir prova modu, kopyalama ya da sıfırlama yoktur. Prova normal bir oyundur; işi bitince silinir ya da geçmişte kalır. Puan log'unun değişmezliği bu yolla korunur.

İndeksler: (`quiz_id`, `started_at DESC`), (`competition_id`, `started_at DESC`).

### 3.3a `Competition` ve `CompetitionStage` (yarışma)

Yarışma, hazır grupları ve sıralı etapları tutan içeriktir (karar ve gerekçe: COMPETITIONS.md). Quiz gibi durumu yoktur, her zaman düzenlenir; her "Oyna" yeni bir `Game` açar.

**`Competition`:** `id`, `owner_id` (FK users, RESTRICT), `title` LocalizedText NOT NULL, `description` LocalizedText NULL, `content_locales`, `default_locale`, `answer_mode`, `players_enabled`, `options_with_timer`, `grand_final`, `theme_id` (FK SET NULL), `cover_asset_id` (FK RESTRICT, tür `image`) — kuralları quiz'deki eşleriyle aynıdır. `tiebreak_quiz_id` UUID NULL (FK quizzes RESTRICT; aynı hesabın quiz'i; eşitlik soruları, TIEBREAK.md). İndeks: (`owner_id`, `updated_at DESC`, `id`).

**`CompetitionStage`:** `id`, `competition_id` (FK CASCADE), `position` (UNIQUE ile `competition_id`), `quiz_id` (FK RESTRICT; aynı hesabın quiz'i), `title` LocalizedText NULL (yoksa quiz başlığı), `question_count` NULL ya da ≥ 1, `advance_count`, `carry_points`, `answer_mode`, `scoring_rule` (kuralları §3.5).

- **Soru dağıtımı (Y3):** sorular quiz başına bir imleçle, etap sırasıyla alınır: `question_count` verilmişse o quiz'in sıradaki N sorusu, verilmemişse kalanların tamamı. Aynı quiz ardışık etaplara bölünebilir; dilimsiz olarak ikinci kez kullanılırsa o etap boş kalır.
- **Tema ve dil (Y4, Y6):** oyunun teması ve dilleri yarışmadandır; etap quiz'lerinin teması yok sayılır. Etap quiz'inde eksik olan yarışma dili, kopyalama sırasında quiz'in `default_locale` metniyle doldurulur (açılışı engellemez; hazırlıkta `missing_translation` uyarısı).
- **Oynanabilirlik** (`GET /competitions/:id/readiness`): en az 1 etap (`no_stages`), her etapta ≥ 1 soru (`stage_empty`), en az 2 hazır grup (`not_enough_teams`), etap quiz'lerinde `default_locale` dolu (`missing_default_text`). Sağlanmazsa 422 `competition_not_ready`.
- Silme: `{confirm_title}`; açık oyunu varsa 409 `game_open`. Yarışmanın geçmiş oyunları da silinir.

### 3.4 `Theme` ve `ThemeAsset`

`Theme` quiz'lerden bağımsız, yeniden kullanılabilir bir kayıttır. Stüdyodaki **tema galerisi** (DESIGN.md §4.1) hazır şablonları istemcide tanımlar; bir şablon seçilince yeni bir `Theme` kaydı olarak kopyalanır (sunucuda ayrı şablon tablosu yoktur; ortak sistem temaları salt okunurdur, S42).

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `name` | VARCHAR(80) | NOT NULL, UNIQUE (yönetici arayüzündeki ad; çok dilli değildir) |
| `colors` | JSONB | NOT NULL; şekil aşağıda |
| `font_family` | VARCHAR(40) | NOT NULL DEFAULT `system`; yerleşik yazı tipi anahtarlarından biri (DESIGN.md listesi) ya da `custom` |
| `style` | VARCHAR(16) | NOT NULL DEFAULT `stamp`; CHECK ∈ (`stamp`, `cyberpunk`, `arcade`, `studio`, `chalk`, `space`, `minimal`). Renkten bağımsız görünüm katmanı; anlamı DESIGN §4.1'de |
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
- Bir tema açık bir oyunda kullanılıyorsa da değiştirilebilir (canlıda logo düzeltmek gerçek ihtiyaçtır); commit sonrası `theme_id`'si ya da bir sorusunun ya da slaydının `theme_id`'si bu tema olan her açık oyuna `changed` olayı gider (display/play/host durum yanıtını yeniden çeker). Quiz'in `theme_id`'sinin değişmesi açık oyunu etkilemez (oyun açılıştaki `theme_id`'yi taşır, §3.3). **Silme (karar, 2026-12-01):** temayı en az bir quiz (ya da onun bir sorusu ya da slaydı), yarışma ya da açık oyun kullanıyorsa 409 `theme_in_use` + `usage_count`; önce quiz'lerden ayrılır (`theme_id: null`), sonra silinir. Bitmiş oyunların `theme_id`'si FK `ON DELETE SET NULL` ile temizlenir (geçmiş oyun yerleşik temayla görüntülenir).
- **Güçlü stil kuralı (karar, 2026-12-22):** `style` `stamp` dışındaysa hesabın temasında yalnız `name`, `logo` ve `background_image` serbesttir. `colors`, `font_family` ve `sound_*` o stilin sistem temasından (`owner_id IS NULL`, aynı `style`) kopyalanır: gönderilmezse kendiliğinden dolar, aynı değer kabul edilir, farklı değer ya da `font_*` varlığı 400 `theme_locked`. `style` hiçbir temada sonradan değişmez (farklı değer 400 `theme_locked`). Stilin sistem teması kurulu değilse 400 `theme_style_invalid` (`seed sound-packs` açar). Kuraldan önce farklı görünümle kaydedilmiş tema olduğu gibi çalışır, ilk düzenlemede sistem temasının görünümüne döner.
- **Doğrulama sırası:** gövde biçimi (`validation_failed`: eksik/bilinmeyen anahtar, hex biçimi, ad 1–80 rune ve kontrol karakteri yok, bilinmeyen `font_family`/varlık `kind`, olmayan medya) → kontrast (`theme_contrast_too_low`) → medya türü (`asset_kind_mismatch`) → ad çakışması (`theme_name_taken`). `font_family` boşsa `system`. `style` boşsa `stamp`; listede yoksa 400 `theme_style_invalid` (gövde biçiminden sonra, kontrasttan önce); `theme_locked` hemen onun ardından denetlenir. `font_regular`, `font_family = custom` değilken de tutulabilir (yalnız kullanılmaz); `custom` iken `font_regular` kümesinden çıkarılamaz. Ad, kırpılmış haliyle büyük/küçük harf duyarlı benzersizdir.
- **Kontrast `details` (400 `theme_contrast_too_low`):** gövdede `"details": [{"rule": "S1"|"S2"|"S3", "pair": ["<ön plan anahtarı>", "<arka plan anahtarı>"], "ratio": 4.47, "min": 4.5}]`; yalnızca başarısız çiftler listelenir, `ratio` iki ondalığa **aşağı** yuvarlanır (eşiği olduğundan fazla göstermez). Sunucu yalnızca üç zorunlu eşiği (S1–S3) uygular; DESIGN §4.3'teki K1–K12 stüdyo önerileridir, sunucuda denetlenmez (accent/background ≥ 3 gibi).

### 3.5 `GameStage` (etap)

Etaplar oyuna aittir. Hızlı oyunun (açık giriş) tek etabı vardır; çok etaplı eleme yalnız yarışma oyunundadır (karar S32). `GameStage` satırları açılışta `CompetitionStage` satırlarından kopyalanır (§3.3a).

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `game_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `position` | SMALLINT | NOT NULL; UNIQUE(`game_id`, `position`) |
| `title` | LocalizedText | NOT NULL |
| `answer_mode` | VARCHAR(8) | NULL (oyundan miras); CHECK ∈ (`players`,`host`,`both`) |
| `scoring_rule` | VARCHAR(40) | NOT NULL DEFAULT `fixed`; kayıtlı kural kimliği (§6.1); bilinmeyen değer 400 |
| `advance_count` | SMALLINT | NULL ya da ≥ 1. NULL: bu etaptan ilerleme yok (son etap). |
| `carry_points` | BOOLEAN | NOT NULL DEFAULT false; true ise ilerleyen grupların bu etaptaki toplamı sonraki etaba başlangıç puanı olarak geçer (§6.5) |
| `status` | VARCHAR(12) | NOT NULL DEFAULT `pending`; CHECK ∈ (`pending`,`live`,`completed`) |
| `completed_at` | TIMESTAMPTZ | NULL |
| `created_at`, `updated_at` | | |

- **Etap planı** yarışmada saklanır (`CompetitionStage`, §3.3a; `PUT /competitions/:id/stages`, karar S38). En fazla 10 etap (400 `stage_limit`). Oyun açılışında istek gövdesinde etap planı yoktur.
- İlerleme kuralı kaynak etapta tanımlıdır: "bu etaptan ilk `advance_count` grup bir sonraki (`position + 1`) etaba geçer". Son etapta `advance_count` NULL olmalıdır; değilse 400 `advance_without_next_stage`. `advance_count` ilk etabın grup sayısına eşit ya da büyükse herkes geçer (hata değil).
- `carry_points` yalnızca `advance_count` doluysa anlamlıdır; değilse kayıtta false'a çekilir.
- Etap planı oyun açıldıktan sonra o oyunda değiştirilemez; yarışmadaki plan değişikliği yalnız sonraki oyunu etkiler.

### 3.6 `CompetitionTeam` ve `GameTeam` (grup)

**`CompetitionTeam`** (tablo `competition_teams`; eski adı `QuizTeam`) — hazır grup tanımı (içerik). Basılı grup kartı yarışmaya aittir ve yarışmanın her oyununda yeniden kullanılır.

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `competition_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `position` | SMALLINT | NOT NULL; UNIQUE(`competition_id`, `position`); stüdyo listesi ve kart sırası |
| `name` | LocalizedText | NOT NULL |
| `color` | VARCHAR(24) | NOT NULL; CHECK ∈ (`team-1` … `team-20`): DESIGN.md §3.1.4 grup paletinin token anahtarı. Serbest hex kabul edilmez (renk körlüğü ve kontrast paletle garanti edilir). |
| `shape` | VARCHAR(16) | NOT NULL; CHECK ∈ (`circle`,`square`,`triangle`,`diamond`,`plus`,`star`,`triangle_down`,`cross`,`pentagon`,`half_disc`): DESIGN.md §3.1.4'teki 10 temel şekil, aynı sırayla |
| `fill` | VARCHAR(8) | NOT NULL DEFAULT `solid`; CHECK ∈ (`solid`,`ring`). 10 şekil × 2 dolgu = 20 kimlik |
| `logo_asset_id` | UUID | NULL; FK → `media_assets.id` ON DELETE RESTRICT; tür `image` |
| `join_code` | CHAR(8) | NOT NULL; UNIQUE (tüm sistemde); §9.4 |
| `join_code_rotated_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| `created_at`, `updated_at` | | |

- Stüdyo yeni gruba sıradaki boş kimliği önerir (kimlik i, 0 tabanlı: `c = i mod 20`, `color = team-(c+1)`; şekil+dolgu sırası `k = (c + ⌊i/20⌋) mod 20`, `shape` = CHECK listesinde `k mod 10` sıradaki şekil, `fill = k < 10 ? solid : ring`; ilk 20 grup hem renk hem şekil+dolgu bakımından ayrıdır, sonraki her 20'lik turda şekil renge göre bir adım kayar; 400 kimliğin hepsi tekrarsız gezilir); admin değiştirebilir. Yarışma başına en fazla 40 grup (409 `team_limit`). Renk ya da şekil tek başına tekrar edebilir; yarışma içinde aynı (`color`, `shape`, `fill`) üçlüsü iki kez bulunamaz (409 `team_identity_taken`). Ayırt edici numaradır (DESIGN §3.1.4); denetim yarışma satırı `FOR NO KEY UPDATE` ile kilitliyken yapılır.
- `join_code` admin arayüzünde düz metin olarak görünür ve yazdırılır (bu yüzden özetlenmez; gerekçe §9.4). Kod, yarışmanın açık oyunundaki bu gruba (`GameTeam.competition_team_id`) girişi sağlar; açık oyun yoksa giriş 409 `no_open_game`.
- Silme ve düzenleme serbesttir (oyunlar kendi kopyasını taşır). Kod döndürülünce (`rotate-code`) bu gruptan kopyalanmış, açık oyundaki `GameTeam`'in tüm cihazları iptal edilir.

**`GameTeam`** — bir oyundaki grup.

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `game_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `competition_team_id` | UUID | NULL; FK → `competition_teams.id` ON DELETE SET NULL; hazır modda kaynağı (giriş kodu bu bağla çözülür); açık girişte NULL |
| `name` | LocalizedText | NOT NULL; hazır modda kaynağın kopyası; açık girişte oyuncunun yazdığı ad yalnız `default_locale` anahtarıyla |
| `name_key` | VARCHAR(24) | NULL; yalnız açık girişte dolu: adın karşılaştırma anahtarı (NFC, kırpılmış, iç boşluklar teke indirilmiş, Türkçe kurallı küçük harf) |
| `color`, `shape`, `fill` | | `CompetitionTeam` ile aynı kurallar; hazır modda kopya, açık girişte sıradaki boş kimlik otomatik atanır |
| `logo_asset_id` | UUID | NULL; FK → `media_assets.id` ON DELETE RESTRICT; hazır modda kopya, açık girişte NULL |
| `created_at`, `updated_at` | | |

- Oyun başına en fazla 40 grup (hazır mod), açık girişte 100 (101. katılım 409 `game_full`; çekilmiş gruplar sayılmaz, onlarla birlikte etapta en çok 500 satır). Hazır gruplu bir etapta ≤ 40 (`StageTeam`). `games.max_teams` daha küçükse o geçerlidir (§3.2c): hazır gruplu açılışta 409 `plan_team_limit`, açık girişte `game_full`.
- Açık girişte UNIQUE(`game_id`, `name_key`) WHERE `name_key IS NOT NULL` — grup adı oyun içinde benzersizdir (karar S29; çakışma 409 `team_name_taken`). Ad 1–24 rune; satır sonu, kontrol ve biçim karakteri içeremez (400 `validation_failed`). Küfür filtresi yoktur; host grubu çıkarabilir (karar S28).
- Grup kimliği üç ipucudur (DESIGN.md §3.1.4): **numara** = etaptaki `StageTeam.position + 1` (saklanmaz), **şekil** = `shape` + `fill`, **renk** = `color`. Aynı etabın `StageTeam` satırlarında aynı `color` ve aynı (`shape`, `fill`) iki kez bulunamaz; denetim etap satırı `FOR NO KEY UPDATE` ile kilitliyken yapılır (§3.7). Açık girişte kimlik bu kurala göre seçildiği için çakışma oluşmaz.
- **Grup çıkarma (host, `DELETE /host/game/teams/:teamId`):** grubun hiç `Answer` ya da `ScoreEvent` kaydı yoksa (tipik olarak lobide) `GameTeam` silinir, cihazlarına `revoked` gider ve açık girişte ad yeniden kullanılabilir. Geçmişi varsa satır silinmez; güncel etapta `withdrawn` yapılır (§3.7) ve cihazları iptal edilir. Açık girişte `POST /host/game/teams/remove` seçilen grupları aynı kuralla tek işlemde çıkarır.
- **Katılımı kapatma (açık giriş, `PUT /host/game/join`):** host lobide ya da oyun sürerken yeni grup katılımını kapatır ve açar. Kapalıyken `/play/pin` ve `/play/join` 409 `join_closed` döner, display PIN ve QR adresini almaz. Katılmış gruplar ve cihazları etkilenmez; PIN değişmez.

### 3.7 `StageTeam`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `stage_id` | UUID | NOT NULL; FK → `game_stages.id` ON DELETE CASCADE |
| `team_id` | UUID | NOT NULL; FK → `game_teams.id` ON DELETE CASCADE |
| `position` | SMALLINT | NOT NULL; display'deki sıra; ekranlardaki grup numarası `position + 1`'dir (§3.6) |
| `status` | VARCHAR(12) | NOT NULL DEFAULT `active`; CHECK ∈ (`active`,`withdrawn`,`advanced`,`eliminated`) |
| `entry` | VARCHAR(12) | NOT NULL DEFAULT `manual`; CHECK ∈ (`manual`,`advanced`) — açılışta/host tarafından mı eklendi, önceki etaptan mı geldi |
| `final_rank` | SMALLINT | NULL; etap kesinleşince yazılır |
| `withdrawn_at` | TIMESTAMPTZ | NULL |
| `withdraw_reason` | VARCHAR(200) | NULL; çekme gerekçesi (kırpılmış, 1–200 karakter); denetim izi |
| `withdrawn_by` | VARCHAR(8) | NULL; CHECK ∈ (`admin`,`host`); çeken rol, NULL = oyuncu kendisi çıktı; denetim izi |
| `created_at`, `updated_at` | | |

- UNIQUE(`stage_id`, `team_id`); UNIQUE(`stage_id`, `position`).
- Withdraw idempotenttir: zaten çekilmiş kayıtta ilk `withdrawn_at`/`withdraw_reason`/`withdrawn_by` korunur. Çekme bir `SessionTransition` yazmaz (host `last_transition` göstergesini etkilemesin); denetim izi bu sütunlardır.
- Hazır gruplu etapta `active` + `advanced` + `eliminated` satır sayısı ≤ 40 (servis katmanında, etap satırı `FOR NO KEY UPDATE` ile kilitli kontrol edilir). Aynı kilit altında §3.6'daki kimlik (renk, şekil, dolgu üçlüsü) benzersizliği de denetlenir; `finalize` ilerleyen grupları sonraki etaba eklerken çakışma çıkarsa ekleme yapılır ve host uyarı gösterir (kimlik çakışması oyunu durdurmaz, numara yine ayırt eder); otomatik yeniden atama yapılmaz.
- Açık girişte katılan her grup tek etabın sonuna `entry = manual` ile eklenir.
- Başlangıç puanı bu tabloda tutulmaz; `carry_in` puan olayıdır (§6.5). Tek gerçek kaynak puan olay log'udur.

### 3.8 `Question` ve `GameQuestion`

**`Question`** (içerik):

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `quiz_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `position` | SMALLINT | NOT NULL; UNIQUE(`quiz_id`, `position`) |
| `type` | VARCHAR(20) | NOT NULL DEFAULT `multiple_choice`; CHECK ∈ (`multiple_choice`, `true_false`, `numeric`, `versus`). `versus` ("O mu bu mu" oylaması): şık ve doğru cevap yok, 2–16 giriş (§3.8b). `true_false`: tam 2 şık (0 Doğru, 1 Yanlış; metinleri sunucu yazar), tam 1 doğru. `numeric` (değer tahmini): şık yok, `correct_value` zorunlu. Yeni tip eklemek: CHECK genişletilir, `services/questiontypes` altına tip doğrulayıcısı eklenir. |
| `correct_value` | DOUBLE PRECISION | NULL; yalnız `numeric`'te dolu ve zorunlu (CHECK `(type = 'numeric') = (correct_value IS NOT NULL)`); ondalık olabilir, birim yok, \|değer\| ≤ 1e15. Sızıntı kapsamında (§5). |
| `text` | LocalizedText | NOT NULL; soru cümlesi, 1–500 rune |
| `text_size` | VARCHAR(8) | NOT NULL DEFAULT `normal`; CHECK ∈ (`normal`, `large`, `huge`); display'de soru cümlesinin başlangıç boyutu (uzun metinde yine kademeli küçülür, DESIGN §8.6) |
| `font` | VARCHAR(16) | NOT NULL DEFAULT `theme`; CHECK ∈ (`theme`, `system`, `nunito`, `lexend`, `lora`, `fredoka`); display'de sorunun yazı tipi, `theme` temanınki (DESIGN §3.2) |
| `passage` | LocalizedText | NULL; isteğe bağlı metin/pasaj (şiir, paragraf, alıntı), 1–600 rune. Satır sonları korunur (düz metin; HTML/markdown yorumlanmaz). `text` ile aynı anda, `question_shown`'dan itibaren display'de görünür (§5). |
| `explanation` | LocalizedText | NULL; cevap açıldıktan sonra display'de gösterilir (sızıntı kapsamında, §5) |
| `time_limit_sec` | SMALLINT | NOT NULL DEFAULT 20; CHECK 5–3600 (1 saat). `versus`'ta eşleşme başına oy süresi: 5–60, varsayılan 10 |
| `points` | INTEGER | NOT NULL DEFAULT 10; CHECK 1–10000. `versus` puansızdır: gönderilen değer yok sayılır, 10 saklanır ve hiçbir yerde kullanılmaz |
| `shuffle_entries` | BOOLEAN | NOT NULL DEFAULT false; yalnız `versus`: girişler oyun açılışında karıştırılır |
| `live_tally` | BOOLEAN | NOT NULL DEFAULT false; yalnız `versus`: taraf başına oy sayısı oylama sürerken display'de görünür (§5.1) |
| `answer_mode` | VARCHAR(8) | NULL (etap/oyundan miras) |
| `audio_asset_id` | UUID | NULL; FK → `media_assets` ON DELETE RESTRICT; tür `audio` |
| `image_asset_id` | UUID | NULL; FK → `media_assets` ON DELETE RESTRICT; tür `image` |
| `image_layout` | VARCHAR(8) | NOT NULL DEFAULT `side`; CHECK ∈ (`side`, `below`, `media`); display'de görselin ya da videonun yeri. `media` (medya önde): medya büyük, soru cümlesi bir kademe küçük, şıklar medyanın yanında sütun |
| `video_id` | VARCHAR(11) | NULL; YouTube video kimliği (CHECK `^[A-Za-z0-9_-]{11}$`). Stüdyo adresi (`video_url`: watch, youtu.be, shorts, embed, live ya da çıplak kimlik; yalnız YouTube alan adları) sunucuda kimliğe çevrilir. CHECK: `video_id` ile `image_asset_id` birlikte dolu olamaz |
| `video_start_sec`, `video_end_sec` | INTEGER | NULL; isteğe bağlı oynatma aralığı (0–86400; bitiş 1–86400 ve başlangıçtan büyük) |
| `video_autoplay` | BOOLEAN | NOT NULL DEFAULT false; true: soru gösterilince video kendiliğinden oynar; false: host başlatır |
| `audio_start_sec`, `audio_end_sec` | INTEGER | NULL; soru sesinin isteğe bağlı aralığı (video aralığıyla aynı CHECK); soru sesi yoksa NULL yazılır. Şık sesinin aralığı şıktadır (§3.9) |
| `audio_manual` | BOOLEAN | NOT NULL DEFAULT false; false: soru gösterilince ses (soru, sonra şıklar) kendiliğinden çalar; true: host başlatır |
| `theme_id` | UUID | NULL; FK → `themes.id` ON DELETE SET NULL; sorunun kendi teması, NULL ise quiz'in teması (aşağıda "Soru teması") |
| `created_at`, `updated_at` | | |

- **Soru teması:** `question_shown`'dan başlayarak cevap ve puan tablosunda sorunun teması; ara slaytta slaydın kendi teması, yoksa oyunun teması (§3.8a; önceki sorununki taşınmaz); lobi, etap sonucu, bitiş ve iptalde oyunun teması geçerlidir. Sunucu seçer; display ve play aynı `theme` alanını alır, host oyunun temasını almaya devam eder. Hızlı oyunda açılışta kopyalanır; **yarışmada yok sayılır** (kopya NULL). Soruyla birlikte taşınır ve çoğaltılır. Yalnız kendi ucuyla yazılır (§8.5): soru gövdesinde yoktur, otomatik kayıt toplu seçimi ezemez.
- **Vurgu:** `text`, `passage`, `explanation` ve şık metninde `**kalın**`, `*italik*`, `***ikisi***` (satır içi, iç içe değil). İşaretler metnin parçasıdır ve uzunluk sınırına sayılır; harf/rakama bitişik ya da kapanmamış yıldız düz metindir. Sunucu yorumlamaz; display, host ve stüdyo çizer (HTML yok), sonuç dosyasında silinir.
- Soru tek istekte şıklarıyla birlikte oluşturulur/güncellenir (§8.5); şıklar "tam liste yerine koyma" ile yazılır. Soru her zaman düzenlenebilir ve silinebilir (oyunlar kopyasını oynatır).

**`GameQuestion`** (oyundaki anlık kopya; açılıştan sonra içeriği değişmez, yalnız `rekey` doğru şıkkı değiştirir):

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `game_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `stage_id` | UUID | NULL; FK → `game_stages.id` ON DELETE CASCADE. **NULL ⇔ eşitlik havuzu sorusu** (§6.6) |
| `position` | SMALLINT | NOT NULL; etap içi sıra; UNIQUE(`stage_id`, `position`). Havuzda havuz içi sıra; kısmi UNIQUE(`game_id`, `position`) WHERE `stage_id IS NULL` |
| `source_question_id` | UUID | NULL; FK → `questions.id` ON DELETE SET NULL; yalnızca bilgi (hangi sorudan kopyalandı) |
| `type`, `correct_value`, `text`, `passage`, `explanation`, `time_limit_sec`, `points`, `shuffle_entries`, `live_tally`, `answer_mode`, `audio_asset_id`, `image_asset_id`, `image_layout`, `text_size`, `font`, `video_id`, `video_start_sec`, `video_end_sec`, `video_autoplay`, `audio_start_sec`, `audio_end_sec`, `audio_manual`, `theme_id` | | `Question` ile aynı tip ve kurallar; açılıştaki değerin kopyası. Medya kayıtları kopyalanmaz, aynı `MediaAsset`'e referans verilir (FK ON DELETE RESTRICT). |
| `created_at` | | |

- Kopya, `Question.position` sırasıyla etap planının dilimlerine dağıtılır (§3.5).
- **Eşitlik havuzu:** yarışmanın `tiebreak_quiz_id`'si doluysa yarışma oyunu açılışında o quiz'in soruları (slaytları değil) `stage_id = NULL` ile, `Question.position` sırasıyla havuza kopyalanır; eksik dil etap quiz'lerindeki gibi doldurulur. Havuz oyun başınadır, etaplar paylaşır; bir havuz sorusu oyunun herhangi bir oturumunda (`aborted` dahil) `SessionQuestion`'ı varsa kullanılmış sayılır ve yeniden çekilmez. `versus` soruları havuza alınmaz (puansızdır, eşitlik çözemez). Etap uçları (`total`, `question_count`, `ListGameQuestions(stage)`) havuzu saymaz. Hızlı oyunda havuz yoktur.

#### 3.8a `QuizSlide`, `GameSlide`, `SessionSlide` (ara slayt)

Sorular arasında display'de gösterilen, cevap ve puan içermeyen içerik. Soru numarasını ve "Soru N / M" sayacını etkilemez.

| Alan | Tip | Kısıt / not |
|---|---|---|
| `quiz_id` / (`game_id`, `stage_id`) | UUID | quiz silinince CASCADE; oyun kopyası etabına bağlıdır |
| `after_question_id` / `after_game_question_id` | UUID | NULL: ilk sorudan (etabın başından) önce. Quiz'de soru silinirse slaytlar servis tarafından önceki sorunun (yoksa başın) grubunun sonuna taşınır; FK `SET NULL` yalnız güvenlik ağıdır |
| `position` | SMALLINT | aynı sorunun arkasındaki slaytların sırası (0'dan) |
| `title` | JSONB `LocalizedText` | isteğe bağlı, dil başına en çok 120 karakter |
| `image_asset_id` | UUID | NULL; FK → `media_assets` RESTRICT, tür `image` |
| `video_id`, `video_start_sec`, `video_end_sec`, `video_autoplay` | | soru videosuyla aynı kurallar (§3.8); görselle birlikte olamaz (CHECK) |
| `theme_id` | UUID | NULL; FK → `themes.id` ON DELETE SET NULL; NULL ise quiz'in teması. Slayt gövdesinde yazılır; hızlı oyuna kopyalanır, yarışmada yok sayılır |

Başlık, görsel ya da videodan en az biri gerekir (400 `slide_empty`); quiz başına en çok 100 slayt (409 `slide_limit`). Oyun açılışında slaytlar bağlı oldukları sorunun kopyasının etabına dondurulur; baştaki slaytlar ilk etabın başına gider. `session_slides (session_id, game_slide_id, shown_at)` oturumda gösterilen slaytları tutar.

#### 3.8b `QuestionEntry`, `GameEntry`, `VersusMatch`, `VersusVote` ("O mu bu mu")

`versus` tipinde girişler ikili eşleşmelerde oylanır, çok oy alan sonraki tura geçer, son eşleşmenin kazananı şampiyondur. Puansız mola turudur: `ScoreEvent` yazılmaz, sıralama ve özet istatistikleri değişmez. Oyu gruplar verir (S22 değişmez).

| Tablo | Alanlar |
|---|---|
| `question_entries` | `id`; `question_id` FK CASCADE; `position` 0–15, UNIQUE(`question_id`, `position`); `text` LocalizedText 1–80 rune, zorunlu; `image_asset_id` NULL, FK RESTRICT, tür `image` |
| `game_entries` | Aynı alanlar, `game_question_id` FK CASCADE. Oyun açılışındaki kopya: yeni rastgele kimlikler; `shuffle_entries` açıksa sıra burada bir kez karıştırılır ve dondurulur |
| `versus_matches` | `id`; `sq_id` FK CASCADE; `round` 1–4; `slot` 0–7, UNIQUE(`sq_id`, `round`, `slot`); `entry_a_id`, `entry_b_id`, `winner_entry_id` FK → `game_entries` RESTRICT, NULL; `decided_by` ∈ (`votes`, `coin`, `host`, `bye`) ya da NULL; `status` ∈ (`pending`, `open`, `closed`, `decided`); `opened_at`, `closed_at`; `revote_used`. CHECK: `status = 'decided'` ⇔ kazanan ve `decided_by` dolu |
| `versus_votes` | `id`; `match_id` FK CASCADE; `team_id` FK RESTRICT; `entry_id` FK RESTRICT; `source` ∈ (`player`, `host`); `request_id`; `accepted_at`; `voided_at`. Kısmi UNIQUE(`match_id`, `team_id`) WHERE `voided_at IS NULL`; UNIQUE(`match_id`, `request_id`) |

- **İçerik:** soruda yalnız `text`, süre, cevap modu, yazı ayarları ve girişler vardır. Şık, doğru değer, pasaj, açıklama, görsel, ses ya da video gönderilirse 400 `validation_failed`; giriş sayısı 2–16 dışındaysa 400 `invalid_entry_count`. Girişler "tam liste yerine koyma" ile yazılır.
- **Tablo:** tek eleme, N girişte N−1 oylanan eşleşme. Tur sayısı N'yi kapsayan en küçük 2'nin kuvvetinin üssüdür. Eksik yerler tur atlamadır (bay) ve sıradaki **ilk** girişlere verilir. Kalanlar sırayla eşleşir. Bay satırı `entry_b_id = NULL`, `decided_by = bye`, `status = decided` olarak açılır. Bütün satırlar `show_question` anında yazılır; sonraki turların girişleri önceki eşleşme sonuçlandıkça dolar ((`round`, `slot`) kazananı (`round`+1, `slot`/2)'ye; çift `slot` A, tek `slot` B tarafına).
- **Sıra:** tur, sonra `slot`; baylar atlanır.
- **Beraberlik:** en yüksek oy eşitse ya da hiç oy yoksa `reveal` kazanan yazmaz: eşleşme `closed`, oturum `revealed` kalır. Bu ikisinin birlikte olması "beraberlik" demektir, ayrı bayrak tutulmaz. Host `resolve_tie` ile karar verir (§4.3). Oy vermeyen grup çekimserdir.
- Oylar silinmez: yeniden oylama ve `skip` geçerli oylara `voided_at` yazar.

### 3.9 `Option` ve `GameOption` (şık)

**`Option`** (içerik):

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK (v4 rastgele; sıra ya da doğruluk bilgisi taşımaz) |
| `question_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `position` | SMALLINT | NOT NULL; 0–5; UNIQUE(`question_id`, `position`). Etiket (A–F) konumdan türetilir, saklanmaz. |
| `text` | LocalizedText | NOT NULL |
| `is_correct` | BOOLEAN | NOT NULL DEFAULT false |
| `audio_asset_id` | UUID | NULL; FK → `media_assets` ON DELETE RESTRICT; tür `audio` |
| `audio_start_sec`, `audio_end_sec` | INTEGER | NULL; şık sesinin isteğe bağlı aralığı (soru sesiyle aynı CHECK); ses yoksa NULL yazılır |
| `created_at`, `updated_at` | | |

**`GameOption`** (oyundaki kopya): `id` (UUID v4, **yeni** rastgele kimlik; içerik şıkkının kimliği oyuna taşınmaz), `game_question_id` (NOT NULL; FK → `game_questions.id` ON DELETE CASCADE), `position`, `text`, `is_correct`, `audio_asset_id`, `audio_start_sec`, `audio_end_sec` — kurallar `Option` ile aynı; `created_at`, `updated_at` (`rekey` `is_correct`'i değiştirir).

- Çoktan seçmelide soru başına 2–6 şık ve **en az 1** `is_correct = true` (birden çok doğru olabilir, S03; grup yine tek şık seçer, doğrulardan herhangi biri tam puan). Doğru/yanlışta 2 şık, tam 1 doğru; değer tahmininde şık yoktur. Servis doğrular (400 `correct_option_required`, 400 `option_count`). Tek doğru indeksi migration 0006 ile kaldırıldı.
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

- Medya quiz'lerden bağımsız, ortak kütüphanedir. Stüdyonun soru editörü görsel/sesi sürükle-bırak ile anında `POST /media`'ya yükler ve dönen kimliği soruya bağlar (ayrı medya sayfasına gitmek gerekmez; DESIGN.md §5.4).
- Silme: herhangi bir FK (quiz kapağı, soru, şık, hazır grup logosu, tema varlığı ya da oyun kopyalarındaki soru/şık/grup referansları) bağlıysa 409 `media_in_use` + kullanım sayısı. Quiz'den kaldırılan ama geçmiş bir oyunun kopyasında kullanılan medya, o oyun silinene dek silinemez. Silinince dosya diskten de silinir (transaction commit'inden sonra; dosya silme hatası loglanır, kayıt silinmiş kalır, haftalık değil başlangıçta çalışan yetim dosya temizliği diskte kaydı olmayan dosyaları siler). Yetim temizliği yalnızca `<2 hex>/<storage_key>` biçimindeki ve **1 saatten eski** dosyaları ile 1 saatten eski `.tmp-*` yarım yazımları siler (süren bir yüklemenin dosyası, kaydı commit edilmeden silinmesin); tanınmayan dosyalara ve sembolik bağlara dokunmaz. Kaydı olup dosyası diskte olmayanlar yalnızca loglanır (E23).
- Kırpma ve şekil (S41): stüdyo seçili görseli istemcide canvas ile kırpar (oran 1:1/4:3/16:9, yakınlaştırma, kaydırma) ve şekli (yuvarlak, yumuşak köşeli, kare) saydam köşelerle görsele işler; sonuç **yeni** bir `MediaAsset` olarak normal `POST /media` yolundan (§9.6 doğrulaması ve yeniden kodlama dahil) yüklenir ve yuvaya bağlanır. Orijinal kütüphanede kalır. Kırpma/şekil bilgisi varlıkta ya da yuvada saklanmaz; gösterim yerleri görseli `object-contain` ile olduğu gibi çizer.
- Medya dosyaları **kimliksiz** sunulur (nginx, `/uploads/…`, `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`). Gizlilik URL'nin tahmin edilemezliğine dayanır; play/display'e bir medya URL'si yalnızca §5'teki tabloya göre o içerik görünür olduğunda verilir.

### 3.11 `GameSession` (oda durumu)

Bir oyun etabının bir canlı oynanışıdır. Oyun durumunun tek kaynağıdır.

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `game_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `stage_id` | UUID | NOT NULL; FK → `game_stages.id` ON DELETE CASCADE |
| `status` | VARCHAR(16) | NOT NULL DEFAULT `lobby`; CHECK ∈ (`lobby`,`question_shown`,`answering`,`paused`,`locked`,`revealed`,`scoreboard`,`stage_results`,`finished`,`aborted`) |
| `version` | BIGINT | NOT NULL DEFAULT 1; **yalnızca host'un iyimser kilidi** için. Durum geçişlerinde (sistem geçişi `system_deadline` dahil), ayar/içerik eylemlerinde (`add_time`, `set_locale`, `set_players_enabled`, `set_options_with_timer`, `set_grand_final`, `set_video_playing`, `set_audio_playing`, `set_zoom`, `void_question`, `rekey`) ve puan olayı yazan her işlemde (reveal puanlaması, `manual`, `reversal`, `carry_in`) +1. **Cevap kabulü ve host cevap girişi/override/silme `version`'ı artırmaz** (aksi halde cevaplar akarken host'un eylemleri sürekli `version_conflict` alırdı). |
| `rev` | BIGINT | NOT NULL DEFAULT 1; SSE olay kimliği ve durum anlık görüntüsünün tazeliği. **Her** başarılı değişiklikte +1 (geçişler `version` ile birlikte `rev`'i de artırır; cevap kabulü yalnızca `rev`'i artırır). Cevap yolunda `FOR SHARE` kilit yükseltmesi (deadlock) yüzünden artış, cevap transaction'ı commit edildikten sonra ayrı ve atomik bir `UPDATE … SET rev = rev + 1` ile yapılır. |
| `current_sq_id` | UUID | NULL; FK → `session_questions.id`; gösterilen/oynanan soru (ara slayt sırasında son gösterilen soruda kalır) |
| `current_match_id` | UUID | NULL; FK → `versus_matches.id` ON DELETE SET NULL; geçerli soru `versus` ise oylanan eşleşme. `show_question` kurar (başka tipte NULL), `next_match` ilerletir |
| `current_slide_id` | UUID | NULL; FK → `game_slides.id` SET NULL; yalnız `slide_shown` iken dolu, başka duruma geçişte temizlenir |
| `content_locale` | VARCHAR(5) | NOT NULL; açılışta oyunun `default_locale`'ı; host değiştirebilir |
| `players_enabled` | BOOLEAN | NOT NULL; açılışta oyundan kopyalanır; host soru dışı durumlarda değiştirebilir |
| `options_with_timer` | BOOLEAN | NOT NULL DEFAULT false; açılışta oyundan kopyalanır; host her açık durumda değiştirebilir (`set_options_with_timer`) |
| `video_playing` | BOOLEAN | NOT NULL DEFAULT false; ekrandaki sorunun ya da ara slaydın videosu display'de oynuyor mu. `show_question`/`show_slide` bunu öğenin `video_autoplay` değerine (videosuzda false) kurar; host `set_video_playing` ile değiştirir |
| `audio_playing` | BOOLEAN | NOT NULL DEFAULT false; ekrandaki sorunun sesi display'de çalıyor mu. `show_question` bunu kurar (ses varsa ve `audio_manual` false ise true); host `set_audio_playing` ile değiştirir. Ses kendiliğinden bitince değişmez (display'den geri kanal yoktur) |
| `audio_track` | SMALLINT | NULL ya da 0–6; host'un seçtiği ses: NULL = soru, sonra şıklar sırayla; 0 = soru; 1–6 = şık (`position` + 1). `show_question` NULL yapar |
| `zoom` | VARCHAR(8) | NOT NULL DEFAULT `none`; CHECK ∈ (`none`, `text`, `media`); display'de geçerli sorunun büyütülen parçası (`text`: soru cümlesi tam ekran, `media`: görsel/video tam ekran). `show_question`/`show_slide`/`start_tiebreak` ve `start_timer` `none`'a kurar (cevap penceresi şıklar görünür açılır); host `set_zoom` ile değiştirir, cevap sırasında yeniden açabilir. Metin büyütmesinde video sessizce durur, büyütme kapanınca sunucunun oynat durumu uygulanır. Play'e gitmez |
| `final_view` | VARCHAR(8) | NOT NULL DEFAULT `podium`; CHECK ∈ (`curtain`, `race`, `third`, `second`, `first`, `podium`, `hardest`, `fastest`, `streak`); oyun bitince display'de ne göründüğü (Büyük final adımı, podyum ya da özet bulgusu). Host `set_final_view` ile değiştirir |
| `scores_closed_at` | TIMESTAMPTZ | NULL; puanların salona kapandığı an (§6.7): ilk kapalı sorunun gösterilişi. Bir kez yazılır, silinmez; puan yarışı burada durur |
| `answers_open_at` | TIMESTAMPTZ | NULL; geçerli sorunun pencere açılışı (sunucu saati) |
| `deadline_at` | TIMESTAMPTZ | NULL; geçerli pencerenin kapanışı |
| `paused_remaining_ms` | INTEGER | NULL; yalnızca `paused` iken dolu |
| `tie_resolution` | JSONB | NULL; host'un elle sıralama kararı (§6.6) |
| `started_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| `ended_at` | TIMESTAMPTZ | NULL; `finished`/`aborted` anı |
| `created_by_host_session` | UUID | FK → `host_sessions.id` ON DELETE SET NULL |
| `created_at`, `updated_at` | | |

- Kısmi benzersiz indeks: UNIQUE(`game_id`) WHERE `status NOT IN ('finished','aborted')` — bir oyunda aynı anda en fazla bir açık oturum.
- Kısmi benzersiz indeks: UNIQUE(`stage_id`) WHERE `status = 'finished'` — bir etap en fazla bir kez kesinleşir.
- `deadline_at` iyimser hesaplanmaz; her açılış/uzatma/devam işleminde sunucu `now()` üzerinden yazar.

### 3.12 `SessionQuestion`

Oturumda bir sorunun oynanış kaydı. Soru içeriği burada kopyalanmaz; oyunun dondurulmuş kopyası `GameQuestion`'a referans verir (quiz'deki `Question` sonradan değişse de oynanan içerik sabittir, §3.8).

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `session_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `game_question_id` | UUID | NOT NULL; FK → `game_questions.id` ON DELETE RESTRICT |
| `ordinal` | SMALLINT | NOT NULL; oturumda gösterim sırası (1'den) |
| `status` | VARCHAR(12) | NOT NULL; CHECK ∈ (`shown`,`answering`,`locked`,`revealed`,`skipped`,`voided`) |
| `answer_mode` | VARCHAR(8) | NOT NULL; gösterim anında çözülen etkin mod (§4.6), sonra değişmez |
| `points` | INTEGER | NOT NULL; gösterim anındaki `GameQuestion.points` kopyası (puan hesabı sabit kalsın) |
| `correct_option_id` | UUID | NULL; gösterim anındaki ilk doğru şık (doğru kümesi `game_options.is_correct`); değer tahmininde NULL; `rekey` ile değişir |
| `scoring_rule` | VARCHAR(40) | NOT NULL; gösterim anındaki etap kuralı |
| `shown_at` | TIMESTAMPTZ | NOT NULL |
| `first_opened_at` | TIMESTAMPTZ | NULL; ilk pencere açılışı (hız ölçümünün tabanı) |
| `closed_at` | TIMESTAMPTZ | NULL |
| `revealed_at` | TIMESTAMPTZ | NULL |
| `scoring_generation` | SMALLINT | NOT NULL DEFAULT 0; her puanlama (reveal, rekey) +1 |
| `tiebreak_team_ids` | UUID[] | NULL; **dolu ⇔ eşitlik turu sorusu** (§6.6). `start_tiebreak` anında dondurulan eşit küme (`game_teams.id`); yalnız bu gruplar cevap verebilir. Normal soruda NULL |

- UNIQUE(`session_id`, `game_question_id`) — bir soru bir oturumda bir kez oynanır; `skipped` soru yeniden gösterilirse aynı satır `shown`'a döner, yeni satır açılmaz.
- UNIQUE(`session_id`, `ordinal`).
- `versus` sorusunda `status` ilk oylamadan finale kadar `answering` kalır (eşleşmelerin durumu `versus_matches`'tadır), final sonuçlanınca `revealed` olur. `points` ve `correct_option_id` anlamsızdır.

### 3.13 `Answer`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `session_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `sq_id` | UUID | NOT NULL; FK → `session_questions.id` ON DELETE CASCADE |
| `team_id` | UUID | NOT NULL; FK → `game_teams.id` ON DELETE RESTRICT |
| `option_id` | UUID | NULL; FK → `game_options.id` ON DELETE RESTRICT; `sq.game_question_id`'ye ait olmalı (servis doğrular, 400 `option_not_in_question`) |
| `numeric_value` | DOUBLE PRECISION | NULL; değer tahmini cevabı. CHECK: `option_id` ile `numeric_value`'dan tam biri dolu. Tahmin sorusuna şık, şıklı soruya sayı gönderilirse 400 (`option_not_in_question` / `validation_failed`). Uçlarda gövde alanı `value`. |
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
| `stage_id` | UUID | NOT NULL; FK → `game_stages.id` ON DELETE CASCADE |
| `team_id` | UUID | NOT NULL; FK → `game_teams.id` ON DELETE RESTRICT |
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

- **Değişmezlik:** `UPDATE` her koşulda, `DELETE` yalnızca oturum değişkeni `sorla.allow_purge = 'on'` değilse bir tetikleyiciyle reddedilir (`BEFORE UPDATE OR DELETE … RAISE EXCEPTION`). Bu değişkeni yalnızca oyun ve quiz silme servisleri kendi transaction'larında `SET LOCAL` ile açar. Repository katmanında güncelleme/silme metodu yoktur.
- `idempotency_key` biçimleri:
  - `answer:{sq_id}:{team_id}:g{scoring_generation}`
  - `reversal:{reverses_event_id}`
  - `carry:{stage_id}:{team_id}`
  - `manual:{request_id}`
- Ters kayıt kuralı: `reversal` olayının `delta`'sı geri aldığı olayın `-delta`'sıdır; `team_id`, `session_id`, `stage_id`, `sq_id` aynıdır. Bir `reversal` geri alınamaz (409 `cannot_reverse_reversal`); yanlış geri almayı düzeltmek için yeni bir `manual` olay eklenir.
- İndeksler: (`session_id`, `team_id`), (`stage_id`, `team_id`), (`sq_id`).
- Grup toplamı = `SUM(delta) WHERE stage_id = ? AND session_id = <etabın geçerli oturumu> AND team_id = ?`. `aborted` oturumların olayları silinmez ama sıralamaya katılmaz.
- **Eşitlik olayı:** `sq_id`'si bir eşitlik turu sorusuna (`tiebreak_team_ids IS NOT NULL`) bağlı olay (`answer`, onun `reversal`'ı ya da o soruya bağlı `manual`). Ayrı bir `kind` yoktur. Eşitlik olayları grup toplamına, `carry_in`'e ve dışa aktarmadaki `total`'e **girmez**; yalnız §6.6'daki eşitlik turu puanını oluşturur.

### 3.15 `HostSession`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `game_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `token_hash` | CHAR(64) | NOT NULL, UNIQUE; ham token'ın SHA-256 hex özeti |
| `label` | VARCHAR(60) | NULL; cihaz adı (istemci gönderir, ör. "Sahne bilgisayarı", "Telefon") |
| `origin` | VARCHAR(8) | NOT NULL; CHECK ∈ (`admin`,`pairing`); admin JWT'siyle mi, telefon eşleştirme biletiyle mi açıldı |
| `expires_at` | TIMESTAMPTZ | NOT NULL; oluşturma + 12 saat; her istekte kalan süre 1 saatin altındaysa +12 saat kayar, mutlak üst sınır `started_at` + 48 saat |
| `paired_by` | UUID | NULL; FK `host_sessions` ON DELETE SET NULL; telefonu eşleştiren host oturumu (admin açtıysa NULL) |
| `started_at` | TIMESTAMPTZ | NOT NULL; eşleştirme zincirinin başı: telefon, kendisini eşleştirenin değerini alır, 48 saat yeniden başlamaz |
| `last_seen_at` | TIMESTAMPTZ | NOT NULL; en fazla dakikada bir yazılır |
| `revoked_at` | TIMESTAMPTZ | NULL |
| `ip`, `user_agent` | VARCHAR(64), VARCHAR(200) | denetim için; UA kısaltılır |
| `created_at` | | |

- Host oturumu yalnızca iki yolla açılır (karar S01, S30): admin JWT'siyle (`POST /quizzes/:id/games` açılışta, ya da `POST /games/:id/host-sessions`) ya da geçerli bir host oturumunun ürettiği tek kullanımlık **telefon eşleştirme biletiyle** (§3.17, §9.3). Host PIN'i yoktur.
- Oyun başına aynı anda en fazla 3 geçerli host oturumu. 4.'sü açılınca `last_seen_at`'i en eski olan iptal edilir ve ona SSE `revoked` olayı gider.
- Birden çok host oturumu (ör. bilgisayar + telefon) aynı oyunu **eşit yetkiyle** ve aynı anda yönetir; çakışmalar §4.4'teki iyimser kilit ve idempotency ile çözülür. Oyun oturumu host oturumuna bağlı değildir.
- Admin `DELETE /games/:id/host-sessions/:hsId` ile tek bir host oturumunu, `POST /me/sessions/revoke-all` ile (JWT'lerle birlikte) hesabın bütün oyunlarındaki (biten dahil) host ve display oturumlarını iptal eder. Bir host oturumu çıkarılınca onun eşleştirdiği telefonlar da (zincirleme) iptal edilir; tek istisna isteği yapan oturumdur (bilgisayarı çıkaran telefon düşmez). Kendi çıkışı (`current`) ve 3 oturum sınırı yalnız tek oturumu kapatır. Şifre değişimi ve seed ile şifre sıfırlama da aynısını yapar. O sırada süren telefon eşleştirmesi ve display açılışı oyun kilidinde sıralanır ve oturum bırakmaz. Hesap dondurma host oturumlarına dokunmaz (ACCOUNTS A5). Oyun `finished` olduktan 24 saat sonra host token'ları geçersizdir.

### 3.16 `PlayerDevice`

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `team_id` | UUID | NOT NULL; FK → `game_teams.id` ON DELETE CASCADE |
| `game_id` | UUID | NOT NULL; FK ON DELETE CASCADE (sorgu kolaylığı) |
| `token_hash` | CHAR(64) | NOT NULL, UNIQUE |
| `label` | VARCHAR(40) | NULL |
| `last_seen_at` | TIMESTAMPTZ | NOT NULL |
| `revoked_at` | TIMESTAMPTZ | NULL |
| `created_at` | | |

- Hazır modda grup başına en fazla 5 geçerli cihaz (6. katılım 409 `team_device_limit`). Açık girişte grup başına tek cihaz vardır: grubu oluşturan cihaz (karar S29). Admin/host bir cihazı iptal edebilir.
- Hazır grubun kodu döndürülünce (rotate) o gruptan kopyalanmış açık oyundaki grubun tüm cihazları iptal edilir.
- Token, oyun `finished` olduktan 24 saat sonra geçersizdir.

#### 3.16a Bağlantı yok göstergesi ve başka telefondan dönüş

Bellek içidir (tek replica); API yeniden başlayınca silinir.
- **Yoklama:** telefon 10 sn'de bir ve ekran öne gelince `POST /play/ping` gönderir. SSE'nin açık olması yetmez: bağlantısı sessizce ölen telefonun akışı dakikalarca açık görünür.
- **30 sn** haber alınmayan grup host ve display'de `offline: true` olur ve cevabı beklenenler sayısından düşer (cevabı zaten geldiyse sayılır). İlk yoklamada düzelir. Hiç yoklamamış grup kopuk sayılmaz.
- **Lobide 2 dk** kopuk kalan grup açık girişte kendiliğinden çıkarılır. Oyun başladıktan sonra hiçbir grup kendiliğinden çıkmaz.
- **Dönüş (açık giriş):** yeni telefon PIN ve grup adıyla `POST /play/rejoin` ister, 2 sn'de bir `/play/rejoin/claim` ile sorar; istek 2 dk geçerlidir. Host onaylarsa yeni telefon aynı gruba, aynı puanla girer ve eski telefonun token'ı iptal olur. Çıkan ya da çıkarılan gruba dönülmez. Katılım kapalıyken de istenebilir. Hazır grupta gerek yoktur: kodla dönülür.

### 3.17 `DisplaySession` ve `AccessTicket`

**`AccessTicket`** — host oturumundan türetilen, tek kullanımlık, kısa ömürlü bilet (§9.3):

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `kind` | VARCHAR(12) | NOT NULL; CHECK ∈ (`display`,`host_pair`) |
| `game_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `ticket_hash` | CHAR(64) | NOT NULL, UNIQUE; ham biletin SHA-256 hex özeti |
| `created_by_host_session` | UUID | NOT NULL; FK → `host_sessions.id` ON DELETE CASCADE |
| `expires_at` | TIMESTAMPTZ | NOT NULL; `display`: oluşturma + 5 dk, `host_pair`: oluşturma + 2 dk |
| `used_at` | TIMESTAMPTZ | NULL; değiş tokuşta bir kez yazılır (`UPDATE … WHERE used_at IS NULL AND expires_at > now() RETURNING`) |
| `created_at` | | |

- Bilet, değiş tokuş anında üreten host oturumu iptal edilmiş ya da oyun `finished` ise geçersizdir. Süresi dolmuş/kullanılmış biletler başlangıçta ve saatte bir silinir.
- Host oturumu başına aynı türden en fazla 3 kullanılmamış bilet; yenisi en eskisini geçersiz kılar.

**`DisplaySession`** — bir display penceresinin oturumu:

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `game_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `token_hash` | CHAR(64) | NOT NULL, UNIQUE |
| `label` | VARCHAR(60) | NULL |
| `created_by_host_session` | UUID | NULL; FK → `host_sessions.id` ON DELETE SET NULL; denetim izi |
| `last_seen_at` | TIMESTAMPTZ | NULL |
| `revoked_at` | TIMESTAMPTZ | NULL |
| `created_at` | | |

- Oyun başına en fazla 5 geçerli display oturumu; 6.'sı açılınca `last_seen_at`'i en eski olan iptal edilir (`revoked`). Display oturumu, onu üreten host oturumunun iptalinden etkilenmez (salt okunurdur); host ya da admin iptal eder. Token, oyun `finished` olduktan 24 saat sonra geçersizdir.

### 3.18 `SessionTransition` (geçiş log'u ve idempotency)

| Alan | Tip | Kural |
|---|---|---|
| `id` | UUID | PK |
| `session_id` | UUID | NOT NULL; FK ON DELETE CASCADE |
| `version_after` | BIGINT | NOT NULL |
| `action` | VARCHAR(24) | NOT NULL; §4.3'teki eylem adı ya da `system_deadline` |
| `from_status`, `to_status` | VARCHAR(16) | NOT NULL |
| `params` | JSONB | NULL; ör. `{"seconds": 10}` |
| `actor_type`, `actor_id` | VARCHAR(8), UUID | `host` / `system` / `admin`; host için host oturumu kimliği (host arayüzü hangi cihazın yaptığını gösterir, §4.4) |
| `request_id` | UUID | NULL; host'un gönderdiği; UNIQUE(`session_id`, `request_id`) |
| `created_at` | | |

- Yalnızca ekleme yapılır; denetim ve "son eylem" gösterimi için kullanılır.

### 3.19 İlişki özeti

```
Quiz ──< Question ──< Option                     (içerik)
 │  │  │    └── MediaAsset (audio, image)
 │  │  └──< QuestionEntry ── MediaAsset (versus girişleri)
 │  └── Theme ──< ThemeAsset ── MediaAsset
 │
 ├──< CompetitionStage >── Competition ──< CompetitionTeam ── MediaAsset (logo)
 │                              └──< Game (yarışma oyunu)
 └──< Game (hızlı oyun) ──< GameStage ──< GameQuestion ──< GameOption      (oyun)
        │          └──< StageTeam >── GameTeam ──< PlayerDevice
        ├──< GameTeam (competition_team_id → CompetitionTeam)
        ├──< HostSession ──< AccessTicket
        ├──< DisplaySession
        └──< GameSession ──< SessionQuestion ──< Answer
                  │                 ├──< ScoreEvent
                  │                 └──< VersusMatch ──< VersusVote   (GameQuestion ──< GameEntry)
                  └──< SessionTransition
```

**Silme:** Oyun silme (`DELETE /games/:id`) ve quiz silme (`DELETE /quizzes/:id`, oyunlarıyla birlikte) tek transaction'da `SET LOCAL sorla.allow_purge = 'on'` sonrası CASCADE ile yapılır. Açık oturumu olan oyun silinemez (409 `session_open`); açık oyunu olan quiz silinemez (409 `game_open`). Quiz silme `{"confirm_title"}`, oyun silme `{"confirm": "DELETE"}` ister (yanlışsa 400 `confirmation_mismatch`).

---

## 4. Oyun Durum Makinesi

### 4.1 Durumlar

| Durum | Anlamı | Display'de | Cevap kabulü |
|---|---|---|---|
| `lobby` | Oturum açık, gruplar bağlanıyor | Gruplar ve bağlantı durumları, katılım talimatı | Yok |
| `question_shown` | Soru ve şıklar görünür, süre başlamadı | Soru, şıklar, sorunun sesi çalınabilir | Yok |
| `slide_shown` | Sorular arasında ara slayt (§3.8a) ekranda | Slayt başlığı ve görseli/videosu; soru içeriği yok | Yok |
| `answering` | Pencere açık, geri sayım işliyor | Geri sayım, hangi grup cevapladı (şıksız) | `player` (mod izin veriyorsa, son tarihe kadar) ve `host` |
| `paused` | Pencere donduruldu | "Duraklatıldı", kalan süre sabit | Yalnızca `host` |
| `locked` | Pencere kapandı, cevap açılmadı | "Süre doldu", kim cevapladı | Yalnızca `host` (geç yazım) |
| `revealed` | Doğru cevap açık, puanlar yazıldı | Doğru şık, grupların seçimleri, açıklama, soru puanları | Yok |
| `scoreboard` | Ara skor tablosu | Sıralama | Yok |
| `stage_results` | Etap bitti, sıralama hesaplandı, kesinleşmedi | Final sıralaması, ilerleyenler (eşitlik varsa "karar bekleniyor") | Yok |
| `finished` | Etap kesinleşti (son durum) | Final sıralaması, ilerleyenler | Yok |
| `aborted` | Oturum iptal edildi (son durum) | "Oturum sonlandırıldı" | Yok |

Sunucu durumları yalnızca bunlardır. Display'in etap girişi/logo ekranı ve oyun finali ayrı sunucu durumu **değildir**; istemci bunları mevcut durumlardan türetir: etap girişi = oturumun `lobby` görünümü ve etap geçişleri sırasında `scoreboard`/`stage_results` görünümleri, oyun finali = son etabın `finished` görünümü (oyun `finished` ise). Açık giriş modunda `lobby` aynı zamanda katılım ekranıdır (PIN + QR). Görünüm adları ve PC durumu → ekran eşlemesi DESIGN.md'dedir.

### 4.2 Diyagram

```mermaid
stateDiagram-v2
    [*] --> lobby: create_session (oyun açılışı ya da host)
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
    revealed --> question_shown: show_question / next_match (versus)
    revealed --> answering: resolve_tie revote (versus)
    revealed --> scoreboard: skip (yarım kalan versus)
    scoreboard --> question_shown: show_question
    revealed --> stage_results: end_stage
    scoreboard --> stage_results: end_stage
    stage_results --> scoreboard: reopen_stage
    stage_results --> question_shown: start_tiebreak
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
| `create_session` | — | `lobby` | sistem (oyun açılışı), host | İlk etabın oturumu oyun açılışında (`POST /quizzes/:id/games`, §3.3) aynı transaction'da açılır. Sonraki etaplar ve `abort` sonrası yeniden açma: `POST /host/game/sessions {stage_id}`. Oyun `open`; etap `pending`; önceki etap (varsa) `completed`; açık oturum yok; hazır grup modunda etapta ≥ 2 `active` grup (409 `not_enough_teams`; açık girişte lobide 0 grupla açılır, gruplar katıldıkça eklenir). Etap → `live`. |
| `show_slide` | `lobby`, `revealed`, `scoreboard`, `slide_shown` | `slide_shown` | host | Parametre `slide_id` isteğe bağlı (etaptaki herhangi bir slayt, yeniden gösterim dahil); yoksa son gösterilen sorunun (hiç soru gösterilmediyse etabın başının) arkasındaki ilk gösterilmemiş slayt, o da yoksa 409 `no_slides_left`. `current_slide_id` kurulur, `current_sq_id` değişmez; `video_playing` slaydın `video_autoplay` değerine kurulur. Host görünümündeki `next_slide` bu varsayılanı gösterir; arayüz "İleri"de önce slaytı açar. |
| `show_question` | `lobby`, `revealed`, `scoreboard`, `slide_shown` | `question_shown` | host | Parametre `question_id` isteğe bağlı; yoksa etapta `position` sırasıyla henüz `SessionQuestion`'ı olmayan ilk soru, o da yoksa ilk `skipped` soru. Açık girişte etapta `active` grup yoksa 409 `not_enough_teams`. Hiç soru kalmadıysa 409 `no_questions_left`. `SessionQuestion` oluşturulur (`status = shown`, `answer_mode`, `points`, `correct_option_id`, `scoring_rule` dondurulur). |
| `start_timer` | `question_shown` | `answering` | host | `answers_open_at = now`, `deadline_at = now + time_limit_sec`; `sq.first_opened_at` boşsa `now`; `sq.status = answering`. Sistem zamanlayıcısı kurulur. |
| `pause` | `answering` | `paused` | host | `paused_remaining_ms = max(0, deadline_at - now)`; `deadline_at = NULL`. Kalan < 500 ms ise 409 `too_late_to_pause`. |
| `resume` | `paused` | `answering` | host | `deadline_at = now + paused_remaining_ms`; `paused_remaining_ms = NULL`. |
| `add_time` | `answering`, `paused` | aynı | host | Parametre `seconds` 5–120. `answering`: `deadline_at += seconds`; `paused`: `paused_remaining_ms += seconds*1000`. Sorunun toplam ek süresi en fazla 300 sn (aşarsa 409 `time_extension_limit`). |
| `close` | `answering`, `paused` | `locked` | host | `deadline_at = min(deadline_at, now)` (paused'da `now`); `sq.closed_at = now`; `sq.status = locked`. |
| `system_deadline` | `answering` | `locked` | sistem | `now ≥ deadline_at + ANSWER_GRACE_MS` olduğunda (§4.5). |
| `reopen` | `locked` | `answering` | host | Parametre `seconds` 5–120. Yalnızca soru hiç açılmadıysa (`sq.revealed_at IS NULL`). `deadline_at = now + seconds`. Ek süre sınırına sayılır. |
| `reveal` | `answering`, `paused`, `locked` | `revealed` | host | Açıksa önce pencereyi kapatır (`close` ile aynı yan etkiler, ayrı `SessionTransition` satırı). Puanlama aynı transaction'da çalışır (§6.3); `sq.status = revealed`, `revealed_at = now`, `scoring_generation += 1`. |
| `next_match` | `revealed` | `question_shown` | host | Yalnız `versus` (başka tipte 409 `invalid_transition`). Geçerli eşleşme sonuçlanmışsa sıradaki sonuçlanmamış eşleşme `current_match_id` olur; `zoom` `none`'a, pencere alanları NULL'a döner. Beraberlik çözülmemişse 409 `match_tied`; final bittiyse 409 `no_matches_left`. |
| `resolve_tie` | `revealed` | `revealed` (`coin`, `host`) ya da `answering` (`revote`) | host | Yalnız berabere kalan `versus` eşleşmesinde (değilse 409 `match_not_tied`). Parametre `mode` ∈ (`coin`, `host`, `revote`). `coin`: kazananı sunucu rastgele seçer. `host`: `entry_id` zorunlu, eşleşmenin iki girişinden biri (değilse 400 `entry_not_in_match`). `revote`: geçerli oylara `voided_at` yazılır, pencere 10 sn açılır; eşleşme başına bir kez (409 `revote_used`). Sürüm eşleşmesi zorunludur (§4.4). Elle etap sıralaması olan `tie_resolution` ile ilgisi yoktur. |
| `show_scoreboard` | `revealed` | `scoreboard` | host | — |
| `skip` | `question_shown`, `answering`, `paused`, `locked` | `scoreboard` (eşitlik turu sorusunda `stage_results`) | host | Parametre `discard` (varsayılan false). `sq.status = skipped` (arayüzde "Sonra tekrar sor"); `discard: true` ise `voided` ("Puansız iptal et"): soru bu oyunda yeniden önerilmez; eşitlik sorusu atlanınca da kullanılmış sayılır (§3.8); varsa geçerli cevapların hepsi `voided_at = now`, `void_reason = 'question_skipped'`. Puan olayı yoktur (henüz puanlanmadı). Display bu soruda doğru cevabı **göstermez**. Finali sonuçlanmamış `versus`'ta `revealed`'dan da çalışır (aşağıda). |
| `void_question` | `revealed`, `scoreboard`, `stage_results` | aynı | host | Parametre `sq_id` (oturumdaki revealed bir soru), `reason`. O sorunun geri alınmamış tüm `answer` olayları için `reversal` olayı yazılır; `sq.status = voided`. Durum değişmez, `version` artar. |
| `rekey` | `revealed`, `scoreboard`, `stage_results` | aynı | host | Parametre `sq_id`, `correct_option_id` (aynı soruya ait, mevcut doğru şıktan farklı), `reason`. Sorunun geri alınmamış `answer` olayları geri alınır, `sq.correct_option_id` güncellenir, `scoring_generation += 1`, kural yeniden çalıştırılır. Oyun kopyasındaki `GameOption.is_correct` aynı transaction'da güncellenir; quiz'deki `Option` değişmez (karar S39). |
| `set_locale` | `lobby`, `question_shown`, `slide_shown`, `revealed`, `scoreboard`, `stage_results` | aynı | host | Parametre `locale` ∈ `content_locales`. `answering`/`paused`/`locked` iken 409 `not_allowed_during_answering`. |
| `set_players_enabled` | `lobby`, `slide_shown`, `revealed`, `scoreboard` | aynı | host | Parametre `enabled`. Sonraki gösterilen sorudan itibaren etkili. |
| `set_options_with_timer` | `finished` ve `aborted` dışında hepsi | aynı | host | Parametre `enabled`. Hemen etkilidir: `question_shown`'da kapatmak şıkları gösterir, açmak gizler. Gizlenen şıkkın sesi çalıyorsa durur. |
| `set_grand_final` | `finished` ve `aborted` dışında hepsi | aynı | host | Parametre `enabled`. Puanlar kapandıktan sonra (`scores_closed_at` dolu) kapatmak puanları hemen gösterir; yeniden açmak 409 `invalid_transition` (§6.7). |
| `set_video_playing` | `question_shown`, `slide_shown`, `answering`, `paused`, `locked`, `revealed` | aynı | host | Parametre `playing`. Ekrandaki ara slaydın (`slide_shown`) ya da geçerli sorunun videosunu display'de oynatır/durdurur; videosuz soruda 409 `no_video`. Süreyi etkilemez. |
| `set_audio_playing` | `question_shown`, `answering`, `paused`, `locked`, `revealed` | aynı | host | Parametre `playing`, isteğe bağlı `track` (§3.11 `audio_track`; verilmezse soru, sonra şıklar). Sesi display'de çalar/durdurur: durunca yeri korunur, bittiyse baştan başlar; başka `track` baştan çalar. Seçilen ses yoksa ya da şık henüz gizliyse 409 `no_audio`. Süreyi etkilemez; durum geçişi sesi kesmez, soru ekrandan kalkınca durur. |
| `set_zoom` | `question_shown`, `slide_shown`, `answering`, `paused`, `locked`, `revealed` | aynı | host | Parametre `zoom` ∈ (`none`, `text`, `media`). Display'de soru cümlesini ya da medyayı tam ekran büyütür, `none` geri alır. Görselsiz ve videosuz soruda/slaytta `media` 409 `no_media`; ara slaytta `text` 400 `validation_failed`. Süreyi ve cevap kabulünü etkilemez; video büyütülünce yeniden başlamaz. |
| `end_stage` | `revealed`, `scoreboard`, `slide_shown` | `stage_results` | host | Gösterilmemiş sorular olduğu gibi kalır (oynanmadı). Sıralama hesaplanır ve yanıtta döner (§6.6). En az bir `revealed` soru yoksa 409 `no_scored_questions`. `finalize: true` ile aynı işlemde `finalize` da uygulanır ve durum `finished` olur; karar bekleyen eşitlik varsa `stage_results`'ta kalınır. Tek etaplı oyunda host'un "Oyunu bitir" düğmesi budur. |
| `reopen_stage` | `stage_results` | `scoreboard` | host | Yanlışlıkla bitirmeyi geri alır; `tie_resolution` temizlenir. Oturumda eşitlik turu sorusu varsa 409 `tiebreak_started` (tur sorusu gerekiyorsa `void_question` ile geri alınır). Eşitlik çözme yolu değildir (§6.6). |
| `start_tiebreak` | `stage_results` | `question_shown` | host | Eşitlik turu (§6.6). Kesme noktasında (son etapta birincilikte) çözülmemiş eşitlik yoksa 409 `no_tie`; kullanılmamış havuz sorusu yoksa 409 `no_tiebreak_questions`. Havuzdan `position` sırasıyla ilk kullanılmamış soru alınır (parametre yok); `SessionQuestion` normal soru gibi oluşturulur (sıradaki `ordinal`, mod, puan, doğru şık, kural dondurulur) ve `tiebreak_team_ids` = eşit kümenin `team_ids`'i. `tie_resolution` temizlenir. Tur sorusu geçerliyken (`question_shown`…`revealed`) `show_question`, `show_slide` ve `show_scoreboard` 409 `invalid_transition`; turdan çıkış `end_stage` (`revealed`) ya da `skip`'tir. |
| `finalize` | `stage_results` | `finished` | host | Kesme noktasında ya da son etapta birincilikte çözülmemiş eşitlik varsa `tie_resolution` parametresi zorunludur (§6.6), yoksa 409 `tie_unresolved`. `StageTeam.status/final_rank` yazılır; etap → `completed`; ilerleyen gruplar sonraki etabın `StageTeam`'ine eklenir; `carry_points` ise `carry_in` olayları sonraki etabın oturumu açılınca yazılır (§6.5). Son etapsa oyun → `finished` (`finished_at = now`, `pin = NULL`) ve Büyük final açıksa `final_view = curtain` (§6.7). |
| `set_final_view` | `finished` (son etap) | aynı | host | Parametre `view` ∈ (`curtain`, `race`, `third`, `second`, `first`, `podium`, `hardest`, `fastest`, `streak`). Büyük final sürerken yalnız sıradaki adıma ya da doğrudan `podium`'a geçer (§6.7; başka adım 400 `validation_failed`); sonra podyum ile özet bulguları (§8.12) arasında gezer; durum değişmez, `version` artar. Ara etapta 409 `invalid_transition`; oyunda olmayan bulguda (`summary.views` dışında) 400 `validation_failed`. |
| `finish_game` | sonlu olmayan her durum | `finished` ya da `aborted` | host, admin, sistem | Oyunu bitirir; `POST /host/game/finish {results}` ile çağrılır. `results: true`: cevabı açılmamış soru `voided` olur, sıralama hesaplanır (eşitlikte ortak sıra) ve etap `finished` olur; açılmış soru yoksa 409 `no_scored_questions`. `results: false`: oturum `aborted`. İkisinde de oyun `finished`, PIN silinir. Hiç oynanmamış sonraki etaplar sonuçlu bitişte oyunun kopyasından düşer. |
| `abort` | sonlu olmayan her durum | `aborted` | host, admin | Arayüzde düğmesi yoktur, API'de durur. Gövdede `{"confirm": "ABORT"}`. Etap → `pending` (oturum yeniden açılabilir); oturumun puan olayları kalır ama hiçbir sıralamaya katılmaz. Tüm player cihazları geçerliliğini korur. |

**`versus` sorusunda** aynı döngü eşleşme başına döner:
- `show_question` tabloyu kurar (§3.8b) ve ilk eşleşmeyi geçerli yapar. `start_timer`, `pause`, `resume`, `add_time`, `close`, `system_deadline`, `reopen` geçerli eşleşmenin penceresinde çalışır; 300 sn ek süre sınırı eşleşme başınadır.
- `reveal` geçerli oyları sayar: çok oy alan kazanır (`decided_by = votes`) ve sonraki tura yazılır; eşitlikte ya da hiç oy yokken kazanan boş kalır. Puanlama çalışmaz. Final sonuçlanınca (`reveal` ya da `resolve_tie`) `sq.status = revealed`.
- Final sonuçlanmadan `show_question`, `show_slide`, `show_scoreboard` ve `end_stage` 409 `invalid_transition`; yarıda bırakmanın yolu `skip`'tir (`revealed`'dan da çalışır). `skip` geçerli eşleşmenin oylarını geçersiz sayar ve eşleşmeyi `pending`'e döndürür; sonuçlanmış eşleşmeler kalır. Atlanan oylama yeniden gösterilirse tablo kaldığı yerden sürer.
- `end_stage` için tamamlanmış oylama oynanmış soru sayılır; yalnız oylamadan oluşan quiz bitirilebilir.
- `void_question`, `rekey` ve `set_zoom` bu tipte 400 `validation_failed` (geri alınacak puan ve büyütülecek içerik yoktur).

Bir eylem tablodaki kaynak durumlar dışında çağrılırsa 409 `invalid_transition` (yanıt gövdesinde değil; istemci `GET state` ile güncel durumu çeker).

### 4.4 İyimser kilit ve idempotency

- Her host eylemi transaction içinde `SELECT … FROM game_sessions WHERE id = ? FOR UPDATE` ile oturum satırını kilitler.
- **Tekrar (idempotent replay):** Aynı `request_id` ile `SessionTransition` satırı varsa eylem tekrar uygulanmaz; 200 + güncel host durumu döner. Ağ kopması sonrası yeniden deneme bu yolla güvenlidir.
- **Sürüm çatışması:** `from_version ≠ session.version` ise:
  - Eylemin hedef durumu ile güncel durum aynıysa ve eylem durum değiştiren bir eylemse (ör. iki host cihazı aynı anda `reveal`) → 200 + güncel durum, yeni geçiş yazılmaz, yanıtta `"applied": false`.
  - Diğer hâller → 409 `version_conflict`. Host arayüzü güncel durumu çeker ve kullanıcıya "Durum başka bir cihazdan değişti" gösterir; eylemi otomatik yeniden denemez.
- **Eşzamanlı iki kumanda (bilgisayar + telefon, karar K4):** aynı oyuna bağlı host oturumları eşit yetkilidir ve yukarıdaki kurallarla çakışmaz. `applied: false` yanıtı, güncel durumu uygulayan son geçişi `last_transition: {action, at, actor_type, host_session_label}` ile taşır; host arayüzü bunu **hata ekranı olarak değil**, kısa bir bilgi notu olarak gösterir ("Zaten yapıldı · Telefon"). `version_conflict` da aynı biçimde bilgi notu + durum yenilemesidir; diyalog ya da hata sayfası açılmaz. `HostState.host_devices` her host oturumunun bağlı olup olmadığını gösterir (§8.9).
- Parametreli, durum değiştirmeyen eylemler (`resolve_tie`, `add_time`, `void_question`, `rekey`, `set_locale`, `set_players_enabled`, `set_options_with_timer`, `set_grand_final`, `set_video_playing`, `set_audio_playing`, `set_zoom`) için sürüm eşleşmesi zorunludur (aksi hâlde aynı eylem iki kez uygulanabilir).
- `request_id` biçimsizse 400 `invalid_request_id`.
- **Kilit sırası (ölü kilit önlemi):** aynı transaction'da birden çok satır kilitleyen her yol sabit sırayı izler: **quiz → oyun → etap(lar) → oturum**. Quiz, oyun ve etap `SELECT … FOR NO KEY UPDATE` ile kilitlenir (kilitleyiciler birbirini dışlar; alt tablolara satır eklerken FK denetiminin aldığı KEY SHARE ile çakışmaz). Stüdyo içerik düzenlemeleri (soru, şık, hazır grup, sıralama, içe aktarma) yalnızca quiz satırını kilitler; oyun açılışı quiz → oyun sırasıyla kilitler. Oyun/etap satırı yazan oturum eylemleri (`finalize`, `abort`) oturumdan ÖNCE oyunu ve etabı kilitler; grup katılımı, grup çıkarma, withdraw ve etap-grup ekleme oyun → etap sırasıyla kilitler; `create_session` oyun → etap sırasıyla kilitler. Birden çok etap aynı anda kilitlenecekse kimlik sırasıyla kilitlenir.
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
etkin_mod = game_question.answer_mode ?? stage.answer_mode ?? game.answer_mode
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
4. Sırasıyla kontrol: `sq_id == session.current_sq_id` (değilse 409 `question_not_current`); `status == answering` (değilse 409 `answer_window_closed`, paused ise 409 `game_paused`); `received_at ≤ deadline_at + grace` (değilse 409 `answer_window_closed`); etkin mod player'a izin veriyor; grup bu etapta `active` (değilse 403 `team_not_in_stage`); eşitlik turu sorusunda grup `sq.tiebreak_team_ids` içinde (değilse 409 `not_in_tiebreak`; ret gövdesi soru hakkında bilgi taşımaz); şık bu soruya ait. Host cevap girişi ve override aynı eşit küme kuralına tabidir.
5. `INSERT`; kısmi benzersiz indeks çakışırsa 409 `already_answered` (yanıt gövdesi `{"success":false,"error":"already_answered","option_id":"…"}`: grubun mevcut cevabının `option_id`'si **üst düzey** alandır, `data` içinde değil; bu, grubun kendi bilgisidir, sızıntı değildir).
6. Commit sonrası `rev += 1` (`version` artmaz, §3.11), SSE `changed`.

**`versus` oyu** (`POST /play/vote {match_id, entry_id, request_id}`) aynı sırayı izler: 4. adımda `sq_id` yerine `match_id == session.current_match_id` (değilse 409 `match_not_current`) ve giriş bu eşleşmenin A ya da B'si olmalıdır (değilse 400 `entry_not_in_match`); 5. adımda çakışma 409 `already_voted` + grubun kendi `entry_id`'sidir. Süre, tolerans, duraklatma, mod ve `active` grup denetimleri aynıdır. Host girişi `POST /host/game/:sid/votes`, §4.6'daki mod tablosuna tabidir. Oyun ilk gönderimi kesindir; oy için host düzeltme/silme ucu yoktur. Cevap uçları `versus` sorusunda 400 `validation_failed` döner.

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
| Yanlış soru gösterildi | `skip` | Cevap açılmadıysa; soru sonra yeniden gösterilebilir, `discard` ile bir daha gelmez |
| Cevap yanlış girildi (host) | override / delete | Cevap açılmadıysa |
| Cevap anahtarı yanlıştı | `rekey` | Etap kesinleşmediyse |
| Soru iptal edilmeli | `void_question` | Etap kesinleşmediyse |
| Tekil puan hatası | `manual` olay ya da `reversal` | Etap kesinleşmediyse (§6.4) |
| Etap erken bitirildi | `reopen_stage` | `finalize` öncesi; eşitlik turu başlamadıysa |
| Cevap açıldı ama açılmamalıydı | **Yok.** Display'e giden bilgi geri alınamaz; `void_question` ile puan etkisi kaldırılabilir. | — |
| Etap kesinleşti, hata fark edildi | **İlk sürümde yok** (S06, üretim öncesi gözden geçirilecek); admin sonuçları dışa aktarıp elle düzeltir. | — |

### 4.9 Host bağlantısı kopması

- Oyun durumu sunucudadır; host'un bağlantısının kopması durumu değiştirmez. `answering` iken süre işlemeye devam eder ve otomatik kapanır; başka hiçbir geçiş kendiliğinden olmaz (`locked`'ta beklenir).
- Sunucu, oturumun host SSE akışı sayısını tutar. Sayı 0 olduktan **15 sn** sonra display ve play durumunda `host_connected: false` görünür (display küçük bir "Sunucu bağlantısı bekleniyor" göstergesi çizer). Bağlantı gelince anında `true`.
- Host aynı token'la yeniden bağlanınca `GET /host/game/state` tüm durumu (doğru cevap ve cevaplar dahil) döner; arayüz kaldığı yerden devam eder.
- Token kaybolduysa (cihaz bozuldu) admin stüdyoda oyunun "Host paneline git" eylemiyle yeni host oturumu açar (`POST /games/:id/host-sessions`) ya da bağlı kalan diğer host cihazı yeni bir telefon eşleştirme bileti üretir (§9.3); yeni host oturumu mevcut oyun oturumunu yönetir (oyun oturumu host oturumuna bağlı değildir).
- Host'un gönderdiği eylem yanıtı ulaşmadıysa aynı `request_id` ile yeniden gönderilir (§4.4).

### 4.10 Unutulan oyunun kapanması

12 saat boyunca hiçbir işlem görmeyen açık oyun (oyun ya da oturum satırı değişmemiş, yeni grup katılmamış) kendiliğinden biter; 10 dakikada bir bakılır. Açılmış soru varsa sonuçlar saklanır. Player token'ı bitişten sonra 24 saat sonuç görmek için geçerli kalır (§3.16). Canlı demo bunu beklemez, 3 saatte silinir (§3.3).

---

## 5. Cevap Sızıntısı Koruması

Kural (CLAUDE.md): doğru cevap, host "cevabı aç" demeden `play` ve `display` istemcilerine hiçbir yanıtta, SSE olayında veya log çıktısında gönderilmez. Ek kural (karar K5): **soru metni, pasaj, soru görseli, açıklama ve şık metinleri play'e hiçbir durumda gönderilmez**; play yalnız şık kimliklerini ve harflerini, süreyi ve durumu alır. Soru ve şıklar yalnız display'de okunur. Uygulama yöntemi:

- Play ve display yanıtları **ayrı DTO tipleriyle** üretilir (`dto.PlayState`, `dto.DisplayState`); `models.GameOption`/`models.GameQuestion` (ve içerik modelleri) bu uçlarda asla doğrudan JSON'a çevrilmez. `IsCorrect` alanı modellerde `json:"-"` etiketlidir; admin ve host DTO'ları doğruluğu açık bir alanla taşır. `dto.PlayState`'in soru tipinde metin/görsel alanı **tanımlı değildir** (derleme zamanında korunur).
- DTO üreticileri (`services/projection`) tek yerde, duruma göre alan doldurur. Alan "boş/false" değil **hiç yok**tur (JSON'da anahtar bulunmaz); böylece `is_correct: false` gibi anahtar varlığından çıkarım yapılamaz.
- SSE olayları veri taşımaz (§7); sızıntı yüzeyi yalnızca durum uçlarıdır.

### 5.1 Alan görünürlük tablosu

Gösterim: ✔ = döner, ✘ = anahtar yok, "kendi" = yalnızca isteyen grubunki.

| Alan | Display (`lobby`) | Display (`question_shown`/`answering`/`paused`/`locked`) | Display (`revealed`) | Display (`scoreboard`, `stage_results`, `finished`) | Play (`question_shown`…`locked`) | Play (`revealed`) | Host (her durum) |
|---|---|---|---|---|---|---|---|
| Oturum durumu, `version`, `server_now`, `deadline_at`, `remaining_ms` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Soru sırası (`ordinal`) ve etaptaki toplam soru sayısı | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Geçerli soru metni, metin/pasajı (`passage`) ve görseli (`image_url`) | ✘ | ✔ | ✔ | ✘ | ✘ | ✘ | ✔ |
| Geçerli sorunun videosu (`video`: YouTube kimliği, aralık, `playing`) | ✘ | ✔ | ✔ | ✘ | ✘ | ✘ | ✔ |
| Geçerli sorunun ses durumu (`audio`: aralık, `playing`, `track`; ses adresi yalnız display'de, `audio_url`) | ✘ | ✔ | ✔ | ✘ | ✘ | ✘ | ✔ |
| Ekrandaki ara slayt (`slide`: başlık, görsel, video) | ✘ | ✘ | ✘ | ✘ (yalnız `slide_shown`'da ✔) | ✘ | ✘ | ✔ (+ sıradaki slayt `next_slide`) |
| Şıkların `id` ve harfi (`label`) | ✘ | ✔ | ✔ | ✘ | ✔ (`players_enabled` ise) | ✔ | ✔ |
| Şık metni | ✘ | ✔ | ✔ | ✘ | ✘ | ✘ | ✔ |
| Soru ve şık ses URL'leri (`audio_url`), temanın `sound_*` varlık URL'leri | ✘ (tema sesleri ✔) | ✔ | ✔ | ✘ (tema sesleri ✔) | ✘ | ✘ | ✘ |
| Şıkların `is_correct` / `correct_option_id` | ✘ | ✘ | ✔ | ✘ | ✘ | ✔ | ✔ |
| `explanation` | ✘ | ✘ | ✔ | ✘ | ✘ | ✘ | ✔ |
| Henüz gösterilmemiş soruların herhangi bir alanı (kimlik dahil) | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | Yalnızca sıradaki sorunun önizlemesi (metin + doğru şık) |
| Grup başına "cevapladı mı" | ✘ | ✔ | ✔ | ✘ | ✘ (yalnızca "kendi") | ✘ | ✔ |
| Grup başına seçilen şık | ✘ | ✘ | ✔ | ✘ | "kendi" | "kendi" + doğru/yanlış | ✔ (canlı) |
| Grup başına cevap sırası (`answer_order`) | ✘ | ✘ | ✔ | ✘ | ✘ | ✘ | ✘ (`accepted_at` ile) |
| Cevap kaynağı (`player`/`host`) ve `response_ms` | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✔ |
| Şık başına cevap sayısı | ✘ | ✘ | ✔ | ✘ | ✘ | ✘ | ✔ |
| Toplam puan ve sıralama (puanlar kapalıyken: aşağıdaki not) | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Bu soruda kazanılan puan (grup başına) | ✘ | ✘ | ✔ | ✔ (son soru) | ✘ | "kendi" | ✔ |
| Puan olayı listesi (`reason` dahil) | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✔ |
| `skipped` sorunun doğru cevabı | ✘ | ✘ | — | ✘ | ✘ | — | ✔ |
| `voided` sorunun içeriği | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✔ |
| Grubun telefonu bağlı değil (`offline`, §3.16a) | ✔ | ✔ | ✔ | ✔ | ✘ | ✘ | ✔ |
| Başka telefondan dönüş istekleri (`rejoins`: istek ve grup kimliği) | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✔ |
| Oyun PIN'i ve açık giriş QR adresi (`join.pin`, `join.url`) | ✔ (açık giriş, oyun `open`) | ✔ (açık giriş; köşe kartı) | ✔ (açık giriş) | ✔ (açık giriş) | ✘ | ✘ | ✔ |
| Hazır grupların giriş kodu | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ (yalnızca admin) |
| `host_connected` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Eşit küme `tie: {team_ids, round}` (§6.6) | ✘ | ✔ (eşitlik sorusunda) | ✔ (eşitlik sorusunda) | ✔ (yalnız `stage_results`'ta çözülmemiş eşitlik varken) | ✔ (eşitlik sorusunda) | ✔ (eşitlik sorusunda) | ✔ |
| Eşitlik havuzundaki sorular (kalan sayı dahil) | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | Kalan sayı + yalnız eşitlik varken sıradaki havuz sorusunun önizlemesi |
| `versus` girişleri (metin, görsel) ve eşleşme tablosu (sonuçlanmış eşleşmelerin kazananları dahil) | ✘ | ✔ | ✔ | ✘ | ✘ | ✘ | ✔ |
| `versus` geçerli eşleşme kimliği ve iki girişin kimliği + harfi (A/B) | ✘ | ✔ | ✔ | ✘ | ✔ (`players_enabled` ise) | ✔ | ✔ |
| `versus` grup başına "oy verdi mi" | ✘ | ✔ | ✔ | ✘ | ✘ (yalnızca "kendi") | ✘ | ✔ |
| `versus` taraf başına oy sayısı (geçerli eşleşme) | ✘ | ✘ (`live_tally` açıksa ✔) | ✔ | ✘ | ✘ | ✘ | ✔ (canlı) |
| `versus` grup başına seçilen taraf | ✘ | ✘ | ✔ | ✘ | "kendi" | "kendi" | ✔ (canlı) |
| `versus` geçerli eşleşmenin kazananı, beraberlik | ✘ | ✘ | ✔ | ✘ | ✘ | ✔ (yalnız giriş kimliği) | ✔ |
| Yalnız oylamadan oluşan oyunda şampiyon (`champion`: soru, giriş metni, görsel) | ✘ | ✘ | ✘ | son etabın `stage_results`'ında ve oyun bitince ✔ | ✘ | ✘ | oyun bitince ✔ |
| Oyun özeti (`summary`, §8.12) | ✘ | ✘ | ✘ | yalnız oyun bitince ve yalnız host'un seçtiği bulgu (`final_view`); `hardest` açılmış sorunun metnini, şık dağılımını ve doğru cevabını taşır | ✘ | ✘ (oyun bitince yalnız "kendi" bulguları; soru yalnız sıra numarasıyla) | oyun bitince tamamı |

Notlar:
- **Puanlar kapalı (Büyük final, §6.7):** `session.scores_closed: true` iken display ve play'e hiçbir toplam, sıra, soru puanı (`question_delta`, `my_delta`) ve eşitlik bilgisi gitmez; alanlar yanıtta yoktur. Display grupları numara sırasıyla dizer (diziliş sırayı ele vermez), `revealed`'da kimin bildiği `teams[].correct` ile gelir; play'de `my_answer.correct` kalır, `scoreboard` boştur. Oyun bitince `curtain` ve `race`'te display `teams` boştur, `third`/`second`'da yalnız açılan sıra ve altı gelir. Play birinci açılana dek (`first`) hiçbir sonuç almaz; sonra birinci(ler) `won: true` alır. Host gerçek sıralamayı hep görür. Yarışta gösterilen puanlar kapanıştan önce salonun zaten gördükleridir.
- **Birincilik eşitliği** `stage_results`'ta yalnız host'a gider (`results.tie.final`); display ve play eşit grupları tur başlayınca öğrenir (eşitlik sorusunun `tie` alanı).
- **Şıklar süreyle (`options_with_timer`):** açıkken `question_shown`'da çoktan seçmeli ve doğru/yanlış sorunun şıkları (metin, harf, ses adresi) display'e hiç gönderilmez: `options` boş, `options_hidden: true`. `start_timer` ile gelirler. Play'in harfleri ve host değişmez.
- Ses yalnızca display'de çalar (S25): play ve host hiçbir ses URL'si almaz, ses indirmez; `PlayState` ve `HostState`'te `audio_url` alanı yoktur ve `theme.assets` içinde `sound_*` anahtarları bulunmaz.
- `versus`'ta doğru cevap yoktur ama K5 aynen geçerlidir: giriş metni ve görseli play'e hiçbir durumda gitmez. Taraf sayıları `live_tally` kapalıyken `revealed`'dan önce display ve play yanıtlarında, hata gövdelerinde ve loglarda bulunmaz.
- `versus` alan adları: geçerli eşleşmenin iki girişi `question.options`'ta (`label` A/B), oylar `option_id`, `option_counts` ve `my_answer.option_id`'dedir. `question.versus` display ve host'ta `{match_id, entries[], matches[]}`, play'de `{match_id, winner_entry_id?}`'dir. Beraberlik = `revealed` ve geçerli eşleşmenin kazananı boş.
- "Play" sütunu, `players_enabled = false` iken şık listesi yerine `{"players_disabled": true}` döner; grup yalnızca kendi puanını ve sıralamayı görür.
- Play istemcisi geçerli soru `revealed` olduktan sonra bile önceki sorulara ait ayrıntı almaz; yalnızca geçerli soru.
- Oyun PIN'i bir sır değildir (odadaki herkes görür); display'de gösterilmesi bilinçlidir. Hazır grup kodları ise grup kimliği olduğundan yalnız admin yanıtlarında bulunur.
- Eşit grupların kimliği bir ürün kararıyla display ve play'e açıktır (TIEBREAK.md); sıralamada puanları zaten eşit görünür, cevap bilgisi taşımaz. Eşitlik sorusu bütün diğer alanlarda normal soru gibi bu tabloya tabidir; eşit kümede olmayan grubun play'inde şıklar yine döner, `can_answer = false`'tur.
- En hızlı grup ve en uzun seri ödülü play'e gönderilmez: ekranda açılmadan telefondan öğrenilmesin. Grup kendi ortalama süresini ve serisini görür.
- Host yanıtı her zaman doğru cevabı içerir; host ekranının projeksiyona yansıtılmaması kullanıcı sorumluluğudur ve host arayüzü doğru şıkkı varsayılan olarak perdeli gösterir, dokununca açar (DESIGN.md §5.2).

### 5.2 Diğer sızıntı yüzeyleri

- **Medya:** Şık sesleri doğruluk bilgisi taşımamalıdır; dosya adı `storage_key` rastgeledir ve `original_name` play/display'e hiç dönmez. Ön yükleme yapılmaz: display bir sorunun medya URL'sini yalnızca o soru `question_shown` olduğunda alır; play hiçbir soru medyası URL'si almaz.
- **Keşfet (admin yüzeyi):** liste ve önizleme yanıtı doğru cevap, değer ve açıklama taşımaz; bunlar yalnız ayrı `/answers` ucundan, kullanıcı isteyince gelir. E-posta, bildirenin kimliği (quiz sahibine) ve paylaşılmayan içerik hiçbir yanıtta yoktur. Kurallar ve testler EXPLORE.md "Sızıntı kuralları".
- **Önbellek:** Play/display/host JSON yanıtları `Cache-Control: no-store`.
- **Loglar:** İstek logu yalnızca yöntem, rota şablonu, durum kodu, süre, istek kimliği yazar; gövde yazılmaz. Servis loglarında `correct_option_id`, `is_correct`, şık metni alanları hiçbir seviyede yazılmaz (`slog` için izinli alan listesi; CODING_RULES.md). Host eylem logu yalnızca eylem adı ve sürümü yazar. Bilet, token, oyun PIN'i ve grup kodu loglanmaz.
- **Hata yanıtları:** `already_answered` yalnızca grubun kendi `option_id`'sini döner; doğruluk bilgisi yoktur.
- **Zamanlama yan kanalı:** Cevap kabul yolunda doğru/yanlış dalı yoktur (doğruluk reveal'da hesaplanır), bu yüzden yanıt süresi doğruluğa göre değişmez.
- **Option kimlikleri:** `GameOption` kimlikleri oyun açılışında yeni üretilen v4 rastgele değerlerdir; doğru şık her zaman ilk oluşturulan değildir ve içerik şıkkının kimliği oyuna taşınmaz (geçmiş oyundan ya da stüdyodan çıkarım yapılamaz).

### 5.3 Kabul kriterleri (entegrasyon testleri, `backend/internal/controllers/leak_test.go`)

1. **L1 – Alan izin listesi:** Her play ve display durum ucunun yanıtı, §5.1'deki her durumda üretilir ve JSON anahtar kümesi duruma ve **katılım moduna** (`open`, `teams`) özgü izin listesine (`testdata/leak_allowlist.json`) birebir eşit olmalıdır. İzin listesinde olmayan bir anahtar testi kırar. Kapsanan durumlar: `lobby`, `question_shown`, `answering`, `paused`, `locked`, `revealed`, `scoreboard`, `stage_results`, `finished`, `aborted`; ayrıca `players_enabled=false`. Play izin listesinin soru nesnesi yalnızca `sq_id`, `ordinal`, `total`, `options[].id`, `options[].label`, `can_answer` (ve `revealed`'da `correct_option_id`) anahtarlarını içerir.
2. **L2 – Değer taraması:** `revealed` öncesi her durumda play ve display yanıtlarının ham baytlarında şu dizgeler geçmemelidir: `"is_correct"`, `"correct_option_id"`, `"explanation"`, sorunun `explanation` metninin herhangi bir dildeki değeri. (Doğru şıkkın `id`'si şık listesinde zaten bulunduğu için değer taraması kimlik üzerinden yapılmaz; L1 bunu kapsar.)
3. **L2b – Play içerik taraması:** **Her** durumda (revealed dahil) play yanıtlarının ham baytlarında soru metninin, pasajın, açıklamanın ve her şık metninin herhangi bir dildeki değeri ile soru görseli ve ses `storage_key`'leri geçmemelidir.
4. **L3 – Gelecek sorular:** Etapta 3 soru varken 1. soru `revealed` durumundayken play ve display yanıtlarında 2. ve 3. sorunun `id`'si, metni ve şık `id`'leri geçmemelidir. Aynı şekilde eşitlik havuzu soruları, gösterilene kadar (eşitlik bekleyen `stage_results` dahil) hiçbir play/display yanıtında geçmemelidir.
   **L3b – Eşitlik turu:** eşitlik sorusu `answering` iken eşit kümede olmayan grubun cevabı 409 `not_in_tiebreak` alır ve gövdesi L2 dizgelerini içermez; o grubun PlayState'i `reveal` öncesi doğru cevap taşımaz. L1 izin listesi `tie` anahtarını eşitlik sorusu durumları ve `stage_results` için içerir (`teams` modu).
5. **L4 – Skip:** `skip` edilen soru için sonraki `scoreboard` ve sonraki sorunun `question_shown` durumunda play/display yanıtında o sorunun `correct_option_id`'si ve şık doğruluğu bulunmamalıdır.
6. **L5 – SSE:** Her iki katılım modunda tam akış (lobby → … → finished) boyunca display ve play SSE akışından okunan her olayın `data` alanı yalnızca `{"v": <int>}` ya da `{"v": <int>, "reason": "revoked"}` şemasına uymalıdır.
7. **L6 – Hata yanıtları:** `already_answered`, `answer_window_closed`, `question_not_current`, `not_in_tiebreak` hata gövdeleri L2'deki dizgeleri içermemelidir.
8. **L7 – Log:** Test, `slog` çıktısını belleğe yönlendirir; tam akış boyunca log satırlarında doğru şıkkın metni (herhangi bir dilde), `is_correct` / `correct_option_id` anahtarları, ham bilet/token değerleri, oyun PIN'i ve grup kodları geçmemelidir.
9. **L10 – `versus`:** tam oylama akışında L1 izin listesi `versus` durumları için de birebir eşittir; `live_tally` kapalıyken `revealed` öncesi display ve play yanıtlarında taraf sayısı ve başka grubun seçimi yoktur; play yanıtları hiçbir durumda giriş metni ve görsel `storage_key`'i taşımaz (L2b); geçerli olmayan `match_id`'ye verilen oyun hata gövdesi eşleşme bilgisi taşımaz.
10. **L8 – Yeni uç koruması:** Router üzerinde `/api/v1/play/*` ve `/api/v1/display/*` altında kayıtlı her rotanın (GET durum uçları ile katılım/PIN/bilet uçları dahil) L1 test tablosunda karşılığı olmalıdır; olmayan rota testi kırar (yeni uç eklendiğinde sızıntı kararı zorunlu olur).
11. **L9 – Frontend:** Playwright testi display sayfasının DOM'unda ve ağ yanıtlarında `revealed` öncesi doğru şıkkı işaretleyen hiçbir sınıf/öznitelik (`data-correct`) bulunmadığını; play sayfasının DOM'unda ve ağ yanıtlarında soru ve şık metninin hiçbir durumda bulunmadığını doğrular.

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
	CorrectOptionIDs []uuid.UUID // birden çok doğru olabilir
	CorrectValue     *float64    // değer tahmini; doluysa şıklar yok sayılır
	FirstOpenedAt   *time.Time    // pencere hiç açılmadıysa nil (host modu)
	Teams           []uuid.UUID   // etapta active gruplar
	Answers         []AnswerView  // yalnızca geçerli (voided olmayan) cevaplar
}

type AnswerView struct {
	TeamID     uuid.UUID
	OptionID   *uuid.UUID     // şıklı soruda
	Value      *float64       // değer tahmininde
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

- Cevabı `CorrectOptionIDs` içinde olan her gruba `+QuestionPoints`.
- Değer tahmininde (`CorrectValue` dolu): doğru değere en yakın grup(lar)a `+QuestionPoints` (eşit uzaklıkta hepsine), diğerlerine değişim yok.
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

- Etap N `finalize` edildiğinde, `advance_count` doluysa ilk `advance_count` grup (eşitlik çözümüyle birlikte) N'de `advanced`, kalanlar `eliminated` olur; ilerleyenler N+1'in `StageTeam`'ine `entry = advanced` ile eklenir (zaten varsa — host elle eklemişse — satır korunur, `entry` değişmez).
- `carry_points = true` ise N+1 için **oturum açılırken** (`create_session`) her ilerleyen gruba `ScoreEvent{kind: carry_in, delta: N'deki toplam, idempotency_key: "carry:{N+1 stage_id}:{team}"}` yazılır; toplam 0 ise olay yazılmaz. N+1'in oturumu iptal edilip yeniden açılırsa `carry_in` yeni oturuma tekrar yazılır (anahtar etap bazlı olduğu için çakışır) — bu yüzden anahtar biçimi oturum değil etap bazlıdır ve sıralama sorgusu `carry_in` olaylarını **oturumdan bağımsız**, etap bazında toplar. Kesin formül:

```
toplam(grup, etap) = Σ delta WHERE stage_id = etap AND team_id = grup
                     AND (kind = 'carry_in'
                          OR (kind = 'reversal' AND reverses_event_id → kind = 'carry_in')
                          OR session_id = etabın aborted olmayan son oturumu)
```

- Negatif toplam taşınır (ilk sürüm kuralında negatif oluşamaz, manuel düzeltmeyle oluşabilir).
- `advance_count` boşsa `finalize` sonraki etabın `StageTeam`'ine kimseyi eklemez ve kimsenin durumunu değiştirmez (yalnız `final_rank` yazılır). Sonraki etapta `active` grup sayısı < 2 kalırsa (ör. `advance_count = 1`) `create_session` 409 `not_enough_teams` döner; host bekleyen (`pending`) etabın gruplarını oyunun gruplarından elle tamamlar (`PUT /host/game/stages/:id/teams`, §8.4). Oyun açılışındaki denetim bu durumu önceden uyarmaz (yalnız ilk etabın grup sayısı denetlenir).

### 6.6 Etap sonu sıralama ve eşitlik

Sıralama anahtarları (sırayla):
1. Toplam puan (azalan; eşitlik olayları hariç, §3.14).
2. Bu etapta doğru cevaplanan soru sayısı (azalan) — `revealed` ve `voided` olmayan **normal** sorularda `option_id = correct_option_id` olan geçerli cevaplar (eşitlik soruları sayılmaz).
3. Eşitlik turu puanı (azalan) — oturumdaki eşitlik olaylarının toplamı (§3.14). Yalnız tura katılmış grupların değeri sıfırdan farklı olabilir; tur oynanmadıysa herkes 0'dır ve sıra değişmez.
4. Eşit kalan gruplar aynı sıra numarasını alır (standart sıralama: 1, 2, 2, 4).

Hız (cevap süresi) eşitlik bozucu **değildir**: host kaynaklı cevaplarda süre yoktur ve `both` modunda adaletsiz olur (S08).

İlerleme:
- `advance_count = K` için, sırası ≤ K olan gruplar ilerler, **eğer** K. ve K+1. sıradaki gruplar eşit değilse.
- Kesme noktasında eşitlik varsa (sıra numarası ≤ K olan bir grup ile > K olan bir grup aynı sırada): `stage_results` yanıtı `tie: {rank, team_ids, slots}` döner (`slots` = bu eşit gruptan kaç tanesinin ilerleyeceği). Display "Eşitlik – karar bekleniyor" gösterir.
- Host iki yoldan birini seçer (karar notu `docs/TIEBREAK.md`, S09):
  - **Eşitlik turu:** `start_tiebreak` (§4.3) eşitlik havuzundan (§3.8) bir soru gösterir. Soruyu herkes görür; **yalnız eşit kümedeki gruplar** cevap verir. Normal soru döngüsü işler (`start_timer` … `reveal`); puan olayları eşitlik olayıdır, toplama ve `carry_in`'e girmez, yalnız 3. anahtarı oluşturur. Host `end_stage` ile `stage_results`'a döner, sıralama yeniden hesaplanır. Eşitlik sürerse ya da küme daraldıysa (ör. 3 eşit grup, 1 yer; turdan sonra 2'si hâlâ eşit) host yeni bir tur başlatabilir ya da elle karar verir. Her tur tek sorudur; yeni turu her zaman host başlatır.
  - **Elle karar** (her zaman geri düşüş; havuz yoksa, bittiyse ya da host istemezse): `finalize {tie_resolution: {advancing_team_ids: [...]}}` — tam `slots` adet, eşit gruptan seçilmiş. `GameSession.tie_resolution`'a `{advancing_team_ids, decided_by_host_session, decided_at}` yazılır.
- Etabın oynanmamış sorusunu `reopen_stage` ile göstermek eşitlik çözme yolu **değildir** (tüm gruplar cevap verir, puan toplama ve `carry_points`'e girer); `reopen_stage` yalnız erken bitirmeyi geri alır.
- `stage_results`'ta eşitlik turu soruları sonrasında `void_question`/`rekey` ile normal soru puanları değişirse sıralama yeniden hesaplanır; turun puanı geçerli kalır (E41).
- Eşitlik kesme noktasında değilse (ör. 5. ve 6. eşit, K = 3) karar gerekmez; `final_rank` eşit yazılır.
- `advance_count ≥ aktif grup sayısı` ise herkes ilerler.
- `withdrawn` gruplar sıralamaya ve ilerlemeye katılmaz; `final_rank` NULL kalır.

**Birincilik eşitliği (son etap, S51):** ilk sırayı birden çok grup paylaşıyorsa host'un `results.tie`'ı `{rank: 1, slots: 1, final: true, team_ids}` olur; Büyük final ayarından bağımsızdır. Yalnız oylamadan oluşan oyunda yoktur; oylama ile puanlı sorunun karıştığı oyunda vardır. Host üç yoldan birini seçer:
- **Eşitlik turu:** ara etaptakiyle aynıdır, soru kaldıkça tekrarlanabilir.
- **Ortak birincilik:** `finalize`'da `advancing_team_ids` = eşit grupların tümü; sıralama değişmez.
- **Elle tek birinci:** `advancing_team_ids` = eşit gruplardan biri; seçilen 1., öteki eşitler 2. yazılır.

Kullanıcı kararı (2026-12-25): hiç kimse puan alamadıysa (bütün gruplar 0) birincilik yine sorulur.

Başka sayıda ya da yabancı grup 400 `validation_failed`, karar yoksa 409 `tie_unresolved`. `finish_game` sormaz, eşitler ortak birinci kalır.

### 6.7 Büyük final (S51)

`Game.grand_final` açıksa ve oyun yalnız oylamadan oluşmuyorsa son etap böyle biter. Yeni oturum durumu yoktur.

- **Kapanış:** son etapta kalan puanlı soru sayısı gizlenecek sayıya inince, o soru gösterilirken `scores_closed_at` yazılır. Gizlenecek sayı puanlı soru 10 ve üstündeyse 3, azsa 1'dir. Oylama, slayt ve iptal edilen soru sayılmaz; "sonra sor" denen soru sayılır.
- **Erken bitirme:** puanlar kapanmadan `end_stage` yapılırsa `stage_results`'ta puanlar yine kapalıdır ve kural oynanan sorulara uygulanır. `reopen_stage` ile dönülürse puanlar yeniden görünür; son sorularda zaten kapandıysa kapalı kalır.
- **Adımlar (`final_view`):** `finalize` → `curtain` → `race` → `third` → `second` → `first` → `podium`. Yalnız ileri gidilir, sıradaki adımı sunucu verir (`session.next_final_view`); `podium`'a her adımdan geçilebilir. Hiç grubu olmayan sıra ve kapanıştan önce oynanmış sorusu olmayan yarış atlanır. Aynı sıradakiler birlikte açılır; 4. ve sonrası ilk açılan sırayla listelenir. `finish_game` doğrudan podyuma gider.
- **Puan yarışı (`race`):** taşınan puandan başlar, kapanışta durur. En çok 20 kare, kare başına o anki ilk 8 grup. Her puan olayı yazıldığı andaki sorunun karesine girer; sonradan yapılan düzeltme eski kareyi değiştirmez. `race.started_at` yarışı başlatan geçişin anıdır; display yerini `server_now − started_at` ile bulur, yenilemede kaldığı saniyeden sürer.

---

## 7. Gerçek Zamanlı Katman (SSE)

### 7.1 Seçim: hafif `changed` olayları

Olaylar veri taşımaz; istemci olay alınca kendi rolünün durum ucunu (`GET /…/state`) yeniden çeker. Gerekçe:
- **Sızıntı:** Rol bazlı görünürlük (§5.1) tek yerde, durum ucunun DTO üreticisinde uygulanır. Veri taşıyan olaylar her olay türü × her rol için ikinci bir izdüşüm kodu gerektirir; bu, sızıntı hatası için ikinci bir yüzey açar ve L1 testinin kapsamını ikiye katlar.
- **Toparlama:** Olay kaybı veya sıra karışıklığı veri tutarsızlığına yol açmaz; her çekme tam ve güncel durumu verir.
- **Maliyet kabul edilebilir:** Açık girişte en fazla 100 grup; tipik büyük oyun 100 grup × 1–2 cihaz + display + host ≈ 100–200 istemci. Bir soruda 100 cevap; her cevap yalnız kendi grubunun telefonlarına, birleştirilerek host ve display'e durum çektirir (§7.3). Yerel yük testi (2026-12-16, 100 grup, hepsi aynı anda cevap): cevap p95 108 ms, durum ucu p95 145 ms, hata yok; 20 grupta 18 ms / 32 ms. Gecikme: olay + bir HTTP turu; aynı sunucu içi ağda tipik olarak onlarca milisaniye, geri sayım `deadline_at` ile istemcide çizildiği için gecikmeden etkilenmez.

### 7.2 Uç noktalar

| Uç | Kimlik | Kanal |
|---|---|---|
| `GET /api/v1/host/game/events` | host token | Oyun kanalı; oyun host token'ından türetilir, sorgu parametresi yoktur (açık oturum yoksa da açılır; oturum açılınca `changed` gelir) |
| `GET /api/v1/display/events` | display token | Oyun kanalı |
| `GET /api/v1/play/events` | player token | Oyun kanalı + cihaz kanalı (iptal için) |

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

- `changed`: `v` = olay anındaki `GameSession.rev` (açık oturum yoksa `0`). Oturum dışı oyun değişikliklerinde (açık girişte grup katılımı/çıkarılması, host cihazı bağlanması/kopması, display oturumu açılması) ve tema değişikliklerinde (ör. canlıda tema logosu) de gönderilir; o durumda `v` değişmeyebilir ve istemci yine çeker.
- `revoked`: token iptal edildi (cihaz iptali, grup kodu döndürme, grubun oyundan çıkarılması, display oturumu iptali, host oturumu iptali ya da sınırı, `revoke-all`). İstemci token'ı siler ve giriş ekranına döner. Ardından sunucu akışı kapatır.
- `: ping` yorum satırı 20 sn'de bir.
- **Birleştirme:** Hub, kanal başına olayları 150 ms pencereyle birleştirir (pencere içindeki son `v` gönderilir). Durum geçişleri (`version` artıran değişiklikler) birleştirmeyi beklemeden anında gönderilir; yalnızca cevap değişiklikleri (`rev` artıran ama `version` artırmayan) birleştirilir.
- **Cevabın alıcıları:** bir grubun cevabı ya da oyu kabul edilince, düzeltilince veya silinince `changed` yalnız host'a, display'e ve o grubun telefonlarına gider. Öteki grupların durumu değişmez; onları da uyandırmak 100 grupta her pencerede 100 durum isteği demekti.
- **Katılımın alıcıları:** açık girişte yeni grup katılınca `changed` host'a ve display'e gider; telefonlara yalnız ekranlarında sıralama varken gider (`scoreboard` ya da yarışmacı ekranı kapalıyken soru sırası). Aynı kural §8.10 `scoreboard` satırlarını da belirler (`services.PhoneShowsStandings`).
- **Ortak hesap:** aynı oyunun aynı anda gelen `GET /play/state` istekleri tek hesabı paylaşır; gruba özel alanlar (kendi cevabı, puanı, `can_answer`, özet) her yanıtta ayrıca eklenir. Sonuç saklanmaz: istek, yalnız kendisinden sonra başlayan bir hesabı paylaşır, bu yüzden bayat durum dönmez.

### 7.4 Yeniden bağlanma ve kaçırılan olaylar

- Bağlantı açılır açılmaz sunucu güncel `v` ile bir `changed` gönderir. İstemci her `changed`'de, ayrıca her (yeniden) bağlanmada durumu çeker; bu yüzden `Last-Event-ID` başlığı okunmaz ve olay geçmişi tutulmaz. Kaçırılan olay = bir sonraki çekmede görülen güncel durum.
- İstemci, aldığı `v` mevcut önbellekteki `rev`'den küçük ya da eşitse çekmeyi atlayabilir (TanStack Query `refetch` yine de bağlanmada zorunlu).
- Akış ömrü en fazla 10 dakika; sunucu kapatır, istemci hemen yeniden bağlanır (her bağlanmada token geçerliliği yeniden denetlenir).
- İstemci 45 sn boyunca hiçbir bayt (ping dahil) almazsa bağlantıyı kendisi kapatıp yeniden kurar.
- Yeniden bağlanma gecikmesi: 0,5 sn, sonra 1, 2, 4, 8 sn (üst sınır 8 sn, ±%20 rastgele sapma).
- **Güvenlik ağı:** SSE bağlı değilken (bağlanma denemesi sürüyorken) display ve play durum ucunu 5 sn'de bir çeker.
- **Durum isteği:** art arda gelen olaylarda süren istek iptal edilmez, bitince bir kez daha çekilir. 4 sn yanıtsız kalan istek kesilir; ağ hatası, zaman aşımı ve 5xx kısa aralıkla iki kez yinelenir. Geri sayımın çapası gidiş dönüş süresinin yarısı kadar geriye alınır (yalnız görsel).
- Akış sınırı: tüm API'de en fazla 1000 eşzamanlı akış; son %10'u host ve display'e ayrılır. Oyun başına en fazla 300 yarışmacı akışı (aşılırsa 503 `stream_limit`; ekran 5 sn'lik yoklamayla sürer). Belirteç başına bağlanma hızı 1/sn, patlama 10 (429 `rate_limited`); cihaz/display/host token başına en fazla 3 eşzamanlı akış (4.'sü en eskisini kapatır).

### 7.5 Tek replica kısıtı

- Oda modeli: oyun durumunun eşzamanlılığı veritabanı satır kilidiyle çözülür (host geçişleri oturum satırında `SELECT … FOR UPDATE`, cevap kabulü `FOR SHARE`, §4.4, §4.7); bellekte yalnızca oturum başına zamanlayıcı haritası (§4.5) ve SSE hub'ı vardır. Oturum başına tek sahip goroutine modeli yoktur.
- Hub, zamanlayıcı haritası ve hız sınırlayıcılar bellek içidir. API **tek replica** çalışır (`docker compose`'da `api` servisinde ölçekleme yok; DEPLOY.md).
- Birden çok replica gerekirse: zamanlayıcı için veritabanı tabanlı tembel kontrol (§4.5) zaten yeterlidir; hub için PostgreSQL `LISTEN/NOTIFY` (kanal adı `sorla_game`) ve hız sınırlayıcı için paylaşılan depo gerekir. Bu ilk sürüm kapsamında değildir.

---

## 8. REST API Sözleşmesi

### 8.1 Genel

- Taban yol `/api/v1`. Gövdeler JSON (`Content-Type: application/json`), yüklemeler `multipart/form-data`, indirmeler `.xlsx` ve `.zip`.
- Başarı: `{"success": true, "data": …}`. Hata: `{"success": false, "error": "<kod>"}`. `error` alanı **kararlı, snake_case bir koddur**; frontend `errors.<kod>` çeviri anahtarıyla TR/EN metne çevirir. Beklenmeyen hatalar 500 + `internal_error`; ayrıntı yalnızca loga (`RespondInternal`, istek kimliğiyle). Zarf istisnaları: `/health*` (§8.13) ve başarılı dosya indirmeleri (`.xlsx`, `.zip`; §8.5, §8.12) zarfsızdır.
- Doğrulama hataları 400 + `validation_failed` ya da daha özel bir kod (ör. `missing_default_locale`). Alan bazlı ayrıntı dönmez (karar S10); frontend aynı kuralları istemcide doğrular.
- Her yanıtta `X-Request-ID` başlığı (istemci gönderdiyse ve UUID ise o, değilse yeni).
- Kimlik başlığı: `Authorization: Bearer <token>`. Token türü önekle ayrılır: admin JWT (önek yok, üç parçalı), `shk_` host, `spk_` player, `sdk_` display. Başka rolün token'ı 403 `forbidden` alır (kimlik geçerli, yetki yok); SSE istemcisi 401 ve 403'te yeniden bağlanmaz.
- Gövde sınırı: yükleme uçları hariç 64 KiB; soru içe aktarma ucunda 1 MiB + 64 KiB, quiz yedeği yükleme ucunda 100 MiB + 64 KiB (aşarsa 413 `body_too_large`).
- Ortak kodlar: 401 `unauthorized`, 403 `forbidden`, 404 `not_found`, 409 (aşağıda belirtilen kodlar), 413, 415, 422 `quiz_not_ready`, 429 `rate_limited` (+ `Retry-After`), 503 `stream_limit` / `db_unavailable`, 409 `storage_quota` (hesabın medya kotası doldu; `POST /media`, yedekten yükleme ve Keşfet'ten kopyalama, §9.6), 507 `storage_full` (disk dolu ya da boş alan 2 GB'ın altında, E37).
- Sayfalama: liste uçları `?limit=` (1–200, varsayılan 50) ve `?cursor=` (opak); yanıt `{items, next_cursor}`. Quiz ve oyun içi listeler (sorular, gruplar, etaplar) sayfalanmaz (üst sınırlar küçüktür).

### 8.2 Kimlik (admin)

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| POST | `/auth/login` | — | `{email, password, remember?}` → `{token, expires_at, user}`; `remember: true` cihazı kaydeder ve çerezini yazar (§3.2e). Her giriş tarayıcının önceki hatırlamasını siler | 401 `invalid_credentials` (e-posta yok ve şifre yanlış aynı kod), 423 `account_locked`, 429 |
| POST | `/auth/refresh` | çerez | → `{token, expires_at}`; cihazın süresini uzatır | 401 `unauthorized` (yok, süresi dolmuş, kapatılmış, hesap dondurulmuş: hepsi aynı; çerez silinir), 403 `forbidden` (`Origin` kendi sitemiz değil), 429 |
| POST | `/auth/logout` | çerez | → `{}`; tarayıcının hatırlamasını siler, hatırlanmıyorsa da başarılıdır | 403, 429 |
| POST | `/auth/password-link` | — | `{token, password}` → `{}`; kişi şifresini bağlantıyla belirler (§3.2b), oturum açılmaz | 401 `invalid_ticket` (yok, kullanılmış, yenilenmiş, süresi dolmuş, hesap dondurulmuş: hepsi aynı), 400 `weak_password` (bağlantı tükenmez), 429 |
| GET | `/me` | admin | → `{id, email, name, ui_locale, is_platform_owner, duty, plan, capabilities, overrides, media_bytes}`; `overrides` hesabın geçerli istisnalarıdır (`{capability, value, expires_at, reason}`, verenin kimliği yok); `capabilities` beş yetkinin geçerli değeridir (§3.2c; `explore` ve `share` true/false), sınırsız `open_games` `null` | 401 |
| PUT | `/me/name` | admin | `{name}` → `{}`; hesap adı Keşfet kartında görünür (S60) | 400 `invalid_name` (e-posta biçimindeki ad dahil), 429 |
| GET | `/me/notifications?cursor=&limit=` | admin | → `{items: [{id, kind, data, created_at, read_at}], next_cursor, unread}` (§3.2d) | 400 |
| POST | `/me/notifications/read` | admin | `{up_to_id}` → `{}` | 400 |
| PATCH | `/me` | admin | `{name?, ui_locale?}` → user | 400 |
| PUT | `/me/password` | admin | `{current_password, new_password}` → `{token}` (yeni `tv` ile); hesabın tüm host oturumları da iptal edilir (`revoked`) | 400 `wrong_password`, 400 `weak_password` |
| GET | `/me/sessions` | admin | → `[{id, label, created_at, last_used_at, expires_at, current}]`; yalnız oturumu açık tutulan cihazlar (§3.2e) | 401 |
| POST | `/me/sessions/revoke` | admin | `{id}` → `{}`; tek cihazı kapatır | 404 `not_found` |
| POST | `/me/sessions/revoke-all` | admin | `{current_password}` → `{token}`; `tv` artar, hesabın tüm host ve display oturumları da iptal edilir (`revoked`); şifre değişimiyle aynı hız sınırı | 400 `wrong_password` |

Açık kayıt ve hesap silme ucu yoktur. Hesapları yalnız site sahibi yönetir (§8.2a).

- JWT: HS256, `JWT_SECRET` ≥ 32 bayt (daha kısaysa API başlamaz); claim'ler `sub`, `tv`, `iat`, `exp` (12 saat) ve hatırlanan cihazda `sid` (satırı silinen cihazın JWT'si 401). Üretimde `.env.example`'daki `CHANGE_ME…` değeri de reddedilir. Hatırlanan cihaz `/auth/refresh` ile yeniler; öbürlerinde süre dolunca yeniden giriş.
- Şifre kuralı: 10–128 karakter ve en çok 72 bayt (bcrypt girdi sınırı; sessiz kırpma yok, aşan 400 `weak_password`); yaygın şifre listesi kontrolü yoktur (S11).
- Doğrulama: yalnızca HS256 kabul edilir (`none`/HS384/RS vb. 401); `exp` ve `iat` zorunlu; `tv` DB'deki kullanıcıyla eşleşmeli; silinmiş kullanıcı 401. `JWT_SECRET` tanımlıysa her ortamda ≥ 32 bayt (kısa olan API'yi başlatmaz); boşsa yalnızca geliştirmede süreç başına rastgele sır kullanılır.
- Giriş sınırı: IP başına 20/dk, IP+e-posta başına 10/dk. **Kilit IP+e-posta başınadır:** 15 dk içinde 5 hata → yalnız o IP'ye 15 dk kilit (423 `account_locked`, `Retry-After`); hesap sahibi başka ağdan girer. Bir e-postaya bütün IP'lerden 15 dk içinde 100 hata → hesap 15 dk kilitlenir. Kilit kayıtlı olmayan e-postaya da aynı uygulanır (varlık sızmaz) ve süre boyunca doğru parola da 423 alır. Deneme parola denetiminden önce sayılır, başarılı girişte geri alınır; eşzamanlı istekler eşiği aşamaz. Sayaç bellek içidir (`users.failed_login_count/locked_until` kullanılmaz). `PUT /me/password` dakikada 5.
- Başka rolün belirteci (host/player/display ya da admin JWT) yanlış uçta 403 `forbidden`; belirteçsiz/geçersiz 401 `unauthorized`.

### 8.2a Yönetim paneli (site sahibi, S50)

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/admin/accounts` | owner | → `[{id, name, email, status, created_at, last_login_at, quiz_count, media_bytes, open_game_count, duty, plan, overrides, capabilities}]`; `overrides` yalnız geçerli kayıtlardır: `{capability, value, expires_at, reason, created_at}`; `status` ∈ `active`, `password_pending`, `disabled` | — |
| POST | `/admin/accounts` | owner | `{email, name, current_password}` → `{account_id, url, expires_at}`, 201 | 400 `invalid_email`, `invalid_name`, 409 `email_taken` |
| POST | `/auth/account-request` | — | `{name, email, place, note?, locale}` → `{}`; hesap isteği (§3.2f). E-postanın hesabı ya da bekleyen isteği olsa da yanıt aynıdır | 400 `invalid_email`, `invalid_name`, `validation_failed`, 429 (IP sınırı ya da 200 bekleyen istek) |
| GET | `/admin/account-requests` | owner | → bekleyenler, eskiden yeniye: `[{id, name, email, place, note, locale, created_at, email_taken}]` | — |
| POST | `/admin/account-requests/:id/approve` | owner | `{current_password}` → `{account_id, url, expires_at}`, 201; hesabı açar, isteği siler | 409 `email_taken` (istek kalır), 404 |
| POST | `/admin/account-requests/:id/reject` | owner | gövdesiz → `{}`; isteği siler, şifre istemez | 404 |
| POST | `/feedback` | admin | `{kind, message, page, version, error}` → `{}`; geri bildirim (§3.2g) | 400 `validation_failed`, 429 (hesap sınırı ya da 500 bekleyen mesaj) |
| POST | `/host/feedback` | host | `/feedback` ile aynı gövde; oyunun sahibi adına yazılır | aynı |
| GET | `/admin/feedback` | owner | → bekleyenlerin hepsi (yeniden eskiye), ardından son çözülen 50: `[{id, kind, message, page, version, device, error, account_name, created_at, resolved_at}]` | — |
| POST | `/admin/feedback/:id/resolve` | owner | gövdesiz → `{}`; çözüldü yapar, yazana bildirir | 404 (yok ya da zaten çözülmüş) |
| DELETE | `/admin/feedback/:id` | owner | → `{}`; bildirim göndermeden siler | 404 |
| POST | `/admin/accounts/:id/password-link` | owner | `{current_password}` → `{account_id, url, expires_at}`, 201; eski bağlantı geçersiz olur | 409 `account_frozen` |
| POST | `/admin/accounts/:id/disable` | owner | `{current_password}` → `{}`; stüdyo oturumları düşer, açık oyunlar sürer | 409 `own_account` |
| POST | `/admin/accounts/:id/enable` | owner | `{current_password}` → `{}` | — |
| PATCH | `/admin/accounts/:id` | owner | `{name?, duty?, plan?}` → `{}`; şifre istemez | 400 `validation_failed`, `invalid_name`, 404 |
| PUT | `/admin/accounts/:id/overrides/:capability` | owner | `{value, expires_in_days?, reason?}`; gün (1–365) verilirse süreli, verilmezse kalıcı kayıt (§3.2c); şifre istemez | 400 `validation_failed`, 404 |
| DELETE | `/admin/accounts/:id/overrides/:capability?kind=permanent\|temporary` | owner | seçilen kaydı kaldırır; şifre istemez | 400, 404 |
| GET | `/admin/events` | owner | → son 50 kayıt, yeniden eskiye: `[{id, source, action, detail, actor_name, account_name, account_email, created_at}]` | — |
| GET | `/admin/games` | owner | → açık oyunlar, son işleme göre: `[{id, account_name, started_at, playing, status, stage, stage_count, question, question_count, tiebreak, team_count, last_activity_at, host_connected}]` | — |
| GET | `/admin/status` | owner | → `{version, built_at, disk: {free_bytes, total_bytes}, last_backup: {finished_at, verified, offsite}, last_backup_success_at, backup_stale}`; okunamayan parça `null`. Boş alan 2 GB'ın altındaysa Durum uyarı gösterir (S72); bunu taşıyan alanın adı sunucu işiyle kesinleşir | — |

- **Yetki:** admin JWT + `users.is_platform_owner`. İşaret her istekte kullanıcı satırından okunur, JWT'de rol yoktur. Başka hesap 404 `not_found` alır; belirteçsiz 401; host, play ve display belirteci 403. Moderatör `/admin` uçlarını kullanamaz; onun uçları `/moderation` altındadır (§8.3b).
- Ad, görev, paket ve istisna değişikliklerinin hepsi eski ve yeni değeriyle `platform_events`'e (§3.2a) ve hesabın bildirimlerine (§3.2d) yazılır.
- Hesap açan (isteği onaylamak dahil), bağlantı üreten, donduran ve açan uçlar site sahibinin kendi şifresini ister; ad, görev, paket, istisna ve quiz silme istemez (S64). Şifreli uçlar şifreyi denetler (400 `wrong_password`) ve `PUT /me/password` ile aynı dakikada 5 sayacını kullanır.
- Hedef hesabın durumu hiçbir zaman 401 döndürmez: istemci 401'de kendi oturumunu siler.
- `url` = `<origin>/set-password#t=<kod>`; kod sorguya, loga ve kayda yazılmaz. Sayfa kodu okur okumaz adresten siler ve isteği kimliksiz gönderir: 401 `invalid_ticket` aynı sekmedeki stüdyo oturumunu düşürmez. Kayıttan sonra giriş sayfasına gider; sekmede başka bir hesabın oturumu açıksa (`GET /me` hâlâ geçerli) gitmez, uyarıyla kalır.
- Bu tablodaki yanıtlar hiçbir oyun ya da quiz içeriği taşımaz, yalnız sayılar ve durum. Quiz ve etap adı, soru, sonuç, grup adı ve PIN girmez (izin listesi testi). Panelden oyuna müdahale yoktur. İstisna (S56): site sahibi paylaşılmış ya da kaldırılmış bir quizi tamamen silebilir (§8.3b); hiç paylaşılmamış quize erişemez. Bu quiz işlemlerinin kaydı (`GET /admin/events` `detail`) quizin adını taşır (S70).
- **Canlı oyun:** son işlem, unutulan oyunun kapanmasındaki tanımdır (oyun, oturum, katılan grup). Son 30 dakikada işlem varsa `playing`. `status` en son açılan etabın oturum durumudur, hiç etap başlamadıysa boştur. `team_count` çekilenleri saymaz. `host_connected` hub'dan oyun kimliğiyle okunur (15 sn tolerans, §4.9).
- **Gece yedeği:** `STATUS_DIR` klasöründeki iki dosyadan okunur; `ops/backup.sh daily` başarısızlıkta da yazar (DEPLOY §10). Başarılı = doğrulandı ve sunucu dışına kopyalandı. Son başarı 26 saatten eski ya da hiç yoksa `backup_stale`.

### 8.3 Quiz ve oyun

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/quizzes` | admin | `?q=&limit=&cursor=` (updated_at ↓, id ↓; `q` başlıkta büyük/küçük harf duyarsız arar) → `{items: [{id, title, cover_url, theme_id, theme_count, question_count, incomplete_count, first_question: {theme_id, text, options}, last_played_at, open_game_id, updated_at}], next_cursor, resume}`. `first_question` kapak çizimi içindir, doğru şık taşımaz; `incomplete_count` hazırlık sorunu olan soru sayısıdır. `resume` = `{quiz, question, team_count}`: en son başlatılan açık quiz oyunu (yalnız aramasız ilk sayfada, yoksa `null`; `question` 0 ise lobide) | — |
| POST | `/quizzes` | admin | `{title, description?, content_locales, default_locale, answer_mode?, players_enabled?, options_with_timer?, grand_final?, theme_id?, cover_asset_id?}` → quiz, 201 | 400 `missing_default_locale`, `unsupported_locale`, `validation_failed` (olmayan `theme_id` dahil), 400 `asset_kind_mismatch` |
| GET | `/quizzes/:id` | admin | → quiz (+ `question_count`, `open_game_id`) | 404 |
| PATCH | `/quizzes/:id` | admin | aynı alanlar, kısmi → quiz (+ `missing_default_count`); `description: {}` açıklamayı, `theme_id: null` temayı, `cover_asset_id: null` kapağı temizler | 400 |
| DELETE | `/quizzes/:id` | admin | `{confirm_title}` → `{}`; oyunlarıyla birlikte silinir (§3.19) | 409 `game_open`, 409 `quiz_in_competition` (+ `competitions`), 400 `confirmation_mismatch` |
| GET | `/quizzes/:id/readiness` | admin | → `{ready: bool, problems: [{code, ref_type, ref_id}], warnings: [{code, ref_type, ref_id, locale?}]}`; `ready = problems boş`. `ref_type` ∈ `quiz`, `question`, `option`, `team`. Sorun kodları: `no_questions`, `missing_default_text`. Uyarı kodları: `missing_translation` (+`locale`) | 404 |
| GET | `/quizzes/:id/games` | admin | → `[{id, join_mode, status, started_at, finished_at, team_count, stage_count, winner: {name} \| null}]` (`started_at` azalan, en çok 500) | 404 |
| POST | `/quizzes/:id/games` | admin | `{host_label?, request_id}` → `{game, host_token, host_expires_at}`, 201. Hızlı oyun: her zaman `join_mode = open`, tek etap (§3.3). `join_mode`, `stages` ya da `team_ids` gönderilirse 400 `validation_failed`. Aynı `request_id` ile tekrar 200 + aynı oyun (yeni host oturumu üretilmez; `host_token` yalnızca ilk yanıtta döner, tekrarında `null`) | 409 `game_open` (+ `game_id`), 409 `open_game_limit` (§3.2c), 422 `quiz_not_ready`, 400 `validation_failed` |
| POST | `/demo?lang=` | admin | isteğe bağlı `{quiz_id}` ya da `{competition_id}` → `{game, host_token, host_expires_at, bots:[{team_id, token}]}`, 201; hesabın önceki demosunu silip yenisini açar (§3.3). `quiz_id` hesabın kendi quizi ya da Keşfet'te görünen bir quiz olabilir (S61). Kaynak yoksa hazır demo `lang` dilinde açılır (yoksa ya da desteklenmiyorsa `tr`). `bots` yalnız yarışmada doludur. İdempotent değildir, her istek yeni demo açar | Oyun açmanın hazırlık hataları; başkasının Keşfet'te görünmeyen kaynağı 404 |
| DELETE | `/demo` | admin | → `{}`; hesabın demosunu iz bırakmadan siler, demo yoksa da 200 | — |
| GET | `/games` | admin | → `{open: [...], finished: [...]}` stüdyo anasayfası: hesabın açık oyunları (en çok 20) ve son biten 5 oyunu, quiz ve yarışma birlikte, `started_at` azalan; öğe `{id, quiz_id, competition_id, title, join_mode, status, started_at, finished_at, team_count, stage_count, winner}` (`/quizzes/:id/games` ile aynı) | — |
| GET | `/games/:id` | admin | → `{id, quiz_id, join_mode, status, pin (açık oyunda), title, stages: [{id, position, title, status, advance_count, carry_points, question_count}], team_count, started_at, finished_at, open_session_id}` | 404 |
| POST | `/games/:id/host-sessions` | admin | `{label?}` → `{host_token, expires_at}`, 201; stüdyonun "Host paneline git" eylemi (§4.9) | 404, 409 `game_finished` |
| GET | `/games/:id/host-sessions` | admin | → `[{id, label, origin, created_at, last_seen_at, expires_at, connected}]` (yalnızca geçerli oturumlar) | 404 |
| DELETE | `/games/:id/host-sessions/:hsId` | admin | → `{}` (host akışına `revoked`) | 404 (oturum yok, başka oyunda ya da zaten iptal) |
| POST | `/games/:id/finish` | admin | `{abort_session?}` → game (`open` → `finished`; §3.3) | 409 `session_open`, 409 `invalid_status` |
| POST | `/games/:id/sessions/current/abort` | admin | `{confirm: "ABORT"}` → `{}`; açık oturumu `aborted` yapar (§4.3) | 404 `no_open_session` (açık oturum yoksa; onaydan önce denetlenir), 400 `confirmation_mismatch` (sürüm yarışması `version_conflict` ile en çok 3 kez yeniden denenir) |
| DELETE | `/games/:id` | admin | `{confirm: "DELETE"}` → `{}` (§3.19) | 409 `session_open`, 400 `confirmation_mismatch` |
| GET | `/games/:id/sessions` | admin | → `[{id, stage_id, status, started_at, ended_at, question_count}]` (`started_at` azalan, en çok 500) | 404 |

Stüdyo "Oyna" akışı: `POST /quizzes/:id/games` yanıtındaki `host_token` aynı pencerede host paneline aktarılır (§9.3); admin ayrıca PIN ya da şifre girmez.

### 8.3a Yarışma

Yarışma uçları quiz uçlarının desenini izler (sahiplik, imleçli liste, `{confirm_title}` ile silme). Kurallar §3.3a.

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/competitions` | admin | `?q=&limit=&cursor=` → `{items, next_cursor}`; öğe: `{id, title, cover_url, theme_id, stage_names, stage_count, last_played_at, open_game_id, updated_at}` (`stage_names` sırayla; adı boş etapta quiz başlığı) | — |
| POST | `/competitions` | admin | `{title, description?, content_locales, default_locale, answer_mode?, players_enabled?, options_with_timer?, grand_final?, theme_id?, cover_asset_id?, tiebreak_quiz_id?}` → competition, 201 | 400 `validation_failed`, `missing_default_locale`, `unsupported_locale`, `asset_kind_mismatch` |
| GET / PATCH | `/competitions/:id` | admin | → competition / kısmi güncelleme | 404, 400 |
| DELETE | `/competitions/:id` | admin | `{confirm_title}` → `{}` | 409 `game_open`, 400 `confirmation_mismatch` |
| GET | `/competitions/:id/stages` | admin | → `[competition_stage]` (`position` sırasıyla) | 404 |
| PUT | `/competitions/:id/stages` | admin | `{stages: [{quiz_id, title?, question_count?, advance_count?, carry_points?, answer_mode?, scoring_rule?}]}` (tam liste, sıra = dizi sırası) → stages | 400 `stage_limit`, `advance_without_next_stage`, `validation_failed` (dilim quiz'in kalan sorusunu aşıyor, başka hesabın quiz'i, bilinmeyen kural) |
| GET | `/competitions/:id/readiness` | admin | → `{ready, problems, warnings}`; `ref_type` ∈ `competition`, `stage`, `question`, `option`, `team`. Sorunlar: `no_stages`, `stage_empty`, `not_enough_teams`, `missing_default_text`. Uyarı: `missing_translation` (+`locale`) | 404 |
| GET | `/competitions/:id/games` | admin | → `/quizzes/:id/games` ile aynı şekil | 404 |
| POST | `/competitions/:id/games` | admin | `{team_ids?: [competition_team_id…] (yoksa tüm gruplar, sıra = position), host_label?, request_id}` → `{game, host_token, host_expires_at}`, 201; açılış §3.3; idempotency `/quizzes/:id/games` ile aynı | 409 `game_open` (+ `game_id`), 409 `open_game_limit`, 409 `plan_team_limit` (§3.2c), 422 `competition_not_ready`, 400 `validation_failed` (başka yarışmanın grubu, 2'den az grup), 409 `team_color_taken`, 409 `team_shape_taken` |

### 8.3b Keşfet ve bildirimler (Faz 5.6)

Gövdeler, yanıtlar ve hata kodları `docs/EXPLORE.md` "API" bölümündedir; burada yalnız uç ve yetki özeti vardır.

| Uç | Rol | İş |
|---|---|---|
| `PUT /quizzes/:id/sharing` | admin (sahibi) | Özel / Herkese açık, kategori, kitle |
| `GET /explore/quizzes`, `GET /explore/quizzes/:id`, `GET /explore/quizzes/:id/answers` | admin + `explore` | Liste, cevapsız önizleme, cevaplar |
| `POST /explore/quizzes/:id/copy` | admin + `explore` | Tamamını ya da seçilen soruları kendi hesabına kopyalama; seçili sorularla açılan yeni quize isteğe bağlı `title` |
| `POST /explore/quizzes/:id/reports` | admin + `explore` | Bildirme |
| `GET /moderation/reports`, `POST /moderation/quizzes/:id/dismiss-reports`, `…/remove`, `…/suspend-sharing` | moderator, owner | Bildirimler, kaldırma ve kilit, sahibinin paylaşma yetkisini 7/30 gün kapatma. Moderatör kendi quizinin bildirimlerini kapatamaz (S68) |
| `GET /admin/explore/removed`, `GET /admin/quizzes/:id`, `POST /admin/quizzes/:id/unlock`, `DELETE /admin/quizzes/:id` | owner | Kaldırılanlar, kilitli quizin içeriği, kilidi açma, tamamen silme (`{confirm_title, reason, note?}`; 409 `game_open`, `quiz_in_competition` aynen) |

Keşfet'te görünmeyen quiz (özel, gizli, kaldırılmış, yok) her Keşfet ucunda aynı 404 `not_found`'dur.

### 8.4 Hazır gruplar ve etap grupları

Hazır gruplar (içerik, admin):

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/competitions/:id/teams` | admin | → `[competition_team (+ join_code)]` (`position` sırasıyla) | 404 |
| POST | `/competitions/:id/teams` | admin | `{name, color?, shape?, fill?, logo_asset_id?}` → competition_team (kod üretilir), 201; boş bırakılan `color`/`shape`/`fill` sıradaki boş kimlikle doldurulur (§3.6) | 409 `team_limit` (yarışmada en fazla 40), 409 `team_identity_taken`, 400 `asset_kind_mismatch` |
| GET | `/competitions/:id/teams/import-template.xlsx?lang=` | admin | → tek sayfalı grup şablonu: içerik dili başına bir `Grup adı` sütunu (zarfsız) | 404 |
| POST | `/competitions/:id/teams/import?mode=preview\|commit` | admin | multipart `file` (.xlsx/.csv, en çok 1 MiB) → §8.5'teki rapor (`question_ids` yok). Gruplar sona eklenir; renk, şekil ve kod otomatik. Tek hata varsa hiçbiri yazılmaz. Varsayılan dilde mevcut ya da dosyada tekrarlanan ad hatadır | 422 `import_invalid`; satır kodları §8.5 + `team_name_taken`, `team_limit` |
| PATCH | `/competition-teams/:id` | admin | kısmi (`logo_asset_id: null` logoyu kaldırır) → competition_team; açık oyundaki kopyayı değiştirmez | 409 `team_identity_taken` |
| DELETE | `/competition-teams/:id` | admin | → `{}`; konumlar sıkıştırılır; açık oyundaki kopya etkilenmez (yalnız `competition_team_id` NULL olur, kodla giriş biter) | 404 |
| PUT | `/competitions/:id/teams/order` | admin | `{team_ids}` (tam liste) → competition_teams | 400 `order_mismatch` |
| POST | `/competition-teams/:id/rotate-code` | admin | → `{join_code}`; açık oyundaki kopyanın cihazları iptal (`revoked`) | 404 |

Oyun grupları ve etap grupları (oyun, host; host token'ı yalnızca kendi oyununda geçerlidir, başka oyunun kaynağı 404):

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| POST | `/host/game/teams` | host | `{competition_team_id}` → game_team, 201; yalnız yarışma oyununda, oyun açıldıktan sonra yarışmaya eklenen ya da açılışta seçilmeyen bir hazır grubu oyuna kopyalar ve güncel etabın sonuna ekler (oturum `lobby`, `revealed` ya da `scoreboard` iken; E14) | 400 `validation_failed` (hızlı oyun, başka yarışmanın grubu), 409 `team_already_in_game`, 409 `team_limit`, 409 `stage_team_limit`, 409 `stage_not_editable` |
| DELETE | `/host/game/teams/:teamId` | host | `{reason?}` → `{deleted: bool}`; grubu çıkarır: geçmişi yoksa siler, varsa güncel etapta `withdrawn` yapar; cihazları iptal (§3.6) | 404 |
| POST | `/host/game/teams/remove` | host | `{team_ids: [uuid]}` (1–500) → `{removed: n}`; yalnız açık giriş, seçilen grupları tek işlemde çıkarır; artık oyunda olmayanlar atlanır (§3.6) | 400 `validation_failed` |
| PUT | `/host/game/join` | host | `{closed: bool}` → `{closed}`; yalnız açık giriş, yeni grup katılımını kapatır/açar (§3.6) | 400 `validation_failed`, 409 `game_finished` |
| GET | `/host/game/teams/:teamId/devices` | host | → `[{id, label, last_seen_at}]` | 404 |
| DELETE | `/host/game/teams/:teamId/devices/:deviceId` | host | → `{}` (`revoked`) | 404 |
| GET | `/host/game/stages/:id/teams` | host | → `[stage_team (+ team)]` | 404 |
| PUT | `/host/game/stages/:id/teams` | host | `{team_ids: [...]}` (oyunun grupları; sıra = `position`) → stage_teams. `pending` etapta tam değiştirme (önceki etaptan gelen `entry = advanced` kayıtlar listede kalmalı); açık oturumda (`lobby`, `revealed`, `scoreboard`) yalnızca ekleme (mevcutlar kalır, sırası değişmez, yeniler sona). `withdrawn` kayıtlar dokunulmaz ve listede olamaz | 400 `stage_team_limit` (>20), 400 `validation_failed` (tekrar, başka oyunun grubu), 409 `stage_not_editable`, 409 `team_color_taken`, 409 `team_shape_taken` |
| POST | `/host/game/stages/:id/teams/:teamId/withdraw` | host | `{reason}` (kırpılmış 1–200 karakter) → `{id, stage_id, team_id, position, status, withdrawn_at, withdraw_reason, withdrawn_by}`; gerekçe ve çeken rol kalıcı yazılır (§3.7); zaten çekilmişse ilk kayıt döner (idempotent) | 400 `validation_failed`, 404, 409 `stage_finalized` (etap `completed`) |
| GET | `/scoring-rules` | admin | → `["fixed"]` (yarışma etap düzenleyicisi için) | — |

### 8.5 Soru

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/quizzes/:id/questions` | admin | → `[question (+ options)]` (`position` sırasıyla) | 404 |
| POST | `/quizzes/:id/questions` | admin | `{type?, text, passage?, explanation?, time_limit_sec?, points?, answer_mode?, audio_asset_id?, image_asset_id?, image_layout?, video_url?, video_start_sec?, video_end_sec?, video_autoplay?, audio_start_sec?, audio_end_sec?, audio_manual?, correct_value?, options: [{text, is_correct, audio_asset_id?, audio_start_sec?, audio_end_sec?}], entries?: [{text, image_asset_id?}], shuffle_entries?, live_tally?, after_question_id?}` → question, 201 (`type` varsayılan `multiple_choice`; `time_limit_sec` 20, `versus`'ta 10; `points` 10; `after_question_id` verilirse o sorunun hemen arkasına, yoksa sona eklenir) | 400 `correct_option_required`, 400 `option_count` (2–6), 400 `invalid_entry_count` (`versus`, 2–16), 400 `asset_kind_mismatch`, 400 `invalid_video_url`, 400 `video_with_image`, 409 `question_limit` (quiz başına 200) |
| GET | `/questions/:id` | admin | → question | 404 |
| PUT | `/questions/:id` | admin | POST gövdesiyle tam değiştirme; `options` tam liste (kimliği olan şık güncellenir, olmayan eklenir, listede olmayan silinir) → question | 400 (POST ile aynı), 404 |
| DELETE | `/questions/:id` | admin | → `{}`; konumlar sıkıştırılır | 404 |
| POST | `/quizzes/:id/questions/:questionId/restore` | admin | "Geri al": son 10 dakikada silinen soruyu aynı kimlik, yer, şık, tema ve ara slaytlarıyla geri koyar → questions. Kopya API belleğindedir; yeniden başlatmada düşer | 400 `validation_failed` (medyası/teması bu arada silinmiş), 404 (süresi geçmiş, zaten geri alınmış), `question_limit` |
| PUT | `/quizzes/:id/questions/order` | admin | `{question_ids}` (tam liste; soru şeritlerinin sürükle-bırak sırası) → questions | 400 `order_mismatch` |
| PATCH | `/quizzes/:id/questions` | admin | `{items: [{id, time_limit_sec?, points?, theme_id?: uuid \| null}]}` (1–200 satır) → questions; aralığa uygulama ve geri alma. Gönderilmeyen değer değişmez, `theme_id: null` quiz'in temasına döner; tek transaction, ya hepsi ya hiçbiri | 400 `validation_failed` (bu quiz'in olmayan ya da yinelenen soru, sınır dışı değer, `versus`'ta puan ya da 60 sn üstü süre, görülemeyen tema), 404 |
| POST | `/questions/:id/duplicate` | admin | → question, 201; yeni kimliklerle aslının hemen arkasına | 409 `question_limit` |
| GET | `/quizzes/:id/slides` | admin | → `[slide]` (§3.8a) | 404 |
| POST | `/quizzes/:id/slides` | admin | `{after_question_id, position?, title?, image_asset_id?, video_url?, video_start_sec?, video_end_sec?, video_autoplay?}` → slide, 201 (`position` yoksa grubun sonuna) | 400 `slide_empty`, 400 `invalid_video_url`, 400 `video_with_image`, 400 `asset_kind_mismatch`, 400 `validation_failed` (başka quiz'in sorusu), 409 `slide_limit` |
| PUT | `/slides/:id` | admin | POST gövdesiyle tam değiştirme → slide | 400 (POST ile aynı), 404 |
| DELETE | `/slides/:id` | admin | → `{}` | 404 |

Sorular her zaman düzenlenebilir ve silinebilir; açık ya da geçmiş oyunlar kendi kopyalarını oynatır (§3.8). Soru editörü her alan değişikliğinde değil, açık kayıtla ya da soru değiştirilirken (şerit seçimi) `PUT` gönderir (DESIGN.md §5.4).

**Soru içe aktarma** (Excel `.xlsx` ya da `.csv`, S12).

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| POST | `/quizzes/:id/questions/import?mode=preview\|commit` | admin | `multipart/form-data`, alan `file` (`.xlsx`/`.csv`) → `{valid_count, error_count, errors: [{sheet?, row, column, code}]}`; `commit` başarılıysa 201 + `imported_count`, `question_ids` | 400 `validation_failed` (mode yok/geçersiz), 400 `file_missing`, 413 `file_too_large` (dosya > 1 MiB), 413 `body_too_large` (gövde > 1 MiB + 64 KiB, gövde okunmadan), 415 `unsupported_media_type` (başka uzantı ya da eski `.xls`/parolalı dosya imzası), 404 (quiz yok), 422 `import_invalid` (yalnız `commit`; gövde `{success:false, error, valid_count, error_count, errors}`; hiçbir kayıt yazılmaz) |
| GET | `/quizzes/:id/import-template.xlsx?lang=tr\|en` | admin | zarfsız Excel (`attachment`); `lang` başlık dilidir, yoksa quiz'in varsayılan dili | 404 |

- **Dosya:** biçim içerikten belirlenir (`PK` imzası = Excel). Bellekte ayrıştırılır, diske yazılmaz; en çok 1 MiB, sayfa başına 200 dolu satır ve 40 sütun. Sınırlar satır satır okurken uygulanır ve grup dosyasında da aynıdır; yalnız No dolu satırlarla birlikte en çok 2000 satır okunur. Excel'in açılmış hâli en çok 8 MiB, 400.000 XML öğesi ve 50 sayfadır (aşan → `invalid_xlsx`). CSV: UTF-8 (BOM tolere edilir; geçersiz UTF-8 ya da NUL reddedilir), katı tırnak, ayırıcı `,` ya da `;` başlıktan seçilir. Boş satırlar (yalnız No dolu olanlar dahil) atlanır.
- **Sayfalar:** ana sayfa (`Sorular`/`Questions`; yoksa ilk sayfa) varsayılan dildedir. Diğer dil kendi sayfasındadır (`English`, `Türkçe`) ve `No` ile ana sayfadaki soruya bağlanır; boş `No` satırın sırasıdır. `Nasıl doldurulur` sayfası okunmaz. Adı tanınmayan dolu sayfa hatadır (çeviri sessizce düşmesin). CSV tek sayfadır.
- **Sütunlar** (TR ya da EN başlık; büyük/küçük harf ve parantez içi fark etmez; sıra serbest): No, Soru, Tür (Çoktan seçmeli/Doğru / Yanlış/Değer tahmini; boş = çoktan seçmeli), A–F, Doğru, Süre (sn), Puan, Açıklama, Okuma parçası, Cevaplayan (Gruplar/Sunucu/İkisi). Çeviri sayfasında yalnız No ve metin sütunları vardır. Zorunlu: Soru, Doğru; Tür sütunu yoksa A ve B de. Şıksız türlerde A–F boş olmalıdır; Doğru hücresi doğru/yanlışta `Doğru`/`Yanlış`, tahminde tek sayıdır (`3,5` ya da `3.5`, binlik ayırıcı yok). Eski teknik adlar (`text_<dil>`, `type`, `option1_<dil>`…, `correct`, `time_limit_sec`, `points`, `answer_mode`, `passage_<dil>`, `explanation_<dil>`) kabul edilmeye devam eder. `content_locales` dışındaki dilde dolu hücre `unsupported_locale` olur.
- **Şablon:** quiz'in dil sayısı kadar sayfa + açıklama sayfası; 1–200 numaralı, metin hücreleri metin biçimli (Excel `1/2`'yi tarihe çevirmez), Tür/Doğru/Cevaplayan listeli, süre/puan/uzunluk denetimli.
- **Hücre kuralları** soru oluşturmayla aynıdır (§3.1; tek doğrulama kaynağı `buildQuestion`): soru ≤ 500, pasaj ≤ 600 (satır sonu serbest), şık ≤ 140, açıklama ≤ 1000 rune; soru/şıkta satır sonu ve kontrol karakteri yok; süre 5–3600, puan 1–10000, `answer_mode` `players|host|both` (boş = varsayılan). Şıklar 1'den başlayıp aralıksız dolu olmalı (2–6). Çoktan seçmelide Doğru = şıkkın harfi (`A`–`F`) ya da numarası (`1`–`6`), birden çoksa virgülle; biri geçersizse satır hatalıdır. Medya bu dosyayla bağlanmaz.
- **Hata raporu:** `row` dosyadaki satır numarasıdır (başlık = 1; çok satırlı hücrede kaydın başladığı satır), 0 = dosya düzeyi; `sheet` Excel sayfası (CSV'de yok); `column` dosyadaki başlık (`""` satır düzeyi, `#<sıra>` adı bilinmeyen sütun). Hücre içeriği yanıtta ve logda yer almaz; en çok 100 hata listelenir, `error_count` toplamdır. Hata kodları: `invalid_encoding`, `invalid_csv`, `invalid_xlsx`, `unknown_sheet`, `duplicate_number`, `unmatched_number`, `unknown_question_type`, `versus_not_importable` ("O mu bu mu" dosyadan eklenmez, stüdyoda yazılır), `options_not_used`, `true_false_answer`, `numeric_answer`, `too_many_columns`, `too_many_rows`, `unknown_column`, `duplicate_column`, `missing_column`, `empty_file`, `too_long` (rune sınırı), ayrıca `validation_failed`, `missing_default_locale`, `unsupported_locale`, `option_count`, `correct_option_required`, `question_limit` (quiz'de toplam 200 aşılırsa; `row` 0).
- **Önizleme** DB'ye yazmaz (her zaman 200). **Commit** tek transaction'dır ve quiz satırını kilitler: tek hata varsa hiçbir kayıt yazılmaz. Sorular quiz'in sonuna dosya sırasıyla eklenir; açık oyunu olan quiz'de de izinlidir (oyunu etkilemez, E20).
- **Formül karakteriyle başlayan hücreler** (`=`, `+`, `-`, `@`) olduğu gibi kabul edilir (soru metnidir).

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
| POST | `/themes` | admin | `{name, colors: {background, surface, text, primary, on_primary, accent}, font_family?, style?, assets?: {<kind>: media_id}}` → theme, 201; `stamp` dışındaki stilde `colors` da isteğe bağlıdır (§3.4) | 400 `validation_failed`, 400 `theme_style_invalid`, 400 `theme_locked`, 400 `theme_contrast_too_low` (+ `details`), 400 `asset_kind_mismatch`, 409 `theme_name_taken` |
| GET | `/themes/:id` | admin | → theme | 404 |
| PATCH | `/themes/:id` | admin | `{name?, colors?, font_family?, style?, assets?}` kısmi: gönderilen alan olduğu gibi değişir (`colors` altı anahtarın tamamı, `assets` tam küme; `{}` hepsini kaldırır), gönderilmeyen alan değişmez; güçlü stilde görünüm kilitlidir (§3.4) → theme; bağlı `live` yarışmalara `changed` | aynı + 404 |
| DELETE | `/themes/:id` | admin | → `{}` | 409 `theme_in_use` (gövdede `usage_count`), 404 |

Admin `theme` nesnesi: `{id, name, colors, font_family, style, assets: {<kind>: {media_id, url}}, usage_count (temayı kendisi ya da bir sorusu kullanan quiz ve açık oyunlarla yarışmaların sayısı; her biri bir kez), created_at, updated_at}`. `colors` kayıtta küçük harftir.

Play/display/host istemcileri temayı ayrı uçtan değil, durum yanıtındaki `theme` nesnesinden alır: `{colors, font_family, style, assets: {<kind>: url}}`. `sound_*` anahtarları yalnızca `DisplayState.theme.assets`'te bulunur (§5.1).

### 8.8 Host oturumu, telefon eşleştirme, display bileti

Host oturumunun admin tarafındaki uçları §8.3'tedir (`POST /quizzes/:id/games`, `POST/GET/DELETE /games/:id/host-sessions`). Biletlerin güvenlik modeli §9.3'tedir.

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| DELETE | `/host/sessions/current` | host | → `{}` (bu cihazın host oturumunu kapatır) | — |
| GET | `/host/sessions` | host | → `[{id, label, origin, connected, is_self, last_seen_at}]` (oyunun geçerli host oturumları) | — |
| DELETE | `/host/sessions/:hsId` | host | → `{}`; aynı oyunun başka bir host cihazını ve onun eşleştirdiği telefonları çıkarır (`revoked`); kendini çıkarmak için `current` | 404 |
| POST | `/host/pairing-tickets` | host | → `{ticket, pair_url, expires_at}`, 201 (`pair_url = https://<host>/host/pair#t=<ticket>`; host ekranında QR olarak gösterilir; ömür 2 dk) | 409 `game_finished`, 429 |
| POST | `/host/pair` | — | `{ticket, label?}` → `{host_token, expires_at, game_id}`, 201; bileti tüketir | 401 `invalid_ticket` (yok, süresi dolmuş, kullanılmış, üreten oturum iptal — hepsi aynı kod), 409 `game_finished`, 429 |
| POST | `/host/display-tickets` | host | `{label?}` → `{ticket, display_url, expires_at}`, 201 (`display_url = https://<host>/display#t=<ticket>`; "Bu bilgisayarda aç" bunu `window.open` ile açar, "Başka cihaz için bağlantı oluştur" bağlantı ve QR olarak verir; ömür 5 dk) | 409 `game_finished`, 429 |
| POST | `/display/claim` | — | `{ticket}` → `{display_token, game_id}`, 201; bileti tüketir, `DisplaySession` açar | 401 `invalid_ticket`, 409 `game_finished`, 429 |
| GET | `/host/display-sessions` | host | → `[{id, label, connected, last_seen_at}]` | — |
| DELETE | `/host/display-sessions/:id` | host | → `{}` (`revoked` olayı) | 404 |

### 8.9 Oyun kontrolü (host)

Tüm uçlar host token ister; token'ın oyunu ile istenen kaynağın oyunu eşleşmezse 404 (403 değil; varlık sızdırılmaz).

| Yöntem | Yol | İstek → Yanıt | Hatalar |
|---|---|---|---|
| GET | `/host/game` | → `{game: {id, title, join_mode, status, pin, join_url, default_locale, content_locales, answer_mode}, stages: [{id, title, status, advance_count, carry_points, question_count}], teams: [{id, number, name, color, shape, fill, logo_url?}], open_session_id}` (`number` = ilk etabın `StageTeam.position + 1`, ilk etapta olmayan grupta oluşturulma sırası; metinler `default_locale`'a çözülür; `pin`/`join_url` yalnız açık girişte; `open_session_id` yoksa null; doğru cevap ve grup kodu yok) | — |
| POST | `/host/game/sessions` | `{stage_id, request_id}` → HostState, 201 | 409 `session_open`, 409 `stage_not_pending`, 409 `previous_stage_incomplete`, 409 `not_enough_teams`, 409 `game_finished` |
| GET | `/host/game/state` | → HostState (açık oturum yoksa `{session: null}`; oyun bittiyse son etabın `finished` oturumu ve `summary`) | — |
| POST | `/host/game/:sid/actions/:action` | `{from_version, request_id, ...params}` → `{applied: bool, state: HostState}` | 400 `unknown_action`, 400 `validation_failed`, 409 `invalid_transition`, 409 `version_conflict`, 409 eyleme özgü (§4.3) |
| POST | `/host/game/:sid/answers` | `{sq_id, team_id, option_id, request_id}` → answer, 201 | 409 `already_answered` (+ mevcut `option_id`), 409 `answer_window_closed`, 409 `answer_mode_forbids_host`, 409 `already_revealed` |
| POST | `/host/game/:sid/votes` | `{match_id, team_id, entry_id, request_id}` → vote, 201 (`versus`, §4.7) | 409 `already_voted` (+ mevcut `entry_id`), 409 `match_not_current`, 409 `answer_window_closed`, 409 `answer_mode_forbids_host`, 400 `entry_not_in_match` |
| PUT | `/host/game/:sid/answers/:teamId` | `{sq_id, option_id, reason, request_id}` → answer | 409 `already_revealed`, 409 `question_not_current` |
| DELETE | `/host/game/:sid/answers/:teamId` | `{sq_id, reason}` → `{}` | aynı |
| POST | `/host/game/:sid/score-adjustments` | `{team_id, delta, reason, sq_id?, request_id}` → score_event, 201 | 409 `stage_finalized` |
| POST | `/host/game/:sid/score-events/:eventId/reverse` | `{reason, request_id}` → score_event, 201 | 409 `already_reversed`, 409 `cannot_reverse_reversal`, 409 `stage_finalized` |
| GET | `/host/game/:sid/score-events` | → `[score_event]` (seq sırasıyla) | — |
| POST | `/host/game/finish` | `{results}` (zorunlu) → `{}`; oyunu her durumda bitirir (§4.3 `finish_game`) | 400 `validation_failed`, 409 `no_scored_questions`, 409 `invalid_status` |
| POST | `/host/game/rejoins/:id` | `{approve}` (zorunlu) → `{}`; başka telefondan dönüş isteği (§3.16a) | 404 |
| GET | `/host/game/events` | SSE (§7) | 503 |

Grup ve etap grubu uçları §8.4'tedir.

`HostState` şekli (özet):
```json
{
  "server_now": "2026-…Z",
  "game": { "id", "join_mode", "status", "pin", "join_url", "join_closed" },
  "host_devices": [{ "id", "label", "origin", "connected", "is_self" }],
  "rejoins?": [...] (§3.16a),
  "display_connected": true,
  "session": { "id", "stage_id", "stage_count", "status", "version", "rev", "content_locale", "default_locale", "content_locales": ["tr","en"], "players_enabled", "options_with_timer",
               "grand_final", "grand_final_locked?", "scores_closed", "next_final_view?" (§6.7),
               "deadline_at", "remaining_ms", "host_connected",
               "last_transition": {"action", "at", "actor_type", "host_session_label"} },
  "question": { "sq_id", "game_question_id", "ordinal", "total", "answer_mode", "points", "time_limit_sec",
                "text": {"tr","en"}, "passage": {"tr","en"} | null, "image_url", "explanation",
                "audio?": {"start_sec", "end_sec", "playing", "track?"}, "has_audio?" (sorunun kendi sesi),
                "options": [{"id", "label", "text", "is_correct", "has_audio?"}],
                "correct_option_id", "extension_seconds_used",
                "tiebreak_team_ids": [...] | null },
  "next_question": { "game_question_id", "type", "text", "options": [{"id", "label", "text", "is_correct"}], "correct_option_id" },
  "teams": [{ "id", "number", "name", "color", "shape", "fill", "logo_url", "status", "connected_devices", "offline?",
              "answer": {"option_id", "source", "accepted_at", "response_ms"} | null,
              "total", "question_delta", "rank" }],
  "option_counts": { "<option_id>": 3 },
  "results": { "ranking": [{..., "total", "correct_count", "tiebreak_points", "rank"}], "tie": {"rank", "team_ids", "slots", "final"} | null,
               "tiebreak": {"rounds_played", "questions_left"} | null,
               "questions": [{"text", "correct_count"}] } ,
  "theme": { ... }
}
```
Oyun bitince `session.final_view` ve `summary` (§8.12 özeti, `views` ile) eklenir.
`results.tiebreak` yalnız oyunun eşitlik havuzu varsa doludur (`questions_left` = kullanılmamış havuz sorusu). `stage_results`'ta eşitlik varken ve havuz boş değilken `next_question` sıradaki havuz sorusunu önizler; tur sorusunda `question.tiebreak_team_ids` doludur ve `teams[].answer` yalnız eşit gruplar için anlamlıdır.
Host tüm içerik dillerini ham alır (`text` LocalizedText); display'in hangi dili gösterdiğini `content_locale` belirtir. HostState'te ses URL'si yoktur; host ses indirmez, sesler display'de çalar (S25). `host_devices` ve `display_connected` host arayüzünün "diğer kumanda bağlı" ve "ekran bağlı" göstergeleridir (K4).

### 8.10 Player

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| POST | `/play/pin` | — | `{pin}` → `{game_id, title: {text,locale}, theme}`; açık girişte ad ekranından önce PIN'i doğrular (QR'dan gelen PIN de bu uçtan geçer) | 404 `invalid_pin` (biçimsiz, yok, oyun bitmiş — hepsi aynı yanıt), 409 `join_closed`, 429 |
| POST | `/play/join` | — | Hazır grup: `{code, label?}`; açık giriş: `{pin, team_name}` → `{player_token, team: {id, name, color, shape, fill, logo_url}, game: {id, title}}`, 201 | 404 `invalid_code` (biçimsiz, yok, döndürülmüş kodlar aynı yanıt), 409 `no_open_game` (kodun quiz'inde açık hazır grup oyunu yok), 409 `team_not_in_game` (grup bu oyuna kopyalanmamış), 409 `team_device_limit`; açık girişte 404 `invalid_pin`, 400 `validation_failed` (ad kuralı, §3.6), 409 `team_name_taken`, 409 `game_full`, 409 `game_not_joinable` (§3.6, E44), 409 `join_closed`; 429 |
| POST | `/play/rejoin` | — | `{pin, team_name}` → `{rejoin_token}`, 201; başka telefondan dönüş isteği (§3.16a) | 404 `invalid_pin`, 409 `rejoin_unavailable` (bu adla etkin grup yok), `rejoin_pending` (onay bekleyen istek var), 429 |
| POST | `/play/rejoin/claim` | — | `{rejoin_token}` → bekliyorsa 200 `{pending: true}`, onaylandıysa 201 + `/play/join` yanıtı | 409 `rejoin_denied` (reddedildi ya da süresi doldu), 429 |
| POST | `/play/ping` | player | → `{}`; telefon bağlı (§3.16a) | 401 |
| GET | `/play/state` | player | `?lang=tr|en` → PlayState | 401 |
| POST | `/play/answers` | player | `{sq_id, option_id, request_id}` → `{option_id, accepted_at}`, 201 (idempotent tekrar 200) | §4.7 kodları, 429 |
| POST | `/play/vote` | player | `{match_id, entry_id, request_id}` → `{entry_id, accepted_at}`, 201 (idempotent tekrar 200) | §4.7 kodları, 429 (`/play/answers` ile ortak sınır) |
| DELETE | `/play/session` | player | → `{}` (cihaz iptal; açık girişte grup da çıkar: geçmişi yoksa silinir ve ad serbest kalır, varsa süren etapta `withdrawn` olur; biten oyunda sıralama değişmez) | — |
| GET | `/play/events` | player | SSE | 503 |

Kod girişinde büyük/küçük harf ve boşluk/tire yok sayılır (`ab12-cd34` = `AB12CD34`); karışan karakterler (`0/O`, `1/I/L`) alfabe dışında olduğu için normalleştirmede `O→0`, `I→1`, `L→1` eşlemesi uygulanır (§9.4). PIN girişinde rakam dışı karakterler atılır.

`PlayState` şekli (özet; alan varlığı §5.1'e tabidir; soru ve şık metni hiçbir durumda yoktur):
```json
{
  "server_now", "team": {...}, "session": {"status", "version", "rev", "deadline_at", "remaining_ms", "time_limit_ms" (geçerli sorunun toplam süresi, uzatmalar dahil; soru yoksa null), "host_connected", "players_disabled", "scores_closed?"},
  "game": {"title": {"text","locale"}, "join_mode", "join_closed?"},
  "stage": {"name": {"text","locale"}, "ordinal", "stage_count"},
  "question": {"sq_id", "ordinal", "total",
               "options": [{"id","label"}],
               "can_answer": bool, "correct_option_id"(yalnızca revealed)},
  "my_answer": {"option_id", "accepted_at", "correct"(yalnızca revealed)} | null,
  "my_delta"(yalnızca revealed), "scoreboard": [{"team_id","number","name","color","shape","fill","total","rank"}] (bütün gruplar yalnız sıralama görünen ekranlarda; `lobby`, `slide_shown` ve soru sırasında yalnız kendi satırı, yarışmacı ekranı kapalıyken soru sırasında yine bütün gruplar),
  "tie": {"team_ids", "round"} | null (§5.1; eşitlik sorusunda ve eşitlik bekleyen stage_results'ta),
  "won?": true (§6.7; birinci açılınca yalnız birinciye),
  "available_locales": ["tr","en"], "theme": {...}
}
```
Oyun bitince (son etap `finished`) grubun kendi bulguları eklenir: `summary: {rank, team_count, total, finished_at, correct, questions, avg_ms, longest_streak, hardest: {ordinal, correct} | null}`; `hardest` yalnız grup en zor soruyu bildiyse ve o soruyu herkes bilmediyse doludur (`correct` = bilen grup sayısı).
PlayState'te ses URL'si yoktur (S25). `lang` yalnızca oyun/etap/grup adlarının çözümü içindir; verilmezse oturumun `content_locale`'ı kullanılır. `can_answer` sunucunun o andaki kararıdır (durum + mod + grubun cevabı yok); geri sayım sıfıra inince istemci düğmeleri de kilitler, ama kesin karar POST yanıtındadır.

### 8.11 Display

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| POST | `/display/claim` | — | §8.8 | §8.8 |
| GET | `/display/state` | display | → DisplayState | 401 |
| GET | `/display/events` | display | SSE | 503 |
| DELETE | `/display/session` | display | → `{}` (bu display oturumunu kapatır) | — |

DisplayState, §5.1 Display sütunlarına göre doldurulan, grup-özel alanı olmayan durumdur: geçerli soru (`text`, `passage`, `image_url` çözülmüş metinlerle) ve şıklar (`id`, `label`, `text`, varsa `audio_url`, `audio_start_sec`, `audio_end_sec`; süreyi bekliyorlarsa boş liste ve `options_hidden`), `session.time_limit_ms` (PlayState ile aynı) ve `stage` nesnesi `{name: {text,locale}, ordinal, stage_count, advance_count (null olabilir), carry_in (önceki etap puan taşıyorsa), is_last, tie_pending (yalnızca `stage_results`'ta kesme noktasında eşitlik karar beklerken true)}`; üst düzey `tie: {team_ids, round} | null` (§5.1: eşitlik sorusunda ve eşitlik bekleyen `stage_results`'ta; `round` = oynanmış ya da oynanan tur sayısı, tur yoksa 0). Eşitlik sorusunda `question.ordinal`/`total` normal sayaçtır, display sayaç yerine "Eşitlik turu N" gösterir; açık girişte `join: {pin, url}` (`url = https://<host>/play#p=<PIN>`, lobide QR kartı ve diğer durumlarda köşe kartı için); geçerli soru ve şıkların `audio_url` alanları (§5.1'e göre), `theme.assets` içindeki `sound_*` URL'leri, `teams[].answered` (`answering`/`paused`/`locked`/`revealed`; `question_shown`'da yok), `teams[].option_id`, `teams[].answer_order` (kaçıncı cevap verdi, kabul zamanına göre 1'den) ve `option_counts` (yalnızca `revealed`), `explanation` (yalnızca `revealed`), lobby'de `teams[].connected`. Dil her zaman oturumun `content_locale`'ıdır; arayüz dili de odur (§10.1).

Oyun bitince (son etap `finished`) `final_view` ve podyum dışında ekrandaki bulgu eklenir: `summary` = `hardest`'ta `{question: {text, options: [{label, text, count, correct}], correct_value?, correct, teams, top_wrong}}`, `fastest`'ta `{teams, avg_ms}`, `streak`'te `{teams, length}`. Puan düzeltmesi bulguyu ortadan kaldırdıysa `podium` döner.

Büyük final (§6.7): `session.scores_closed`, `teams[].correct` (yalnız `revealed`), kapalıyken `teams[].total`/`rank` yoktur. `final_view = race` iken `race: {started_at, teams: [{id, name, color, shape, fill}], frames: [{ordinal, bars: [{team_id, total}]}]}`; `ordinal` karenin son sorusudur, başlangıçta 0.

### 8.12 Sonuçlar ve dışa aktarma

| Yöntem | Yol | Rol | Yanıt |
|---|---|---|---|
| GET | `/games/:id/results` | admin | `{stages: [{stage_id, title, status, ranking: [{team_id, name, total, correct_count, tiebreak_points, rank, status}], tie_resolution}]}` |
| GET | `/games/:id/summary` | admin | `{summary: null \| {team_count, correct, possible, hardest, easiest, fastest: {team_id, avg_ms}, streak: {team_ids, length}, teams: [{team_id, name, color, shape, fill, rank, total, correct, questions, avg_ms, longest_streak, knew_hardest, status}], views}, title, theme}` (aşağıda) |
| GET | `/games/:id/results.xlsx?lang=tr\|en` | admin | tek Excel dosyası, dört ya da beş sayfa (aşağıda); `lang` yoksa oyunun varsayılan dili |
| GET | `/quizzes/:id/backup.zip` | admin | quiz yedeği; medya 92 MiB'ı aşarsa 413 `backup_too_large` |
| POST | `/quizzes/restore` | admin | `multipart/form-data`, alan `file` (`.zip`, ≤ 100 MiB) → 201 `{quiz_id, missing_media, missing_theme}`; 422 `backup_invalid`, 422 `backup_version`, 413 `backup_too_large`/`body_too_large`, medya hataları §8.6, 429 `rate_limited` (hesabın başka bir geri yüklemesi sürüyor) |

- `/results` JSON: etabın kesinleşmiş ya da açık en son oturumundan hesaplanır, oturumu yoksa `ranking` boştur; `title` ve `name` çok dillidir, `rank` çekilmişte null'dır.
- **Sonuç kartı** (1080×1080 PNG) tarayıcıda çizilir (`frontend/src/features/share`); sunucuya yüklenmez, bağlantısı yoktur (S22). `title`, `theme` ve grup pulu (`color`, `shape`, `fill`) bunun içindir. Kartta soru metni olmaz, yalnız numarası.
- **Oyun özeti** (`/summary`) her istekte hesaplanır, saklanmaz; son etap tamamlanmadan `null`'dır ve bütün etapları kapsar.
  - `versus_winners`: tamamlanmış her "O mu bu mu" oylaması için `{stage_id, stage_position, ordinal, text, winner}` (`text`, `winner` çok dilli). Oylamalar aşağıdaki hiçbir istatistiğe girmez.
  - Yalnız açılmış normal sorular sayılır: iptal edilmiş/atlanmış soru, eşitlik turu sorusu, `versus`, iptal edilmiş cevap ve iptal edilmiş oturum girmez. "Doğru" kuralı sonuç dosyasıyla aynıdır (değer tahmininde puan alan cevap).
  - Bir soruda **cevap hakkı**, soru kapanırken etapta olan gruptadır: çekilen grubun sonraki, geç katılanın önceki soruları sayılmaz. `possible` ve `questions` bu haklardan toplanır.
  - `hardest`: doğru/hak oranı en düşük soru; eşitlikte ort. süresi uzun olan, sonra geç sorulan. `easiest` bunun tersi. Alanlar: `{stage_id, stage_position, ordinal, text, correct_letters, correct_value, correct, teams, avg_ms, top_wrong: {option, count}}`; `top_wrong` en çok seçilen yanlış şıktır (eşitlikte harfi önce gelen), yoksa `null`.
  - `fastest`: doğru cevaplarının ort. süresi en kısa grup; cevapların yarısından azı telefondan geldiyse `null`. `streak`: en uzun art arda doğru ve ona ulaşan bütün gruplar. Çekilmiş grup ikisine de girmez.
  - `views`: display'de gösterilebilecek bulgular, gösterim sırasıyla: `hardest` (herkes bilmediyse), `fastest` (varsa), `streak` (uzunluk ≥ 2). En yavaş ya da en çok yanılan grup gibi utandıran bulgu yoktur.
  - Grup `rank`'i oyunun genel sırasıdır: daha ileri etaba kalan öndedir, aynı etapta kalanlar o etabın sırasıyla dizilir; çekilmişte `null`. `total` grubun oynadığı son etabın puanıdır. `team_count` çekilmemiş gruplardır.
- **Sonuç dosyası** aynı oturumları kullanır (iptal edilmiş oturumlar ve iptal edilmiş cevaplar yoktur). Sayfalar: **Sıralama** (etap, sıra, grup, puan, doğru, eşitlik puanı, durum) · **Soru analizi** (soru, doğru cevap, cevap veren, doğru, başarı, ort. süre, durum, A–F dağılımı) · **Cevaplar** (grup × soru; `A ✓`, `C ✗`, cevapsız `–`; açılmamış soruda işaret yok) · **Puan hareketleri** (puan olayları günlüğü) · **Oylamalar** (yalnız `versus` oynandıysa: etap, soru, tur, eşleşme, iki giriş, oyları, kazanan, karar türü; `versus` ilk üç sayfada yer almaz). Metinler dize hücresidir, `=` ile başlayan ad formül olmaz; vurgu işaretleri silinir; saatler Europe/Istanbul (§10.4).
- **Quiz yedeği:** `quiz.json` (`format: "sorla-quiz"`, `version: 3`: quiz ayarları, sorular (`versus` girişleri ve görselleri dahil; alanlar isteğe bağlıdır, eski yedekler açılmaya devam eder), slaytlar, medya etiketleri, quiz'in ve soruların tema adları) + `media/<32 hex>.<uzantı>`. Oyunlar, sonuçlar, kodlar, kullanıcı bilgileri ve özgün dosya adları yoktur. Diskte olmayan medya atlanır.
- **Geri yükleme** hep yeni quiz açar ve zip'i güvenilmez sayar: dosya uploads diskine adsız geçici dosya olarak akıtılır (`/tmp` bellektedir), en çok 5000 girdi, zip dizini ≤ 2 MiB, `quiz.json` ≤ 150.000 JSON parçası (aşan → `backup_invalid`), hesap başına aynı anda tek geri yükleme (ikincisi 429), yalnız `quiz.json`'un andığı ve biçimi denetlenmiş yollar okunur, boyut açılan bayttan sayılır, her medya normal yükleme denetiminden geçer (§9.6). Önce içerik doğrulanır; hata olursa quiz ve eklenen medya kalmaz. Aynı içerikli medya (SHA-256) hesapta varsa yeniden kullanılır. Tema adıyla eşleşir; bulunamazsa `missing_theme`.
- İndirmeler zarfsızdır, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`; ad `sorla-<kimliğin ilk 8 hanesi>-<results|backup>.<uzantı>`. Hata zarflı JSON'dur; yedek akışı yarıda kalırsa bağlantı kesilir. Hepsi admin yüzeyidir (doğru şık görünür); play/display/host DTO'larıyla ilgisi yoktur.

### 8.13 Sistem

| Yöntem | Yol | Rol | Yanıt |
|---|---|---|---|
| GET | `/health` | — | 200 `{"status":"ok"}`; veritabanına dokunmaz (canlılık) |
| GET | `/health/ready` | — | 200 `{"status":"ready"}` ya da 503 `{"status":"db_unavailable"}`; `SELECT 1`, 2 sn zaman aşımı. Açılıştaki şema kurulumu (migration) bitmeden de 503 |
| GET | `/health/backup` | — | 200 `{"status":"ok"}` ya da 503 `{"status":"failed"}` (son gece yedeği alınamadı, doğrulanamadı ya da kopyalanamadı) / `{"status":"stale"}` (son başarı 26 saatten eski ya da kayıt yok). Dış izleme okur; başka ayrıntı vermez |
| GET | `/api/v1/version` | — | `{version, commit, built_at}` (build sırasında `-ldflags` ile) |
| POST | `/api/v1/dev/reset-db` | — | Yalnızca `APP_ENV=development` **ve** `ALLOW_DB_RESET=true` iken kayıtlıdır; gövde `{"confirm":"RESET"}`. Üretimde rota hiç kaydedilmez; nginx ayrıca `/api/v1/dev/` yolunu 404 ile keser. |

`/health*` uçları zarf kullanmaz.

---

## 9. Kimlik Doğrulama ve Güvenlik

### 9.1 Uç → kimlik eşlemesi

- Middleware zinciri: `RequireAdmin` (ardından site sahibi uçlarında `RequirePlatformOwner`, bildirim uçlarında `RequireModerator`, Keşfet uçlarında `explore` yetkisi ve görünürlük denetimi), `RequireHost(gameScope)`, `RequirePlayer`, `RequireDisplay`. Her rota grubu tam olarak birini kullanır; kimliksiz uçlar (`/auth/login`, `/auth/password-link`, `/auth/account-request`, `/play/pin`, `/play/join`, `/play/rejoin`, `/play/rejoin/claim`, `/host/pair`, `/display/claim`, sistem uçları) açık `Public()` işareti taşır ve kendi hız sınırına tabidir (§9.5).
- Router testi (`TestEveryRouteDeclaresAuth`): kayıtlı her rota bir kimlik middleware'i ya da açık `Public()` işareti taşımalıdır; yoksa test kırılır.
- Host ve display token'ı yalnızca kendi oyununda geçerlidir; başka oyunun kaynağına erişim 404.
- Player token yalnızca kendi grubu adına cevap verir; istek gövdesinde `team_id` alanı **yoktur** (grup token'dan türetilir).

### 9.2 Şifreler ve JWT

- bcrypt cost 12; karşılaştırma `bcrypt.CompareHashAndPassword`. E-posta yoksa da sahte bir hash ile karşılaştırma yapılır (zamanlama farkıyla kullanıcı sızdırmamak için).
- JWT §8.2. `JWT_SECRET` ortam değişkeninden; commit edilmez. `tv` uyuşmazlığı ve silinmiş kullanıcı 401.
- Admin JWT frontend'de bellekte + `sessionStorage`'da tutulur (S13).
- **Oturumu açık tutma (S73):** cihaz anahtarı (32 bayt `crypto/rand`, `sst_`) yalnız `sorla_studio` çerezindedir: `HttpOnly`, `Secure` (https'te), `SameSite=Strict`, `Path=/api/v1/auth`. Sayfadaki kod onu okuyamaz; `localStorage`'daki `sorla.remembered` yalnız "yenileme denenebilir" işaretidir. Çerez yalnız yeni JWT almaya ve çıkışa yarar, öbür uçlar Bearer ister; bu iki uç `Origin`'i denetler (`SameSite` aynı alan adının öbür alt adlarını durdurmaz). Anahtar yenilemede değişmez: aynı anda yenileyen sekmeler birbirini düşürürdü.
- İstemci 401'de bir kez yeniler ve isteği tekrarlar. Ağ ya da sunucu hatası oturumu kapatmaz. Tarayıcı başka hesabı hatırlıyorsa açık sekme o hesaba geçmez. Play ve display hatırlanan oturumu kullanmaz.

### 9.3 Host oturumu, telefon eşleştirme ve display biletleri

Host PIN'i yoktur (karar S01). Bir oyunun yönetim yetkisi yalnızca admin JWT'sinden doğar ve oradan türetilir:

```
admin JWT ──(Oyna / Host paneline git)──> host token (bilgisayar)
host token ──(Telefonu bağla: host_pair bileti, 2 dk, tek kullanım)──> host token (telefon)
host token ──(Ekranı aç: display bileti, 5 dk, tek kullanım)──> display token (salt okunur)
```

- **Token'lar:** host, player ve display token'ı 32 bayt `crypto/rand`, istemciye önekle base64url (`shk_` host, `spk_` player, `sdk_` display), veritabanında SHA-256 hex. Ham token yalnızca üretim yanıtında bir kez döner.
- **Biletler (`AccessTicket`, §3.17):** 32 bayt `crypto/rand`, `stk_` öneki, veritabanında SHA-256 hex. Bilet yalnız URL'nin `#` parçasında taşınır (sunucu ve nginx loglarına düşmez; Referer'a girmez, `Referrer-Policy: no-referrer` ayrıca korur), tek kullanımlıktır (`used_at` koşullu atomik güncelleme; aynı bileti iki pencere aynı anda sunarsa yalnız biri kazanır), kısa ömürlüdür (display 5 dk, eşleştirme 2 dk) ve değiş tokuş anında üreten host oturumu hâlâ geçerli, oyun `open` olmalıdır. Geçersiz biletin tüm nedenleri aynı yanıtı verir (401 `invalid_ticket`). 256 bit entropi tahmini imkânsız kılar; uçlar yine de IP başına sınırlıdır (§9.5).
- **"Ekranı aç" → "Bu bilgisayarda aç" (karar K4):** host panelindeki düğme tıklama olayında eşzamanlı olarak `window.open('about:blank', 'sorla-display')` ile pencereyi açar (açılır pencere engelleyicisine takılmamak için), ardından `POST /host/display-tickets` yanıtındaki `display_url`'yi bu pencereye `location.replace` ile yükler. Display sayfası açılışta `window.opener = null` yapar, tarayıcının `window.open` ile kopyaladığı `sessionStorage` içindeki `sorla.session.*` anahtarlarından kendi rolü dışındakileri siler (host token'ı display penceresinde kalmaz), bileti `history.replaceState` ile adresten siler ve `POST /display/claim` ile display token'ına çevirir. Kullanıcı pencereyi projeksiyon ekranına sürükleyip tam ekran yapar; anahtar girmez. Pencere engellenirse host paneli bağlantıyı ve "Bağlantıyı kopyala" düğmesini gösterir. Başka bir cihazdaki display için aynı bilet bağlantı/QR olarak verilir.
- **"Telefonu bağla" (karar K4, S30):** host paneli `POST /host/pairing-tickets` ile bilet üretir ve `pair_url`'yi QR olarak gösterir; diyalog açık kaldıkça süresi dolan bilet otomatik yenilenir (eskisi geçersizleşir). Telefon QR'ı tarar, `/host/pair` sayfası `POST /host/pair` ile host token alır ve host paneline geçer. Yeni cihaz bilgisayardaki panelde anında "bağlı kumandalar" listesinde görünür; tanınmayan cihaz tek dokunuşla çıkarılır (`DELETE /host/sessions/:hsId`). Eşleştirme oyun başına 3 host oturumu sınırına tabidir (§3.15).
- **Kalan risk (kabul edildi):** QR'ı 2 dakika içinde fotoğraflayıp ilk taratan kişi host olur. Azaltımlar: tek kullanım (asıl telefon taratınca bilet tükenir; saldırganınki geçersizdir ya da asıl telefon hata alır ve bu görünür), kısa ömür, bilgisayardaki cihaz listesi ve çıkarma düğmesi, QR'ın yalnızca diyalog açıkken çizilmesi. Host ekranının projeksiyona yansıtılmaması zaten kullanıcı sorumluluğudur (§5.1).
- Host token frontend'de `sessionStorage` anahtarı `sorla.session.host`'ta (`{token, gameId}`), display token'ı `sorla.session.display`'de tutulur: sayfa yenilemede oturum korunur, sekme/tarayıcı kapanınca silinir (okul bilgisayarlarında paylaşımlı cihaz riski; karar: sessionStorage). Rol başına tek kayıt vardır. Admin JWT'si bilet ya da host token yerine kullanılamaz (yanlış tür 403).

### 9.4 Grup kodu ve oyun PIN'i

**Hazır grup giriş kodu (`CompetitionTeam.join_code`):**
- Alfabe: Crockford base32 (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`, 32 karakter; `I L O U` yok). 8 karakter → 32⁸ = 2⁴⁰ ≈ 1,1 × 10¹² olasılık. Üretim `crypto/rand` ile, eşit dağılımlı (modulo yanlılığı olmadan). Benzersiz indeks çakışırsa yeniden üretilir.
- Gösterim `ABCD-EFGH`; girişte tire/boşluk atılır, küçük harf büyütülür, `O→0`, `I→1`, `L→1`.
- Düz metin saklanır: admin kodları istediği zaman görüp yazdırabilmelidir; kod yalnızca bir grubun cevap verme yetkisini verir ve döndürülebilir. Kod quiz'e aittir; basılı kart her oyunda yeniden kullanılır. Entropi + deneme sınırı tahmini pratik olarak imkânsız kılar: IP başına 10 dakikada 100 başarısız deneme ile tek IP'den bir kodu tahmin etmek için beklenen süre on binlerce yıldır.
- QR içeriği: `https://sorla.msheker.dev/play#c=<KOD>`.

**Oyun PIN'i (`Game.pin`, yalnız açık giriş):**
- 6 rakam, `100000`–`999999` aralığında `crypto/rand` ile eşit dağılımlı üretilir (baştaki sıfır yok; okunurken karışmaz). Açık oyunlar arasında benzersizdir (kısmi benzersiz indeks; çakışmada yeniden üretilir). Oyun bitince silinir (NULL); PIN bir oyunun ömrüyle sınırlıdır.
- PIN bir sır değil, odadaki herkese gösterilen bir "oda numarası"dır (display lobisi ve köşe kartı, §5.1). Doğru PIN'i bilmek yalnızca o oyuna **yeni bir grup olarak katılmayı** sağlar; mevcut bir grubun adına cevap vermeyi, soru/şık metnini (play'e hiç gitmez, K5) ya da doğru cevabı sağlamaz.
- QR içeriği: `https://sorla.msheker.dev/play#p=<PIN>`; QR'dan gelen PIN de `POST /play/pin` ile doğrulanır.
- **Kaba kuvvet koruması:** `POST /play/pin` ve PIN'li `POST /play/join` aynı başarısızlık sayacını paylaşır. İstek sınırı IP başına (IPv6'da /64) `/play/pin` ve `/play/join` için ayrı kovadır: 300 isteklik ani yük, sonra saniyede 5 (100 grupluk açık oyunda okul ağının tüm cihazları tek IP'den PIN + katılım gönderir; bu kova yalnız sel korumasıdır). 10 dakikada **50 başarısız** PIN denemesi → o IP'ye 2 dk boyunca PIN uçları 429 (`Retry-After`), sonra sayım baştan başlar. Engel kısadır, çünkü tek cihaz bütün okul ağını durdurabilir. Biçimsiz PIN tahmin değildir, sayılmaz. Denetim ve sayma adres başına sıraya girer; eşzamanlı istekler sınırı aşamaz (grup kodunda da). PIN elle yazılır ve okul sınıfı tek NAT IP'sini paylaşır; 30 öğrencinin birer yazım hatası sınıfı kilitlememelidir. Sistem genelinde dakikada 300 başarısız PIN denemesi aşılırsa log'a `warn` yazılır (yalnız sayılar).
- **Maliyet:** tahmin olasılığı deneme başına `açık_oyun_sayısı / 900.000`. Tek IP en çok ≈ 1.500 başarısız deneme/saat yapar; tek açık oyun varken beklenen süre ≈ 600 saat, 10 açık oyunda ≈ 60 saat. Çok IP'li saldırganın başarısı yalnızca istenmeyen bir grup adının lobide belirmesidir: oyun en çok 20 grup alır, host grubu tek dokunuşla çıkarır (§3.6) ve çıkarılan grubun cihazı `revoked` alır.
- **Ad yarışı:** aynı adla iki eşzamanlı katılımı kısmi benzersiz indeks çözer; kaybeden 409 `team_name_taken` alır.

**Ortak:**
- Grup kodu deneme sınırı (`/play/join` kodlu): istek sınırı yukarıdaki `/play/join` kovasıdır; IP başına 10 dakikada 100 **başarısız** deneme → o IP'ye 2 dk boyunca kodlu katılım 429; biçimsiz kod sayılmaz. Sistem genelinde dakikada 500 başarısız deneme aşılırsa log'a `warn` yazılır.
- QR görselleri frontend'de üretilir (kütüphane önerisi §2.1; kesin seçim `search-first` ile).
- Player token: 32 bayt, `spk_` öneki, `localStorage` anahtarı `sorla.session.play` (`{token, gameId, pin?}`; `pin` yalnız açık girişte). Sekme ya da tarayıcı kapanınca oturum sürer; içinde olunan oyunun PIN QR'ı yeniden okutulursa ad sorulmadan aynı gruba dönülür. Hazır modda ayrıca grup kodu/QR ile yeniden girilir. Çıkan ya da başka cihaza geçen oyuncu için E47 ve S34.

### 9.5 Hız sınırlama

Bellek içi token bucket (`internal/middleware/limiter.go`), anahtar türleri: IP, token kimliği, e-posta. İstemci IP'si yalnızca güvenilen vekil (compose ağındaki nginx) üzerinden `X-Forwarded-For`'dan alınır (Gin `SetTrustedProxies` ile nginx alt ağı, `TRUSTED_PROXIES`); diğer durumlarda bağlantı adresi. `APP_ENV=production` iken `TRUSTED_PROXIES` boşsa API reddetmez ama başlangıçta belirgin uyarı loglar (tüm istemciler vekilin IP'siyle görünür, IP başına sınırlar herkesi birlikte vurur; DEPLOY §5). IP anahtarı IPv4'te adresin kendisi, **IPv6'da /64 önekidir** (tek abone bütün bir /64'e sahiptir).

Bellek sınırı: kova ve başarısızlık haritalarının her biri en çok 100.000 anahtar tutar. Dolunca yeni anahtar **reddedilmez** ve kilit devre dışı kalmaz: en az yakın kullanılan anahtar atılır (LRU; başarısızlık haritasında önce engelli olmayan en eski kayıt). Doluluk %90'ı aşınca ya da atma olunca dakikada en çok bir kez `warn` loglanır (yalnızca sayılar; anahtar/IP yazılmaz).

| Uç | Sınır | Aşılınca |
|---|---|---|
| `POST /auth/login` | IP başına 20/dk; IP+e-posta başına 5 hata → o IP'ye 15 dk kilit; e-posta başına toplam 100 hata → hesaba 15 dk kilit | 429 / 423 |
| `POST /auth/refresh`, `POST /auth/logout` | IP başına 60/dk, ortak kova | 429 |
| `POST /host/pair`, `POST /display/claim` | IP başına 10/dk | 429 |
| `POST /auth/password-link` | IP başına 10/dk; geçersiz kod bcrypt'ten önce reddedilir | 429 |
| `POST /auth/account-request` | IP başına 5/saat; toplam 200 bekleyen istek | 429 |
| `POST /feedback`, `POST /host/feedback` | hesap ya da host oturumu başına 10/saat; toplam 500 bekleyen mesaj | 429 |
| `POST /admin/accounts…`, `POST /admin/account-requests/:id/approve` (şifre isteyen uçlar) | `PUT /me/password` ile ortak: hesap başına 5/dk | 429 |
| `POST /host/pairing-tickets`, `POST /host/display-tickets` | Host token başına 10/dk | 429 |
| `POST /play/pin`, `POST /play/join` | §9.4 (PIN ve kod için ayrı başarısızlık sayaçları) | 429 |
| `POST /play/rejoin` | `/play/join` ile aynı kova ve PIN sayacı | 429 |
| `POST /play/answers` | Player token başına 5/sn, 60/dk | 429 |
| Host eylemleri | Host token başına 20/sn | 429 |
| `GET /*/state` | Token başına 20/sn | 429 |
| `POST /media` | Admin başına 30/dk | 429 |
| `POST /explore/quizzes/:id/copy` | Hesap başına 10/dk, aynı anda tek kopya (geri yüklemeyle ortak) | 429 |
| `POST /explore/quizzes/:id/reports` | Hesap başına 10/dk | 429 |
| `PUT /me/name` | Hesap başına 5/dk (her değişiklik silinmeyen kayıt yazar) | 429 |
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
- Görsel sınırları: uzun kenar ≤ 4096, toplam piksel ≤ 16.000.000, kısa kenar ≥ 16, çözme belleği ≤ 128 MB (başlıktan hesaplanır: 16 bit PNG ve kademeli JPEG piksel başına daha çok yer tutar; aşan 400 `image_too_large_dimensions`); yeniden kodlanmış çıktı ≤ 20 MiB (WebP → PNG büyümesi), aşan 413 `file_too_large`. Çözücü paniği 400 `corrupt_file`'dır.
- Dosya adı `crypto/rand` ile üretilen 32 hex + imzadan türetilen uzantı (`jpg`, `png`, `mp3`, `ogg`, `wav`, `m4a`, `woff2`; WebP PNG'ye dönüştüğü için `webp` yazılmaz); kullanıcı dosya adı yolda hiç kullanılmaz (yol gezinmesi imkânsız). Orijinal ad son yol bileşenine indirgenir, kontrol/biçim karakterleri (NUL, CR/LF, yön geçersiz kılma) ve geçersiz UTF-8 atılır, 120 rune'a kısaltılır (boşsa `upload`). Yazma: önce aynı dizinde `.tmp-*` geçici dosya, `fsync`, sonra `rename`; her hata yolunda geçici dosya silinir, kayıt yazılamazsa son dosya da silinir. Anahtar `^[0-9a-f]{32}\.(uzantı)$` dışında reddedilir, alt dizin sembolik bağsa yazılmaz, kök `EvalSymlinks` ile sabitlenir. İzinler: dosya 0640, dizin 0750 (nginx grup üzerinden okur; DEPLOY §6 `user: 65532:101`).
- **Az boş disk (S72):** uploads diskindeki boş alan 2 GB'ın altındaysa yeni medya dosyası yazan işler (`POST /media`, yedekten yükleme, Keşfet'ten kopyalama) 507 `storage_full` alır ve iz bırakmaz. Dosya yazmayan işler (oyunlar, metin düzenleme) sürer. Boş alan ölçülemezse engellenmez.
- Hesap kotası: hesabın `media_assets.size_bytes` toplamı geçerli `media_quota_mb` değerini (§3.2c; istisna yoksa site varsayılanı, o da ayarlanmamışsa `MEDIA_QUOTA_MB`, 500 MiB) aşamaz; aşan dosya 409 `storage_quota` alır ve diske bırakılmaz. Denetim hesap satırı kilitliyken yapılır (eşzamanlı yüklemeler sınırı aşamaz), saklanan (yeniden kodlanmış) boyut sayılır. Yedekten yükleme aynı yoldan geçer; sığmayan yedek bütünüyle geri alınır; Keşfet'ten kopyalama da aynıdır ve kopyalayanın kotasından düşer. Kotası küçülen hesabın dosyaları silinmez. Sistem medyası sayılmaz.
- Multipart okuma `http.MaxBytesReader` ile 12 MiB + 64 KiB sınırlı; aşan istek gövdesi okunmadan 413.
- Aynı anda çözülen görsel sayısı semaforla sınırlıdır (bellek koruması): varsayılan **1**, `MEDIA_DECODE_CONCURRENCY` ile 1–8 ayarlanır (görsel başına ≤ 128 MB; 256 MiB'lık API'de 1'de kalmalıdır). Medya yükleme, geri yükleme ve soru/grup içe aktarma da gövdeyi belleğe almadan önce aynı sayıda ortak yuvadan birini bekler.
- `/uploads` volume'ü nginx tarafından `X-Content-Type-Options: nosniff`, uzantıya göre sabit `Content-Type` ve `Content-Security-Policy: default-src 'none'; sandbox` başlıklarıyla sunulur; `autoindex off`.

### 9.7 Aynı origin ve CORS

- Üretimde frontend ve API aynı origin'dir (`https://sorla.msheker.dev`, nginx `/api` vekilliği). API CORS başlığı **göndermez**; çapraz origin istekleri tarayıcı engeller.
- Geliştirmede Vite proxy'si `/api` ve `/uploads`'u API'ye iletir; yine aynı origin. CORS middleware'i yoktur.

### 9.8 Güvenlik başlıkları (nginx, tüm HTML ve API yanıtları)

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self';
  object-src 'none'; base-uri 'self'; frame-src 'self' https://www.youtube-nocookie.com; frame-ancestors 'none';
  form-action 'self'
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
Cross-Origin-Opener-Policy: same-origin
```

İstisna: `/theme-scene` (stüdyodaki tema tanıtımının sahnesi), `/display` ve `/host/<oyun>` (canlı demo, S52) `frame-ancestors 'self'` taşır; yalnız kendi kökenimiz çerçeveleyebilir. `/theme-scene` örnek veri çizer; oturum, form ve API isteği içermez, mesajı yalnız kendi kökenindeki üst pencereden alır. Çerçevedeki display, sekmenin host ve yönetici oturumunu silmez (depo ortaktır); çerçevedeki host'ta stüdyoya dönüş, çıkış, telefon eşleştirme ve "Ekranı aç" yoktur.
`style-src 'unsafe-inline'` motion kütüphanesinin satır içi stil yazması ve tema renklerinin CSS değişkeni olarak satır içi atanması içindir. Harici yazı tipi/CDN yoktur; yazı tipleri self-host edilir. Tek dış çerçeve soru videosudur: yalnız display'de, `www.youtube-nocookie.com` gömmesi (betik yüklenmez, oynat/durdur `postMessage` ile); çerçeve `referrerpolicy="strict-origin-when-cross-origin"` taşır (sayfanın `no-referrer` ilkesi YouTube oynatıcısını bozar) ve `sandbox="allow-scripts allow-same-origin allow-presentation"` ile açılır. Video internet bağlantısı gerektirir.

### 9.9 Gizli bilgiler

`.env`, `JWT_SECRET`, `SEED_ADMIN_PASSWORD` ve veritabanı şifresi commit edilmez. Gerekli ortam değişkenleri ve örnek değerler `backend/.env.example`'da (değerler sahte). Bu şartnamenin adlandırdığı değişkenler: `JWT_SECRET` (§8.2), `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (§3.2), `ANSWER_GRACE_MS` (§4.5), `APP_ENV`, `ALLOW_DB_RESET` (§8.13), `LOG_FORMAT`, `LOG_LEVEL`, `TEST_DATABASE_URL` (ayrıntı CODING_RULES.md), `TRUSTED_PROXIES` (§9.5). Açık kayıt, kayıt bayrağı ve yapılandırılabilir JWT ömrü yoktur (JWT 12 saat sabit); oyun PIN'i ve bilet sınırları sabittir (§9.4, §3.17).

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

- Model §3.1. Stüdyoda her `LocalizedText` alanı quiz'in `content_locales` sırasıyla sekmeli düzenlenir; varsayılan dil sekmesi zorunlu işaretlidir; eksik çeviriler readiness'ta uyarı (hata değil) olarak listelenir.
- Play istemcisi `?lang=` ile oyun/etap/grup adlarının dilini seçebilir (soru içeriği play'e gitmez, §5; yalnızca `content_locales` içinden; değilse yok sayılır ve oturum dili kullanılır). Varsayılan: arayüz dili `content_locales` içindeyse o, değilse oturum dili.
- Ses dosyaları dile bağlı değildir (S17).

### 10.4 Tarih ve sayı biçimi

- Sunucu tüm zamanları UTC RFC 3339 (ms) yazar. İstemci `Intl.DateTimeFormat(aktifDil, {timeZone: tarayıcı saat dilimi})` ile gösterir.
- Sayılar `Intl.NumberFormat(aktifDil)` (TR: `1.250`, EN: `1,250`). Puanlar tamsayıdır.
- Geri sayım saniye cinsinden tamsayı (yukarı yuvarlanmış; 0,2 sn kaldıysa `1`); son 5 saniyede ondalık gösterimi yoktur.
- Sonuç dosyasında zaman `YYYY-MM-DD HH:MM:SS` biçiminde **Europe/Istanbul** saatiyle yazılır (dışa aktarmayı okuyacak kişi Türkiye'dedir varsayımı; S18).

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
| E8 | İki host cihazı (bilgisayar + telefon) aynı anda farklı eylem (biri `reveal`, biri `skip`) | İlk commit eden uygular; diğeri `from_version` eskidiği için 409 `version_conflict`. Aynı eylem ise ikincisi 200 `applied: false`. Her iki durumda host arayüzü hata ekranı değil "Zaten yapıldı / başka cihazdan değişti" bilgi notu gösterir ve durumu yeniler (§4.4). |
| E9 | Host bağlantısı kopuyor | §4.9: durum korunur, süre biterse kilitlenir, 15 sn sonra display "Sunucu bağlantısı bekleniyor" gösterir. |
| E10 | Display bağlantısı kopuyor | Display yeniden bağlanır ve tam durumu çeker; ses efektleri (ör. reveal sesi) yeniden bağlanmada **çalınmaz** (yalnızca canlı geçişte çalınır; istemci son çaldığı `version`'ı tutar). |
| E11 | Player telefonu kilitleniyor / sekme arka plana gidiyor | Görünür olunca (`visibilitychange`) SSE yeniden kurulur ve durum çekilir; pencere hâlâ açıksa cevap verilebilir. |
| E12 | API süre işlerken yeniden başlıyor | Başlangıç taraması (§4.5). Kesinti süresince gelen cevaplar bağlantı hatası alır; istemci aynı `request_id` ile yeniden dener, kabul edilip edilmeyeceği `received_at`'e göre belirlenir (yeniden deneme anı = yeni `received_at`). |
| E13 | Veritabanı kısa süre erişilemez | Tüm uçlar 503 `db_unavailable`; zamanlayıcı kapanışı başarısız olursa 1 sn sonra yeniden dener; tembel kontrol de kapatır. |
| E14 | Oyun sırasında yeni grup eklemek | Yalnızca oturum `lobby`, `revealed` ya da `scoreboard`'dayken: hazır modda host `POST /host/game/teams` ya da `PUT /host/game/stages/:id/teams` (ekleme yönü); açık girişte oyuncu kendisi katılır (E44). Yeni grup 0 puanla başlar (taşıma yok); kaçırdığı sorular için puan yoktur. Host gerekirse `manual` puan verir. Etap grup sınırı (hazır modda 40, açık girişte 100) geçerli. |
| E15 | Oyun sırasında grubu çıkarmak | Host `DELETE /host/game/teams/:teamId` ya da `withdraw`. Geçmişi olan grubun satırı silinmez; puan olayları kalır ama sıralamaya ve ilerlemeye girmez. Grubun cihazlarının cevap verme yetkisi biter (`revoked`; çekilmiş grupta 403 `team_not_in_stage`); play ekranı "Grubunuz oyundan çıkarıldı" gösterir. `answering` sırasında çekilirse o sorudaki cevabı da puanlanmaz. Geri alma: yok (karar S19). |
| E16 | Etapta aktif grup 2'nin altına düşüyor | Oyun devam eder (tek grupla da oynanabilir); host arayüzü uyarı gösterir. Oturum açarken ≥ 2 şartı aranır. |
| E17 | Hiç cevap gelmeden reveal | Normal; puan olayı yazılmaz. |
| E18 | Hiçbir grup doğru bilmedi / herkes doğru bildi | Normal; `fixed` kuralında sırasıyla 0 olay / N olay. |
| E19 | Oyun sürerken admin quiz'deki soruyu stüdyoda düzenliyor ya da siliyor | İzinli. Açık oyun açılıştaki kopyayı (`GameQuestion`) oynatır; değişiklik yalnızca sonraki oyunlarda geçerlidir. Stüdyo, açık oyunu olan quiz'de "Değişiklikler açık oyunu etkilemez" notu gösterir. |
| E20 | Admin açık oyunu olan quiz'e yeni soru ekliyor | İzinli; yalnız sonraki oyunlara girer. Açık oyuna soru eklemek yoktur. |
| E21 | Host oyundaki bir sorunun metninde hata fark ediyor | Oyun kopyası düzenlenemez. Host soruyu `skip` eder ya da cevap açıldıysa `void_question`/`rekey` ile puan etkisini düzeltir; admin quiz'deki aslını sonraki oyunlar için düzeltir. |
| E22 | Canlıda tema değişiyor | Oyunun ya da bir sorusunun `theme_id`'sindeki tema kaydı düzenlenirse durum yanıtının `theme` nesnesi değişir; `changed` gönderilir; ekranlar yeni temayı uygular. Quiz'in başka bir temaya geçirilmesi açık oyunu etkilemez (§3.4). Kontrast kuralı yine geçerli. |
| E23 | Bir medya dosyası (soru sesi) diskte yok | Durum yanıtı URL'yi yine döner; display yükleme hatasında sesi atlar ve konsola uyarı yazar; oyun durmaz. Host ses indirmediği ve display'den host'a geri kanal olmadığı için host ekranı bu hatayı göremez. |
| E24 | Display'de ses otomatik oynatma tarayıcı tarafından engelleniyor | Display ilk açılışta tam ekran "Başlat" katmanı gösterir; kullanıcı etkileşimiyle ses kilidi açılır. Engel sürerse sessiz devam eder ve köşede "Ses kapalı" gösterir. |
| E25 | Grup kodu sızdı / yanlış kişiye verildi | Admin hazır grupta `rotate-code`: açık oyundaki kopyanın cihazları anında `revoked` alır; yeni kart dağıtılır. Oyun sırasında yapılırsa o grup yeni kodla yeniden katılana kadar cevap veremez. |
| E26 | Grup fazladan cihazla katılmaya çalışıyor | Hazır modda 6. cihaz 409 `team_device_limit`; açık girişte aynı adla ikinci cihaz 409 `team_name_taken` (grup başına tek cihaz). Host panelinde cihaz listesi ve "çıkar" düğmesi vardır. |
| E27 | Host cihazı kayboldu ya da bozuldu | Bağlı kalan diğer host cihazı devam eder ve kaybolan cihazı çıkarır; hiç host kalmadıysa admin stüdyoda "Host paneline git" ile yeni host oturumu açar (§4.9). Oyun oturumu etkilenmez. |
| E28 | Telefon eşleştirme QR'ı yetkisiz biri tarafından taratıldı | Bilet tek kullanımlıktır; yetkisiz cihaz bilgisayardaki host panelinin "bağlı kumandalar" listesinde görünür ve tek dokunuşla çıkarılır (`revoked`). Gerekirse admin tüm host oturumlarını kapatır (§9.3). |
| E29 | Aynı anda ikinci etabın oturumu açılmak isteniyor | 409 `session_open` (oyunda açık oturum varken). |
| E30 | Önceki etap kesinleşmeden sonraki etap başlatılıyor | 409 `previous_stage_incomplete`. |
| E31 | Etap kesme noktasında eşitlik | §6.6; `finalize` karar olmadan 409 `tie_unresolved`. |
| E32 | Oturum iptal edilip etap yeniden oynanıyor | Yeni oturum; eski oturumun olayları sıralamaya girmez; `SessionQuestion`'lar yeni oturumda yeniden oluşur (aynı `GameQuestion` kopyaları). `carry_in` olayları etap bazlıdır, yeniden yazılmaz. |
| E33 | Soru metni oturum dilinde eksik | §3.1 geri dönüş: varsayılan dil. Host panelinde soru kartında "Bu dilde çeviri yok" rozeti. Oyun açılışındaki hazırlık listesi (`readiness`) bunu uyarı olarak önceden gösterir. |
| E34 | Admin oyun sürerken quiz'in `content_locales`'ını değiştiriyor | İzinli; oyun açılıştaki dil ayarlarının kopyasıyla devam eder (§3.3). |
| E35 | İstemci saati yanlış (dakikalarca ileri/geri) | Geri sayım `server_now` ofsetiyle çizildiği için doğru görünür; karar zaten sunucuda. |
| E36 | Çok uzun süre `paused` kalan oturum | 12 saat işlem görmeyen oyun kendiliğinden biter, açılmış soru varsa sonuçları saklanır (§4.10). |
| E37 | Yükleme sırasında disk dolu ya da boş alan 2 GB'ın altında | Boş alan 2 GB'ın altındaysa 507 `storage_full` (S72). Yazarken dolarsa: geçici dosya yazımı hata verir → disk dolu/kota (`ENOSPC`/`EDQUOT`) 507 `storage_full`, diğer yazma hataları 500 `internal_error`; geçici dosya silinir, kayıt açılmaz. `/health/ready` disk durumunu denetlemez (S20). |
| E38 | Kullanıcı medyayı silmeye çalışıyor ama soru kullanıyor | 409 `media_in_use` + `usage_count`. |
| E39 | Display bağlantısı (bilet) yanlışlıkla paylaşıldı | Bilet tek kullanımlık ve 5 dk ömürlüdür; kullanılmışsa işe yaramaz. Display yalnızca herkese açık görünümü verir (doğru cevap reveal'dan önce yok); risk düşük. Host display oturumunu iptal eder → `revoked`. |
| E40 | Bir soru `skip` edildikten sonra yeniden gösteriliyor | Aynı `SessionQuestion` satırı `shown`'a döner, `ordinal` değişmez; önceki iptal edilmiş cevaplar geçersiz kalır, gruplar yeniden cevap verir. |
| E41 | Rekey/void, etap `stage_results` iken yapılıyor | İzinli; sıralama ve eşitlik yeniden hesaplanır, varsa `tie_resolution` geçersizleşir ve temizlenir. | Oturumda eşitlik turu sorusu varsa turun puanı geçerli kalır; yeni eşit küme oluşursa host yeni tur başlatır ya da elle karar verir.
| E42 | Son soru reveal edilmeden `end_stage` | 409 `invalid_transition` (yalnızca `revealed`/`scoreboard`'dan). Host önce `skip` ya da `reveal` yapar. |
| E43 | Etapta hiç soru oynanmadan bitirme | 409 `no_scored_questions`; host "Oyunu bitir" → "Sonuçsuz kapat" ile çıkar. |
| E44 | Açık girişte oyun başladıktan sonra katılım | Oturum `lobby`, `question_shown`, `answering`, `paused`, `locked`, `revealed` ya da `scoreboard` iken izinli: grup etabın sonuna 0 puanla eklenir, geçerli soruya pencere açıksa cevap verebilir (karar S33). `stage_results`, `finished`, `aborted`, açık oturum yokken ya da oyun bitmişse 409 `game_not_joinable`; host katılımı kapattıysa 409 `join_closed` (§3.6). |
| E45 | Açık girişte 101. grup katılmaya çalışıyor | 409 `game_full`; host bir grubu çıkarırsa yer açılır. |
| E46 | Açık girişte uygunsuz grup adı | Küfür filtresi yoktur; host grubu lobide ya da oyunda çıkarır (§3.6). Geçmişi yoksa ad serbest kalır; oyuncu başka adla yeniden girebilir (karar S28). |
| E47 | Açık girişte oyuncunun sekmesi kapandı ya da oyuncu "Oyundan çık"a bastı | Sekme kapandıysa ya da bağlantı koptuysa aynı telefon aynı gruptan, aynı puanla sürer (token `localStorage`'da). Çıkışta grup sıralamadan düşer ve ona dönülemez; aynı ad 409 `team_name_taken`, oyuncu yeni adla 0 puandan girer (geçmişi yoksa grup silinir, ad serbest kalır). Hazır grupta çıkış yalnız cihazı iptal eder; kodla aynı gruba, aynı puanla dönülür. Etap sonucunda çıkış düğmesi yoktur. Başka telefondan dönüş §3.16a. |
| E48 | "Ekranı aç" penceresi açılır pencere engelleyicisine takıldı | Host paneli display bağlantısını ve "Bağlantıyı kopyala" düğmesini gösterir; kullanıcı bağlantıyı elle açar (bilet 5 dk geçerli, §9.3). |
| E49 | Aynı quiz için ikinci oyun açılmak isteniyor | 409 `game_open` + açık oyunun `game_id`'si; stüdyo "Açık oyuna dön" ya da "Açık oyunu bitir" seçeneklerini sunar (karar S35). |
| E50 | Oyun açılırken quiz eş zamanlı düzenleniyor | Açılış quiz satırını kilitlediği için ya düzenlemeden önceki ya sonraki tutarlı içerik kopyalanır; yarım kopya oluşmaz (§3.3). |
| E51 | Eşitlik var, oyunun eşitlik havuzu yok ya da bitti | `start_tiebreak` 409 `no_tiebreak_questions`; host elle karar verir (`finalize {tie_resolution}`). |
| E52 | Eşitlik turunda eşit kümede olmayan grup cevap gönderiyor ya da host onun için cevap giriyor | 409 `not_in_tiebreak`; play bu grupta "Bu turda izliyorsunuz" gösterir. |
| E53 | Eşitlik turu sorusunda tüm eşit gruplar yine eşit kaldı | `end_stage` sonrası eşitlik sürer; host yeni tur başlatır ya da elle karar verir. |
| E54 | Eşitlik turundan sonra `reopen_stage` | 409 `tiebreak_started`; tur sorusu `void_question` ile geri alınabilir. |
| E55 | Eşitlik turu sırasında oturum `abort` ediliyor | Kullanılan havuz soruları kullanılmış kalır (§3.8); yeniden açılan oturumda eşitlik olursa sıradaki havuz sorusu çekilir. |
| E56 | Keşfet'te açık olan quiz o sırada özel yapıldı, gizlendi ya da kaldırıldı | Sonraki istek 404; başlamış kopya tamamlanır, açık demo sürer. Diğer Keşfet durumları EXPLORE.md "Kenar durumlar". |
| E57 | Hesabın paketi küçüldü, elindeki dosya ya da açık oyun yeni sınırın üstünde | Hiçbir şey silinmez, süren oyun kesilmez; sınırın altına inene kadar yeni yükleme ve yeni oyun açılmaz (§3.2c). |

---

## 12. Kararlar ve Açık Sorular

Durum sütunu: **Karar** = kullanıcı tarafından karara bağlandı, kod normal yazılır; **Varsayılan** = varsayılan davranış uygulanır ve değişebilir, kod `// AÇIK SORU: Sxx` yorumu taşır; **Açık** = belirtilen zamana kadar yeniden gözden geçirilecek, kod varsayılanı uygular ve `// AÇIK SORU: Sxx` yorumu taşır. Bir durum değiştiğinde bu tablo ve ilgili bölüm aynı değişiklikte güncellenir.

| Kod | Soru | Durum | Karar / varsayılan |
|---|---|---|---|
| S01 | Host paneline nasıl girilir; admin JWT'si oyun kontrol uçlarını doğrudan kullanabilir mi? | Karar | (REDESIGN K1, K4) Host PIN'i yoktur. Host oturumu yalnızca admin JWT'siyle (oyun açılışı ya da "Host paneline git") veya bir host oturumunun ürettiği tek kullanımlık eşleştirme biletiyle açılır (§3.15, §9.3). Oyun kontrol uçları yalnız host token kabul eder; admin JWT ile yalnızca `abort` ve oyunu bitirme (`finish`) yapılır. |
| S02 | Kaç yönetici hesabı olacak; içerik sahibine özel mi? | Karar | **S42 ile değişti.** Eski karar: Tek yönetici hesabı (§3.2); yönetici ekleme/listeleme/silme ucu ve ekranı yoktur, sahiplik denetimi yoktur. Hesap `cmd/seed` ile oluşur, şifre stüdyodan değişir. |
| S03 | Birden çok doğru şık (ya da "hepsi doğru") desteklenecek mi? | Karar | Evet (2026-12-11): en az 1 doğru; grup tek şık seçer, doğrulardan herhangi biri tam puan. `rekey` kümeyi tek şıkka indirir; değer tahmininde rekey yoktur. |
| S04 | Şıklar grup ya da oturum başına karıştırılmalı mı? | Karar | Hayır; yazıldığı sıra. |
| S05 | Grup, pencere açıkken cevabını değiştirebilmeli mi? | Karar | Hayır; ilk cevap kesin, ikinci gönderim 409 `already_answered`. "Değiştir/geri al" arayüzü ve bunu açan ayar yoktur (§4.7). |
| S06 | Kesinleşmiş etap yeniden açılabilmeli mi (sonraki etap başlamadıysa)? | Açık | Hayır (varsayılan). Üretim öncesi gözden geçirilecek (ROADMAP açık kararlar). |
| S07 | Sıralama için önbellek/özet tablo gerekli mi? | Karar | Hayır; sıralama her istekte `SUM(delta)` ile hesaplanır (§6.4). |
| S08 | Eşitlik bozucu olarak cevap hızı kullanılacak mı (yalnızca `players` modunda)? | Açık | Hayır (varsayılan); puan → doğru sayısı → host kararı. ROADMAP Faz 2 eşitlik testlerinden önce teyit edilecek. |
| S09 | Yalnızca eşit grupların katıldığı ayrı bir eşitlik turu (ayrı soru havuzu) olacak mı? | Karar | Evet (2026-12-14, `docs/TIEBREAK.md`): yarışmaya bağlı eşitlik quiz'i oyun başına havuza kopyalanır; `start_tiebreak` ile tur başına tek soru, yalnız eşit küme cevap verir, puan toplama girmez (§6.6). Elle karar geri düşüştür. |
| S10 | Doğrulama hatalarında alan bazlı ayrıntı (`fields`) zarfa eklenecek mi? | Karar | Hayır; yalnızca kod (400 `validation_failed` ya da daha özel kod). |
| S11 | Admin şifresinde sızmış şifre listesi kontrolü yapılacak mı? | Karar | Hayır; uzunluk kuralı (§8.2). |
| S12 | Quiz ya da soru içe aktarma ilk sürümde olacak mı? | Karar | **Değişti (2026-12-18, kullanıcı):** sorular Excel (.xlsx) ya da CSV ile eklenir (§8.5); quiz yedeği (.zip) indirilir ve geri yüklenir (§8.12). |
| S13 | Admin JWT'si `sessionStorage` yerine `httpOnly` cookie'de mi tutulmalı? | Karar | **S73 ile kısmen değişti:** kutu işaretlenirse cihaz `HttpOnly` çerezle hatırlanır. JWT için `sessionStorage` + Bearer (§9.2). |
| S14 | Görsellerde EXIF yönü uygulanacak mı? | Karar | Hayır; metadata atılır, yön uygulanmaz (§9.6). |
| S15 | Ses dosyalarında süre/ses seviyesi (LUFS, tepe) denetimi olacak mı? | Karar | Hayır; yalnızca bayt imzası ve boyut (≤ 10 MiB) denetlenir (§9.6). |
| S16 | Tarayıcı dili TR/EN değilse arayüz hangi dilde açılmalı? | Karar | `en` (§10.1). |
| S17 | Soru ve şık sesleri dile göre ayrı olabilmeli mi? | Karar | Hayır; tek ses dosyası (§10.3). |
| S18 | Sonuç dosyasındaki saat dilimi sabit mi, quiz ayarı mı? | Karar | Sabit Europe/Istanbul (§10.4). |
| S19 | Çekilen (`withdrawn`) grup aynı etaba geri alınabilmeli mi? | Karar | Hayır (§11 E15). |
| S20 | `/health/ready` yükleme diskinin doluluğunu denetlemeli mi? | Karar | Hayır; yalnızca veritabanı (§8.13). |
| S21 | Bir etap içinde gruplar alt gruplara bölünecek mi? | Karar | Hayır; etaptaki tüm gruplar aynı anda. |
| S22 | Seyirci (display dışında, kimliksiz izleme) ekranı olacak mı? | Karar | Hayır; ilk sürümde yok. |
| S23 | `AutoMigrate`'ten sürümlü migration'a geçiş ne zaman? | Karar | Uygulandı (2026-12-06): üretim `models.MigrateSQL` (gömülü SQL, `schema_migrations`), geliştirme/test `AutoMigrate` + `schema_extras.go`; eşdeğerlik testi iki yolu karşılaştırır (§2, DEPLOY §6). |
| S24 | Prova nasıl yapılır? | Karar | Prova normal bir oyundur: quiz istenildiği kadar oynatılır, prova oyunu sonra silinir ya da geçmişte kalır (§3.3). Kopyalama ve "tek tıkla sıfırla" yoktur. İz bırakmadan, sahte gruplarla denemek için canlı demo vardır (S52, S53). |
| S25 | Sesler hangi istemcide çalar? | Karar | Yalnızca display. Play ve host ses indirmez; `PlayState`/`HostState`'te ses URL'si yoktur (§5.1). Ses yuvaları DESIGN.md §7.1'deki 13 yuvadır (§3.4). |
| S26 | Uzun metinli sorular (şiir, paragraf) nasıl sunulur? | Karar | Soru cümlesi en çok 500 rune (2026.12.3'te 280'den çıktı); ayrı isteğe bağlı `passage` alanı en çok 600 rune, satır sonları korunur (§3.8). Sınırlar §3.1'dedir (şık 140). 600'ü aşan metin bu sürümde yoktur; sayfalı metin BACKLOG'da. Display/play düzeni DESIGN.md §8.6. |
| S27 | Cevap kabulü host'un iyimser kilidini bozmalı mı? | Karar | Hayır: `version` (host kilidi) ile `rev` (SSE ve tazelik) ayrıldı (§3.11). Cevap kabulü ve host cevap girişi yalnızca `rev`'i artırır. Uygulamada netleşen iki nokta: `system_deadline` koşulu `now > deadline + ANSWER_GRACE_MS` (zamanlayıcı +1 ms'de tetiklenir, §4.5/E1 ile tutarlı); süre dolduktan sonra eski `from_version` ile gelen `add_time` önce `version_conflict` alır, güncel sürümle gelen `invalid_transition` alır (§4.4, E7 buna uyar). |
| S28 | Açık girişte grup adı nasıl denetlenir? | Varsayılan | Küfür filtresi yok; ad 1–24 rune, oyunda benzersiz. Host grubu lobide ya da oyunda çıkarabilir (§3.6, E46). |
| S29 | Açık girişte aynı grup adına ikinci cihaz katılabilir mi? | Varsayılan | Hayır; ad benzersizdir ve grup başına tek cihaz vardır. Bir grubun birden çok cihazı gerekiyorsa hazır grup modu kullanılır (§3.6, §3.16). |
| S30 | Telefondan host girişi nasıl olur? | Varsayılan | Bilgisayardaki host panelinin "Telefonu bağla" QR'ı: tek kullanımlık, 2 dk ömürlü eşleştirme bileti (§9.3). Telefonda yönetici şifresi ya da PIN girilmez. |
| S31 | Eski "yarışma" verisi taşınacak mı? | Karar | Hayır; üretimde veri yoktur. Geliştirme veritabanı sıfırlanır ve `cmd/seed` yeni modele (quiz + örnek hazır gruplar) göre yeniden yazılır. |
| S32 | Etaplar hangi katılım modunda vardır? | Karar (2026-12-14) | Yalnız yarışma oyununda (hazır gruplar). Quiz'den açılan hızlı oyun açık giriş, tek etaptır (§3.3, §3.3a; COMPETITIONS.md Y1–Y2). |
| S33 | Açık girişte oyun başladıktan sonra katılım ve katılımı kilitleme | Varsayılan | Geç katılım `stage_results` öncesine dek izinli, grup 0 puanla başlar (E44). Host için ayrı "katılımı kilitle" düğmesi yoktur; istenmeyen grup çıkarılır. |
| S34 | Açık girişte token'ı kaybolan oyuncu aynı gruba dönebilir mi? | Karar | Aynı telefondan evet (E47). Başka telefondan host onayıyla (§3.16a). |
| S35 | Bir quiz'in ya da yarışmanın aynı anda birden çok açık oyunu olabilir mi? | Varsayılan | Hayır; kaynak (quiz ya da yarışma) başına en fazla bir açık oyun (409 `game_open`, E49). |
| S36 | Oyun açılırken soru içeriği nasıl dondurulur? | Karar | Sorular ve şıklar `GameQuestion`/`GameOption` satırlarına kopyalanır (yeni şık kimlikleriyle); medya referansla paylaşılır. Quiz serbestçe düzenlenir; "oynanmış soru düzenlenemez" kuralı yoktur (§3.8). |
| S37 | Play ekranında soru ve şık metni gösterilir mi? | Karar | Hayır; play'e soru metni, pasaj, görsel, açıklama ve şık metni hiçbir durumda gönderilmez; yalnız şık harfleri/kimlikleri, süre ve durum (§5.1, L2b). |
| S38 | Sorular etaplara nasıl dağıtılır? | Karar (2026-12-14) | Etap planı yarışmada saklanır; her etap bir quiz'in tamamı ya da quiz başına imleçle alınan ardışık bir dilimidir (§3.3a; COMPETITIONS.md Y3). |
| S39 | Host'un `rekey`'i quiz içeriğini de düzeltmeli mi? | Varsayılan | Hayır; yalnız oyun kopyasını değiştirir. Admin quiz'deki aslını ayrıca düzeltir (§4.3, E21). |
| S40 | Aynı bilgisayarda display yetkisi nasıl verilir? | Karar | Host oturumundan türetilen tek kullanımlık, 5 dk ömürlü display bileti; "Ekranı aç" ikinci pencereyi bu biletle açar, display kendi token'ını alır ve host token'ını kopyalanan `sessionStorage`'dan siler (§9.3). Kalıcı display anahtarı yoktur. |
| S41 | Görsel kırpma ve gösterim şekli nerede tutulur? | Karar | İstemcide canvas ile görsele işlenir ve yeni varlık olarak yüklenir (§3.10); şekil saydam köşelerle görselin kendisinde taşınır, varlık ya da yuva alanı ve sunucu değişikliği yoktur. Şekil değiştirmek yeniden kırpmaktır (orijinal kütüphanede durur). Kırpma arayüzü kütüphanesiz (sürükle, ok tuşları, yakınlaştırma kaydırıcısı). |
| S42 | Birden çok hesap olacak mı; kim açar? | Karar | **S54 ile kısmen değişti:** sahibinin Keşfet'te paylaştığı quizi öbür hesaplar görür ve kopyalar; gerisi aynen geçerlidir. Evet. Hesap = kullanıcı (okul, kulüp, kurum ya da kişi); tek giriş. Hesabı yalnız platform sahibi `cmd/seed account …` ile açar, açık kayıt yoktur (yönetim arayüzü: S50). Quiz, tema, medya ve oyunlar hesaba özeldir (`owner_id`); başka hesabın kaydı `not_found`. `owner_id IS NULL` temalar ortak ve salt okunurdur. Hesap dondurulabilir, silinmez. Ayrıntı `docs/ACCOUNTS.md`; S02'nin yerine geçer. |
| S43 | "O mu bu mu" (`versus`) oylamasında kim oy verir? | Karar (2026-12-18) | Gruplar: grup başına eşleşme başına bir oy, ilk gönderim kesin. Mod `host`/`both` ise host da grup adına yazar. Bireysel seyirci oyu yoktur (S22). |
| S44 | Oylama puan verir mi? | Karar | Hayır; puansız mola turu. Puan olayı yazılmaz, sıralama değişmez, `points` stüdyoda gizlidir, eşitlik havuzuna alınmaz. |
| S45 | Kaç giriş, hangi biçim? | Karar | 2–16 giriş, stüdyoda varsayılan 8; tek eleme tablosu, N−1 eşleşme. 2'nin kuvveti olmayan sayıda tur atlamayı sıradaki ilk girişler alır. Karıştırma isteğe bağlı ve oyun açılışında bir kezdir (§3.8b). |
| S46 | Eşleşme berabere biterse ya da hiç oy gelmezse? | Karar | Host seçer: kura (varsayılan), yeniden oylat (eşleşme başına bir kez), ben seçerim. Karar yolu `decided_by`'da tutulur ve sonuç dosyasına yazılır. |
| S47 | Oylama sürerken sayım projeksiyonda görünsün mü? | Karar | Varsayılan hayır; yalnız kaç grubun oy verdiği görünür. Soru ayarı `live_tally` açar. Host her zaman görür (§5.1). |
| S48 | Telefonda giriş adı görünsün mü? | Karar | Hayır; yalnız A/B düğmeleri (K5, S37). |
| S49 | Ayrı bir "Oylama oyunu" olacak mı? | Karar | Hayır; yalnız oylamadan oluşan quiz normal oyun olarak açılır ve bitirilir, final ekranı podyum yerine şampiyonu gösterir. |
| S50 | Site sahibi hesapları nereden yönetir? | Karar (2026-12-25) | **S54, S56 ve S57 ile kısmen değişti:** "hesaplar birbirinin içeriğini görmez" hükmünün istisnası paylaşılan quizdir; site sahibinin yanına moderatör görevi gelir; site sahibi paylaşılmış quizi kaldırabilir ve silebilir. Stüdyodaki yalnız kendisinin gördüğü "Yönetim" panelinden; `cmd/seed account …` de kalır. Site sahibi `users.is_platform_owner` ile işaretli tek hesaptır, işareti yalnız `seed account set-owner` verir. Açık kayıt yine yoktur, hesaplar birbirinin içeriğini görmez. Her hesap işlemi değişmez kayda yazılır (§3.2a). S42'deki "süper yönetici arayüzü yoktur" hükmünün yerine geçer. Panel aşamalı gelir; ilk adım işaret, kayıt ve ortak servistir. |
| S51 | Oyunun sonu nasıl kurulur, birincilik eşit biterse ne olur? | Karar (2026-12-25) | Büyük final (§6.7): son 3 soruda (10'dan az puanlı soruda son 1) puanlar salona kapanır; perde, puan yarışı, 3., 2., 1. ve podyum host'un düğmesiyle açılır. Var olan quiz ve yarışmalarda, yeni quizlerde, demo quizde ve demo yarışmada açık; açılmış oyunlarda kapalı. Birincilik eşitliğini host çözer (§6.6), ayardan bağımsız; oylama ve puanlı soru karışık oyunda da sorulur. Erken bitirilen etaba dönülünce puanlar yeniden görünür. |
| S52 | Yeni kullanıcı oyunu yönetmeyi nasıl öğrenir? | Karar (2026-12-25) | Canlı demo: hazır demo quizle açılan gerçek bir oyun; host ve yarışma ekranı tek sayfada, sahte gruplar kendiliğinden cevap verir. Listelerde görünmez, kapanınca silinir (§3.3). Kendi quiz ve yarışması için S53. Yanında herkese bir kez açılan stüdyo rehberi ve herkese açık yardım sayfası gelir (OGRENME_PLANI.md). |
| S53 | Demo kullanıcının kendi içeriğiyle de açılır mı? | Karar (2026-12-25) | Evet, quiz ve yarışmayla; S24'ün "bot istemci yoktur" hükmünü değiştirir. Kart menüsünden, "Oyna" penceresinden ve demo sayfasındaki listeden seçilir. Gerçek telefonlar da katılabilir; telefonun girdiği grubun yerine sahte grup cevap vermez. Oyun soruları zaten dondurduğu için quiz kopyalanmaz, oyun işaretlenir (§3.3). |
| S54 | Hesaplar birbirinin içeriğini görebilir mi? | Karar (2026-12-26) | Yalnız sahibinin paylaştığı quizi. Stüdyoda "Keşfet": quiz Özel ya da Herkese açıktır, varsayılan ve mevcutlar özeldir. Onaysız yayına girer, hep güncel hâli görünür, kartta hesap adı yazar, e-posta yazmaz. Kategori ve kitle sabit listeden seçilir. Giriş yapmadan görülmez. S42 ve S50'yi kısmen değiştirir. Ayrıntı `docs/EXPLORE.md`. |
| S55 | Paylaşılan quiz nasıl alınır? | Karar (2026-12-26) | Tamamı ya da seçilen sorular kopyalanır; kopya bağımsızdır, medyası kopyalayanın kotasından düşer. Özel tema varsayılana döner ve söylenir, sistem teması korunur. Önizleme salt okunurdur, cevaplar "Cevapları göster" ile gelir. Seçilen sorular yeni quize ya da var olan bir quizin sonuna eklenir; ara slaytlar yalnız tam kopyada gelir. Eklenme sayısı farklı hesap sayısıdır. Kopya yeniden paylaşılabilir. |
| S56 | Uygunsuz paylaşım nasıl ele alınır? | Karar (2026-12-26) | Sebep seçerek bildirme; bildirenin kimliği quiz sahibine gösterilmez. Keşfet'ten kaldırma kilitler, sahibi sebebi görür, kilidi yalnız site sahibi açar. "Tamamen sil" ayrıdır, yalnız site sahibindedir: ad yazılarak onaylanır, oyun, sonuç ve başka yerde kullanılmayan medya da gider, açık oyun ve yarışma engeli korunur. Bildireni yalnız site sahibi görür. Kilit açılınca quiz özel kalır. |
| S57 | Site sahibinden başka görev olacak mı? | Karar (2026-12-26) | Evet: üye, moderatör, site sahibi. Moderatör bildirimleri kapatır, quizi Keşfet'ten kaldırır, paylaşma yetkisini 7 ya da 30 gün kapatır. Kilidi açamaz, silemez, hesap ve paket yönetemez; özel quiz, sonuç ve e-posta göremez. Bildirim olmadan da kaldırabilir; görevlilerin paylaşma yetkisini kapatamaz, verilen kısıtlamayı kaldıramaz ve kısaltamaz. İşlemleri Son işlemler'e yazılır. |
| S58 | Hesap sınırları nasıl belirlenir? | Karar (2026-12-26; sayılar öneri) | Görevden ayrı dört paket: Kısıtlı, Standart, Güvenilir, Kurum (§3.2c). Mevcut hesaplar Standart olur, hak kaybetmez. Hesaba kalıcı ya da süreli istisna verilir, süreli olan kendiliğinden kalkar. Sınır küçülünce veri silinmez, süren oyun kesilmez. Depolama paketten ayrıdır (S71). Demo sınırlara takılmaz. |
| S59 | Paylaşma yetkisi kapanınca paylaşımlar ne olur? | Karar (2026-12-26) | Hepsi gizlenir, yetki geri gelince yeniden görünür. Quiz kayıtları değişmez, görünürlük istek anında hesaplanır. |
| S60 | Hesap adını kim değiştirir? | Karar (2026-12-26) | Kişinin kendisi (`PUT /me/name`) ve site sahibi. |
| S61 | Keşfet'teki quiz kopyalanmadan denenebilir mi? | Karar (2026-12-26) | Evet, canlı demoyla (S52, S53). Demo açan hesaba aittir, quiz sahibi görmez (`games.demo_owner_id`). |
| S62 | Keşfet'te ne, nasıl listelenir? | Karar (2026-12-26) | 13 kategori ve 5 kitle; başlık ve hesap adında arama; kategori, kitle, dil süzgeci; "en yeni" (varsayılan) ve "en çok eklenen". Oynanamayan quiz paylaşılamaz. Dondurulmuş hesabın paylaşımları gizlenir. Özel tema önizleme ve demoda görünmez. Adı e-posta biçiminde olan hesap paylaşamaz. Yetkisi kapalı hesapta menü gizlenir (EXPLORE.md X20–X35). |
| S63 | Hesap, hakkında yapılan işlemi nasıl öğrenir? | Karar (2026-12-26) | Stüdyodaki zilden (§3.2d): quizi kaldırıldı, kilidi açıldı, silindi, eklendi (toplu, ad verilmeden); adı, görevi, paketi ya da sınırı değişti, kısıtlama doldu; bildirdiği quiz incelendi (sonuç söylenmez). İşlemi yapan "Sorla ekibi" görünür. E-posta sonraki iştir. |
| S64 | Yönetim işlemlerinin hangisi şifre ister? | Karar (2026-12-26) | Bugün isteyenler (hesap açma, bağlantı, dondurma, açma) ister. Ad, görev, paket, istisna ve quizi tamamen silme istemez; silmede quizin adı yazılır. |
| S65 | İstisna ve kısıtlama sebebini hesap sahibi görür mü? | Karar (2026-12-26) | Evet: `override_*` bildirimlerinde ve `/me` `overrides`'ta `reason` döner. Yönetim'de ve moderatörün kısıtlama penceresinde alanın yanında "hesap sahibi görür" yazar. |
| S66 | Zil nerede durur, bildirim ne zaman okunmuş sayılır? | Karar (2026-12-26) | Masaüstünde sol menüde Hesap'ın üstünde, telefonda sayfa başlığının sağında. Listeyi açmak hepsini okundu sayar (`up_to_id`); o açılışta yeniler işaretli görünür. |
| S67 | Keşfet nasıl yayınlanır? | Karar (2026-12-26) | Bütün olarak, birlikte. Adımlar ayrı ayrı yayına çıkmaz. |
| S68 | Moderatör kendi quizinin bildirimlerini kapatabilir mi? | Karar (2026-12-26) | Hayır; site sahibi kapatabilir. Moderatörün kendi quizini Keşfet'ten kaldırması serbesttir. |
| S69 | Kaldırılan quiz yedekten yüklenip yeniden paylaşılabilir mi? | Karar (2026-12-26) | Evet, engellenmez; bilinen sınırdır. Çözümü yeniden kaldırma ve paylaşma kısıtlamasıdır. |
| S70 | Son işlemler quizin adını tutar mı? | Karar (2026-12-26) | Evet, quiz işlemlerinde işlem anındaki ad `platform_events.detail`'e yazılır; yalnız site sahibi görür. Quiz o anda özel ve kilitsizse güncel ad değil, son bildirimdeki ad yazılır. |
| S71 | Hesabın depolama alanını ne belirler? | Karar (2026-12-26) | Paket değil: süreli istisna, yoksa kalıcı istisna, yoksa site varsayılanı. Varsayılanı site sahibi Yönetim'den değiştirir, yeniden başlatma gerekmez; hiç ayarlanmamışsa `MEDIA_QUOTA_MB` (500). Son işlemler'e yazılır. Düşürmek dosya silmez. |
| S72 | Disk dolmaya yaklaşınca ne olur? | Karar (2026-12-26) | Boş alan 2 GB'ın altına inince yeni medya dosyası yazan işler 507 `storage_full` ile durur; oyunlar ve dosyasız düzenleme çalışır. Ölçülemezse engellenmez. Yönetim > Durum uyarı gösterir. S20 değişmez: `/health/ready` diski denetlemez. |
| S73 | Stüdyo oturumu tarayıcı kapanınca da açık kalabilir mi? | Karar (2026-12-27) | Evet, girişte "Bu cihazda oturumumu açık tut" işaretlenirse: son kullanımdan 30 gün, en çok 90 gün. Kutu boş gelir (ortak okul bilgisayarı). Cihazlar Hesap sayfasında listelenir ve tek tek kapatılır (§3.2e, §9.2). |
| S74 | Hesap nasıl istenir? | Karar (2026-12-27) | Giriş ekranındaki formla: ad, e-posta, kullanım yeri, isteğe bağlı not. Açık kayıt yine yoktur. İstek Yönetim'e ve site sahibinin ziline düşer; onaylarsa hesap açılır ve şifre bağlantısını kendisi gönderir, reddederse istek silinir. Site e-posta göndermez. Form, e-postanın kayıtlı olup olmadığını söylemez (§3.2f, §8.2a). |
| S75 | Kullanıcı hatayı ve fikrini nasıl bildirir? | Karar (2026-12-30) | Kipli olmayan küçük pencereyle: açık sayfa kapanmaz. Stüdyo menüsü, yardım sayfası, hata sayfası ve host'un oyun sonu ekranından açılır; yarışmacı telefonunda, yansıtma ekranında ve oyun sürerken host'ta yoktur. Hesap, sayfa, sürüm ve cihaz mesaja eklenir ve formda yazar. Mesaj Yönetim'e ve site sahibinin ziline düşer; çözülünce yazana bildirim gider. Site e-posta göndermez. |
