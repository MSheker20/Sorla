# Çok Hesaplı Yapı — Plan (2026-12-06)

Önceki varsayım yanlıştı: "tek yönetici hesabı" değil, **birden çok hesap** olacak (okul, kulüp, kurum ya da kişi). Hesabı yalnız platform sahibi açar, şimdilik sunucuda komutla. Açık kayıt yok.

> **2026-12-26'da değişenler (Keşfet, [EXPLORE.md](EXPLORE.md)):** A2, A4 ve "Kapsam dışı" aşağıda işaretlidir. Görev, paket ve hesap istisnaları PC §3.2 ve §3.2c'dedir.

## Kararlar

| # | Karar |
|---|---|
| A1 | **Hesap = kullanıcı.** Her hesabın tek girişi (e-posta + şifre) var. Ayrı "kurum" tablosu yok; bir kuruma birden çok üye ileride gerekirse eklenir. |
| A2 | Quiz, tema, medya ve bunlardan doğan her şey (soru, hazır grup, oyun, oturum, puan, sonuç) **hesaba özel**. Başka hesabın kaydı `not_found` döner; varlığı bile sızmaz. **Değişti (S54, 2026-12-26):** tek istisna, sahibinin "Herkese açık" yaptığı quizdir. Öbür hesaplar onu yalnız `/explore` uçlarından salt okunur görür, kopyalar ve canlı demoda dener; quizin stüdyo uçları onlara yine `not_found` döner. Tema, hazır grup, yarışma, oyun ve sonuç paylaşılmaz. |
| A3 | **Hazır temalar ortak:** `owner_id IS NULL` olan temalar (ve onların medyası) sistem temasıdır. Her hesap bunları seçebilir; stüdyoda salt okunurdur (düzenleme ve silme yok). Seed ile oluşturulur. |
| A4 | **Değişti (S50, 2026-12-25).** Eski karar: süper yönetici arayüzü yok, hesap yönetimi yalnız `cmd/seed` ile. Yeni karar: site sahibi (`users.is_platform_owner`, en çok bir hesap) stüdyoda yalnız kendisinin gördüğü "Yönetim" panelini kullanır; işareti yalnız `seed account set-owner` verir ya da taşır. İçerik yine hesaba özeldir: panel başka hesabın quizini, sorusunu ya da sonucunu göstermez. **Kısmen değişti (S56, S57, 2026-12-26):** site sahibinin yanına moderatör görevi (`users.duty`) gelir. İkisi paylaşılmış quizi görür ve Keşfet'ten kaldırır; site sahibi onu tamamen silebilir. Hiç paylaşılmamış quiz ve sonuçlar ikisine de kapalıdır. |
| A5 | Hesap **dondurulabilir** (`disabled_at`): giriş kapanır, mevcut stüdyo oturumları düşer (`token_version++`). Açık oyunlar sürer (host/display/play token'ları oyuna bağlıdır). Veri silinmez; hesap silme komutu yoktur. |
| A6 | Host, display ve play akışları değişmez: hepsi oyun token'ıyla çalışır. Oyun PIN'i ve grup kart kodu zaten küresel olarak benzersizdir. |

## Şema (migration `0002_accounts.sql` + AutoMigrate/`schemaExtras` eşi)

- `users_single_row` indeksi kalkar. `users.disabled_at timestamptz NULL` eklenir. `users_email_key` kalır (e-posta küçük harfe çevrilmiş).
- `quizzes.owner_id uuid NOT NULL REFERENCES users ON DELETE RESTRICT`
- `themes.owner_id uuid NULL REFERENCES users ON DELETE RESTRICT` (NULL = sistem teması)
- `media_assets.owner_id uuid NULL REFERENCES users ON DELETE RESTRICT` (NULL = sistem medyası). `uploaded_by` bu alana devredilip kaldırılır.
- Doldurma: mevcut tüm satırlar var olan tek kullanıcıya atanır (migration içinde; kullanıcı yoksa tablolar boştur).
- İndeksler: `quizzes(owner_id, updated_at DESC, id)` (liste imleci), `media_assets(owner_id, kind, created_at DESC, id)`, `themes(owner_id)`.
- Soru, şık, hazır grup, oyun ve alt tablolar `owner_id` almaz; sahiplik quiz üzerinden gelir.
- `TestMigrateSQLMatchesAutoMigrate` iki yolun eşitliğini korumaya devam eder.

## Backend

1. **Kimlik:** `AdminPrincipal{UserID}` her stüdyo isteğinin sahibidir. Giriş: `disabled_at` doluysa kilit sayacına dokunmadan `account_disabled` (401). JWT doğrulamasında da dondurulmuş hesap reddedilir.
2. **Sahiplik denetimi tek yerde:** repository'de ID ile kayıt bulan stüdyo fonksiyonları `owner` parametresi alır ve `WHERE owner_id = ?` (ya da quiz'e join) ile sorgular:
   - kökler: `FindQuiz/LockQuiz/FindQuizRow`, `LockTheme`, `FindMedia/LockMedia`
   - çocuklar (quiz'e join): `FindQuestion/LockQuestion`, `FindQuizTeam/LockQuizTeam`, oyun ve etap uçları
   - listeler: `ListQuizzes`, `ListThemes` (kendi + sistem), `ListMedia`
   - referans doğrulama: `ThemeExists` (kendi ya da sistem), `MediaKinds` (kendi ya da sistem). Başka hesabın medyasını quiz'e bağlama bu yolla engellenir.
   - içe/dışa aktarma (Excel, yedek), oyun açma, host oturumu açma, `AbortOpenSession`: önce quiz sahipliği.
   Bulunamazsa her zaman `not_found`; `forbidden` dönmez (A2).
3. **Sistem temaları:** güncelleme/silme isteği `not_found` değil `theme_read_only` (409) döner; seçmek serbest.
4. **Hız sınırı ve loglar:** anahtar zaten `a:<userID>`; değişmez. Loglara `owner_id` alanı eklenir.

## `cmd/seed` komutları

Mevcut `SEED_ADMIN_*` ilk kurulum akışı korunur (hiç hesap yoksa ilk hesabı açar; demo veri o hesaba yazılır). Yeni alt komutlar; şifre yalnız ortamdan (`SEED_ACCOUNT_PASSWORD`), hiç loglanmaz:

```
go run ./cmd/seed account create  --email x@okul.k12.tr --name "X Lisesi" [--locale tr]
go run ./cmd/seed account list
go run ./cmd/seed account reset-password --email x@okul.k12.tr
go run ./cmd/seed account disable --email x@okul.k12.tr
go run ./cmd/seed account enable  --email x@okul.k12.tr
go run ./cmd/seed account set-owner --email ben@ornek.test   # site sahibi işareti bu hesaba geçer (S50)
```

`-reset-admin-password` eski adıyla bir süre `account reset-password --email $SEED_ADMIN_EMAIL` kısayolu olarak kalır. `list` çıktısı: e-posta, ad, oluşturma, son giriş, durum, quiz sayısı. Üretimde `docker compose run --rm --entrypoint /app/seed api account …` ile çalışır (DEPLOY'a eklenir). `disable` site sahibinin hesabını da dondurabilir; kendini dondurma yasağı yalnız paneldedir.

## Frontend (küçük)

- Tema listesinde sistem temaları "Hazır" rozetiyle, düzenle/sil düğmeleri olmadan; "Kopyala ve düzenle" bu planın dışında.
- Yeni hata kodları `errors.account_disabled`, `errors.theme_read_only` (TR + EN).
- Başka değişiklik yok; filtreleme sunucuda.
- **Sonradan (S50):** site sahibine `/studio/admin` (Hesaplar, Canlı oyunlar, Durum, Son işlemler; bağlantısı hesap menüsünde) ve herkese açık `/set-password#t=<kod>` sayfası.
- **Sonradan (S74, 2026-12-27):** giriş ekranından hesap istenebilir; isteği site sahibi Yönetim'de onaylar ya da reddeder. Açık kayıt yine yoktur.

## Testler (bitiş ölçütü)

- **Kiracı sızıntı testi** (leak testleri düzeninde): A ve B hesabı; A'nın her stüdyo kaydının ID'siyle B, rota listesindeki **her** stüdyo ucunu çağırır → hepsi `not_found`, A'nın verisi değişmemiş. Rota listesi router'dan alınır; yeni uç eklenip teste girmezse test kırılır (L8 rota kapsamı gibi).
- Liste uçları yalnız kendi + sistem kayıtlarını döner.
- B, A'nın medya ID'sini sorusuna bağlayamaz; A'nın temasını quiz'ine seçemez.
- Dondurulmuş hesap: giriş reddi, eski JWT reddi, açık oyun sürer.
- Seed alt komutları: oluşturma, çift e-posta, liste, sıfırlama, dondur/aç.
- Migration: 0001 + 0002 ile AutoMigrate eşitliği; dolu veritabanında doldurma.
- `go test ./... -race`, Vitest, e2e yeşil.

## Adımlar

1. Şartname: PC §3.2 (User → hesap), §3.3/§3.4/§3.10 sahiplik alanları, §9 yetki ve S42 satırı; CLAUDE.md "Kimlik" maddesi. *(Bu planla birlikte S42 ve CLAUDE.md güncellendi.)*
2. ✅ Şema + migration + model + `schemaExtras`; migration eşitlik ve dolu-veritabanı taşıma testleri yeşil.
3. ✅ Sahiplik denetimi: admin rotalarındaki `:id` için `registrar.ownerGuard` (yol önekinden otomatik; eşlemesiz `:param`'lı admin rotası açılışta panikler), gövde referansları için `ThemeExists`/`MediaKinds` sahip süzgeci, listeler sahibe göre, "tüm oturumları kapat" yalnız kendi oyunları, dondurulmuş hesap reddi. Testler: `tenant_test.go` (her `:id`'li admin ucu × başka hesap → 404, veri değişmez; mutasyonla doğrulandı).
4. ✅ `cmd/seed account …` komutları (`cmd/seed/account.go`) + testleri; DEPLOY notu.
5. Frontend: sistem teması rozeti ve iki hata çevirisi.
6. DEVLOG girdisi, ROADMAP'e Faz 5.5 satırı.

## Kapsam dışı (şimdilik)

Kurum içi çoklu üye ve roller, açık kayıt, hesap başına quiz sayısı kotası (depolama kotası var: PC §9.6), hesap silme, sistem temasını kopyalayıp düzenleme.

**Değişti (2026-12-26):** "hesaplar arası quiz kopyalama" artık kapsamdadır (S54, S55). Site düzeyinde moderatör görevi (S57) ve hesap paketleri (S58) da geldi; kurum içi çoklu üye ve roller ile quiz sayısı kotası kapsam dışı kalır.
