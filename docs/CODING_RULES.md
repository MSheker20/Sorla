# Sorla Kodlama Kuralları

Bu belge `CLAUDE.md` ile uyumludur; çelişirse `CLAUDE.md` kazanır. Yığın ve sürümler orada tutulur, burada tekrar edilmez. Sözleşme ayrıntıları (durum makinesi, API, SSE) `docs/PROJECT_CONTEXT.md`, görsel kurallar `docs/DESIGN.md` içindedir. Her kural tek cümledir; "yasak" ve "zorunlu" sözcükleri pazarlık konusu değildir.

---

## 1. Genel ilkeler

- Okunabilirlik zekiceliğe tercih edilir; ilk okuyuşta anlaşılmayan kod yeniden yazılır.
- Değişiklik küçük ve tek amaçlı olur; istenmeyen yeniden düzenleme, "bu arada" temizliği ve spekülatif soyutlama eklenmez.
- Bir şey çalışıyor sayılmadan önce kanıtlanır: komut çıktısı, test sonucu ya da tarayıcıda görülen davranış; "çalışması gerekir" kanıt değildir.
- Yeni kütüphane eklemeden önce mevcut çözümler aranır (`search-first`); sürüm numarası kayıt sunucusundan doğrulanır, hafızadan yazılmaz.
- Ölü kod, yorum satırına alınmış kod ve çözümsüz `TODO` commit edilmez; `TODO` varsa ROADMAP maddesine bağlanır.
- Yorumlar "ne"yi değil "neden"i anlatır; bir kuralın sebebi şartnamedeyse oraya referans verilir.
- Genişletilebilirlik (soru tipi, puan kuralı) arayüzle sağlanır, ama ikinci bir gerçek kullanım çıkana kadar yeni soyutlama eklenmez; mevcut genişletme noktaları (soru tipi, puan kuralı eklentisi) korunur.

---

## 2. Repo düzeni ve katman sorumlulukları

```
backend/
  cmd/{api,seed}/
  internal/{config,controllers,middleware,models,realtime,repository,services}/
  pkg/                 # projeden bağımsız, yeniden kullanılabilir yardımcılar
frontend/src/          # bkz. Bölüm 7
docs/  ROADMAP.md  go.work
```

| Katman | Sorumluluk | Yapmaz |
|---|---|---|
| `controllers` | HTTP ayrıştırma, doğrulama, rol kontrolü çağrısı, yanıt zarfı | İş kuralı, GORM sorgusu, durum geçişi kararı |
| `services` | İş kuralları, durum makinesi, puanlama, transaction sınırı, olay yayını | `gin.Context` bilmez, HTTP durum kodu üretmez |
| `repository` | GORM sorguları, tek tablo/toplam sorumluluğu | İş kuralı, olay yayını, HTTP |
| `realtime` | Bellek içi SSE hub'ı, abonelik, yayın | Veritabanı, iş kuralı |
| `models` | Tablo yapıları ve alan etiketleri | Davranış mantığı (yalnızca küçük saf yardımcılar) |
| `middleware` | Kimlik/rol, istek kimliği, kurtarma, loglama | İş kuralı |
| `config` | Ortam değişkenlerini okuyup doğrular | Başka pakete bağımlılık |

Bağımlılık yönü tek yönlüdür: `controllers → services → repository → models`. `services → realtime` (yalnızca yayın arayüzü) serbesttir.

Yasak bağımlılıklar:
- `repository` ve `realtime`, `services` veya `controllers` içe aktaramaz.
- `services`, `controllers`'ı veya `gin`'i içe aktaramaz.
- `controllers`, `repository`'yi doğrudan çağıramaz; her zaman `services` üzerinden gider.
- `realtime`, `models` dışında hiçbir `internal` paketine bağımlı olmaz; döngüsel içe aktarma görülürse arayüz tüketen tarafta tanımlanır.
- `pkg/` hiçbir `internal/` paketini içe aktarmaz.
- Frontend `backend/`'e, backend `frontend/`'e dokunmaz; sözleşme yalnızca HTTP/SSE üzerindendir.

Bağımlılıklar yapıcıyla enjekte edilir; paket düzeyinde değişken durum (global DB, global hub) kullanılmaz. Arayüzler kullanıldığı pakette tanımlanır, küçük tutulur.

---

## 3. Go kuralları

### 3.1 Adlandırma
- Paket adları kısa, küçük harf, tekil ve altçizgisizdir (`realtime`, `services`); `util`/`common` adı yasaktır.
- Dışa açık adlar `MixedCaps`; kısaltmalar tutarlı büyük yazılır (`ID`, `URL`, `SSE`, `PIN`).
- Alıcı (receiver) adı 1-2 harftir ve tipin tüm metotlarında aynıdır.
- Arayüz adı davranışı anlatır (`Clock`, `ScoreRule`); `I` önekiyle başlamaz.
- `Get` öneki kullanılmaz: `session.Status()`; fakat HTTP/servis düzeyinde `GetX` yerine `FindX`/`ListX` tercih edilir ve bulunamayan için `ErrNotFound` döner.
- Test dosyaları `_test.go`; yardımcılar `testutil` altında, `_test` ile biten veritabanı adı kuralı Bölüm 8'dedir.

### 3.2 Hata sarmalama ve sınır hataları
- Hata kontrolü her zaman açıktır: `if err != nil { return ..., err }`; hata yutulmaz, `_ =` ile atılmaz (istisna: `defer rows.Close()` gibi dokümante edilmiş durumlar).
- Hata, katman sınırını geçerken bağlamla sarmalanır: `fmt.Errorf("session transition: %w", err)`; mesaj küçük harfle başlar, nokta ile bitmez.
- Karşılaştırma `errors.Is`/`errors.As` ile yapılır; hata metnine bakarak dallanmak yasaktır.
- İş kuralı hataları `services` içinde sentinel olarak tanımlanır (`ErrNotFound`, `ErrInvalidTransition`, `ErrAnswerWindowClosed`, `ErrForbidden`); `controllers` bunları HTTP koduna çevirir.
- İç hata (DB, IO, beklenmeyen) istemciye gitmez: controller `RespondInternal` ile 500 döner, ayrıntı `slog` ile loga yazılır.
- `panic` yalnızca başlangıçta kurtarılamaz yapılandırma hatasında kullanılır; istek yolunda yasaktır (kurtarma middleware'i yalnızca son savunmadır).
- Aynı hata iki kez loglanmaz: alt katman sarmalayıp döndürür, loglama sınırda (controller/middleware) yapılır.

```go
// Kötü
if err != nil { return errors.New("failed") }          // neden bilgisi kaybolur
// İyi
if err != nil { return fmt.Errorf("load session %s: %w", id, err) }
```

### 3.3 Context
- Her istek yolunda `ctx context.Context` ilk parametredir ve repository'ye kadar taşınır (`db.WithContext(ctx)`).
- `context.Background()` yalnızca `main`, testler ve istekten bağımsız arka plan işlerinde kullanılır; istek içinden kullanılması yasaktır.
- Context struct alanında saklanmaz; `context.Value` yalnızca istek kimliği/kimlik gibi istek kapsamlı veri için kullanılır, iş verisi taşımaz.
- Dış çağrılara (disk, ağ) zaman aşımı konur; iptal edilen context'te işlem sessizce devam etmez.

### 3.4 Eşzamanlılık
Oyun oturumu modeli (veritabanı satır kilidi + oturum başına zamanlayıcı haritası; ayrıntı `docs/PROJECT_CONTEXT.md` "İyimser kilit ve idempotency" ve "Sunucu saatine dayalı zamanlayıcı" bölümlerindedir). Oturum başına tek-sahip goroutine yoktur:
- Oyun durumunu değiştiren her eylem tek bir transaction içinde `SELECT … FOR UPDATE` ile `game_sessions` satırını kilitler; birden çok tablo kilitleniyorsa SABİT sıra uygulanır: yarışma → etap → oturum (PC §4.4; sıra ihlali deadlock üretir, 40P01/40001 `InTx` içinde en çok 3 deneme ile yeniden denenir); cevap kabulü aynı satırı `FOR SHARE` ile okur (host geçişiyle yarışmaması için). Sıralamayı veritabanı kilidi sağlar, bellek içi kilit değil.
- Durum geçişleri her zaman kilitli satırdaki güncel durumla doğrulanır; aynı `request_id` ile gelen tekrar eylem yeniden uygulanmaz, mevcut sonucu döner (hata değil).
- Kilit tutulurken (DB satır kilidi dahil) bloklayan dış IO (ağ, dosya) yapılmaz; transaction kısa tutulur.
- Zamanlayıcılar: oturum başına tek bir `time.AfterFunc`, oturum kimliğiyle anahtarlı bellek içi haritada tutulur (yeniden kurulurken öncekinin `Stop()`'u çağrılır). Tetiklenince oturumu kilitler ve koşulu yeniden doğrular; doğruluk zamanlayıcıya bağlı değildir (her okuma ve cevap isteği tembel kontrol yapar), API açılışında `answering` oturumlar taranıp zamanlayıcılar yeniden kurulur.

Kilit türleri ve sıraları (iki ayrı sıra, birbirine karıştırılmaz):
- **DB kilit sırası:** aynı transaction içinde önce `game_sessions` satırı (`FOR UPDATE`/`FOR SHARE`), sonra bağlı tablolar; başka oturumun satırı aynı transaction'da kilitlenmez.
- **Bellek içi mutex sırası:** `sync.Mutex`/`sync.RWMutex` yalnızca iki yerde kullanılır: hub abonelik haritası ve zamanlayıcı haritası. Sıra sabittir: zamanlayıcı haritası → hub; tersine alma yasaktır. Mutex tutulurken DB çağrısı, kanala bloklayan gönderim, log yazımı veya başka kilit alma yasaktır; `defer mu.Unlock()` kilitten hemen sonra yazılır.
- Bellek içi mutex tutulurken DB kilidi beklenmez; DB kilidi tutulurken yalnızca kısa harita işlemleri için mutex alınabilir (zamanlayıcı kurma/iptal).

Kanal ve hub:
- Kanalı yalnızca gönderen taraf kapatır; alıcı kapatmaz; kapatma bir kez ve sahibi tarafından yapılır.
- Hub'a abonelik ve abonelikten çıkış arayüzdedir; istemci bağlantısı kopunca (request context iptali) abonelik **mutlaka** kaldırılır.
- Yayın bloklamaz: abone kanalı arabellekli ve gönderim `select { case ch <- ev: default: }` ile yapılır; dolu abone düşürülür/yeniden bağlanmaya zorlanır, yavaş istemci hub'ı kilitleyemez.
- SSE olayları yalnızca `changed {"v":n}` ve `revoked` biçimindedir; veri taşımaz, gizli veri (doğru cevap dahil) olaylara konmaz (Bölüm 5). Hub aynı kanaldaki cevap kabulü olaylarını 150 ms'lik pencerede birleştirir; durum geçişi olayları beklemeden gider.
- Hub bellek içidir ve API tek replica çalışır; yatay ölçekleme varsayan kod yazılmaz.

Goroutine sızıntısı:
- Her `go` ifadesinin nasıl biteceği (context iptali, kanal kapanışı, `WaitGroup`) yazarken belli olmalıdır; "ateşle ve unut" goroutine yasaktır.
- Zamanlayıcılar (`time.Ticker`/`Timer`/`AfterFunc`) `Stop()` ile bırakılır; `time.After` döngü içinde kullanılmaz.
- Yarışma/oturum bittiğinde (finished/aborted) zamanlayıcı haritasından silinir; testlerde goroutine sızıntısı kontrol edilir.
- Kapanışta (graceful shutdown) HTTP sunucusu, zamanlayıcılar ve hub sırayla durdurulur; `go test -race` zorunludur (Bölüm 8).

### 3.5 slog kullanımı
- Yalnızca `log/slog` kullanılır; `fmt.Println`/`log.Printf` yasaktır.
- Mesaj sabit ve küçük harfli, değişkenler anahtar-değer ile verilir: `slog.Error("action failed", "session_id", id, "err", err)`.
- Seviyeler: `Debug` geliştirme ayrıntısı, `Info` yaşam döngüsü olayları, `Warn` kurtarılabilir beklenmedik durum, `Error` müdahale gerektiren hata.
- Loglara şunlar **yazılmaz**: doğru cevap/şık işareti, PIN, parola, JWT, grup kodu, yükleme içeriği, `Authorization` başlığı; kimlik gerekiyorsa yalnızca ID loglanır.
- Biçim ve seviye ortam değişkenlerinden gelir (`LOG_FORMAT`, `LOG_LEVEL`); production'da JSON.
- İstek kimliği middleware ile eklenir ve ilgili loglarda taşınır.

### 3.6 GORM kullanım sınırları
- GORM yalnızca `repository`'de kullanılır; controller ve service `gorm.DB` ile sorgu yazmaz (transaction başlatma için servis, repository'nin sağladığı arayüzü kullanır).
- Çok adımlı yazma tek transaction içindedir; transaction içinde dış çağrı (ağ, dosya) yapılmaz; transaction kısa tutulur.
- Transaction'da `defer` ile geri alma güvence altına alınır; hata dönen her yol commit etmez.
- Puan olayları (`score_events`) yalnızca eklenir; `Update`/`Delete`/`Save` ile değiştirilmez (düzeltme = yeni olay).
- N+1 yasaktır: ilişkili veri `Preload` veya tek `JOIN`/`IN` sorgusuyla alınır; döngü içinde sorgu çalıştırılmaz.
- Ham `Where("... " + x)` yasaktır; yer tutucu (`?`) kullanılır; sıralama/sütun adı kullanıcıdan geliyorsa izinli listeden seçilir.
- `Save` yerine hangi alanın değiştiği belli olan `Updates` / `Update` tercih edilir; sıfır değerli alan güncellemesi `map` ile yapılır.
- Listeler her zaman sınırlıdır (`Limit`) ve sıralıdır; sırasız sayfalama yasaktır.
- `AutoMigrate`, ilk üretim dağıtımından önce şema değişikliğinin tek yoludur ve yalnızca `cmd/api` açılışında/seed'de çalışır; yıkıcı değişiklik (sütun silme/tip daraltma) `AutoMigrate`'e bırakılmaz (bkz. Bölüm 6). İlk üretim dağıtımından önce baseline sürümlü migration'a geçilir (karar verildi, ROADMAP); o zamana dek bu kural geçerlidir.
- Soft delete kullanılmaz (bkz. Bölüm 6); silme sert silmedir ve ilişkili veri varsa 409 döner.

### 3.7 Zaman işleme
- Süre, geri sayım ve cevap penceresi **sunucu saatine** göre hesaplanır; istemciden gelen zaman damgası hiçbir karara girmez.
- Cevap penceresi `deadline_at + ANSWER_GRACE_MS` ile kapanır (`ANSWER_GRACE_MS` yapılandırılabilir, varsayılan 250); `received_at` handler'ın transaction'a girmeden aldığı zamandır, kilit bekleme süresi cevabın aleyhine sayılmaz.
- Zamanlar UTC saklanır ve UTC üretilir; `time.Now()` doğrudan çağrılmaz, enjekte edilen `Clock` arayüzü kullanılır.
- Bitiş anı (`deadline_at`), başlangıç damgası + süreden hesaplanıp kalıcı alana yazılır; "kalan süre" saklanmaz, her seferinde türetilir.
- Pencere karşılaştırması tek yerde yapılır (service); sınır davranışı (`received_at ≤ deadline_at + ANSWER_GRACE_MS` kabul) şartnamede tanımlıdır ve testlenir.
- Süreölçümde monoton saat farkı gerekiyorsa `time.Since` yalnızca performans ölçümünde kullanılır, iş kuralında kullanılmaz.
- JSON'da zaman RFC 3339 (UTC) olarak gider; istemci geri sayımı gösterirken sunucudan gelen bitiş anı ile **yalnızca görsel** hesap yapar.

```go
type Clock interface{ Now() time.Time }
// Kötü: if time.Now().After(sq.DeadlineAt) { ... }
// İyi:  if receivedAt.After(sq.DeadlineAt.Add(s.cfg.AnswerGrace)) { return ErrAnswerWindowClosed }  // receivedAt = s.clock.Now()
```

---

## 4. API kuralları

- Yanıt zarfı sabittir: `{"success": true, "data": ...}` veya `{"success": false, "error": "<kararlı_snake_case_kod>"}`; `error` insan metni değil kararlı bir koddur (`answer_window_closed`), UI bunu `errors.<kod>` anahtarıyla çevirir. Zarf dışı yanıt dönülmez; istisnalar: SSE akışı, `/health*` uçları ve dosya indirme uçları (`.xlsx`, `.zip`; zarfsız).
- Hata kodu iç ayrıntı, SQL, yığın izi veya kullanıcı verisi içermez; beklenmeyen hata 500 `internal_error` döner, ayrıntı yalnızca loga gider.
- Durum kodları anlamlıdır: 200 başarı (okuma, güncelleme, oluşturma), 400 biçim/doğrulama hatası (`validation_failed` veya özel kod), 401 kimlik yok/geçersiz, 403 rol yetersiz veya durum izin vermiyor, 404 yok, 409 durum çakışması (geçersiz geçiş, sürüm çakışması, tekrarlı kayıt, canlı veriye bağlı silme), 413 büyük gövde/yükleme, 415 desteklenmeyen tür, 422 **yalnızca** `competition_not_ready`, 423 kilit (host PIN kilidi, hesap kilidi), 429 oran sınırı (`Retry-After` ile), 500 iç hata, 503 hizmet yok (`db_unavailable`, `stream_limit`); hata için 200 dönülmez. Tam kod listesi `docs/PROJECT_CONTEXT.md` "Genel" (REST API sözleşmesi) bölümündedir; yeni kod orada tanımlanmadan eklenmez.
- Her uç gereken rolü (`admin` > `host` > `player`) açıkça ister; `display` bir rol değil, salt okunur istemci türüdür (anahtarla kimlik doğrular). Rol kontrolü middleware ile yapılır ve rota tanımında görünür.
- Rol yetersizse 403; kaynak başka yarışmaya aitse (host token'ı yalnızca kendi yarışmasında geçerlidir) varlığı sızdırmamak için 404 tercih edilir. Yöneticiler arasında sahiplik ayrımı yoktur (tek kiracı).
- Doğrulama controller'da yapılır: gövde boyut sınırı (varsayılan 64 KiB; yalnızca `POST /api/v1/media` rotasında 12 MiB), `binding` etiketleri, enum izinli listesi, uzunluk ve aralık sınırları; bilinmeyen alanlar reddedilir.
- Doğrulama hatası 400 `validation_failed` (veya daha özel kod) döner; alan bazlı ayrıntı dönmez, UI aynı kuralları istemcide doğrular. Sunucu yine de servis katmanında iş kuralı doğrulamasını yeniden yapar (istemci doğrulamasına güvenilmez).
- URL'ler çoğul isim, küçük harf ve kebab-case'dir; eylemler yalnızca durum makinesi geçişleri ve açıkça adlandırılmış işlemler için fiil olarak kullanılır (`POST /host/game/:sid/actions/:action`, `POST /competitions/:id/clone`).
- Liste uçları sayfalanır: yalnızca `limit` (varsayılan ve üst sınır tanımlı) ve opak `cursor`; yanıt `{items, next_cursor}` biçimindedir; sınırsız liste dönülmez. `offset` kullanılmaz. Yarışma içi küçük listeler (etap, grup, soru) sayfalanmaz.
- Sıralama izinli alanlardan seçilir ve belirlidir (ikincil anahtar olarak ID).
- Durum değiştiren host eylemleri gövdedeki `request_id` (UUID) ile idempotenttir: aynı `request_id` tekrar gelirse eylem yeniden uygulanmaz, güncel durum döner; sürüm uyuşmazlığı (`from_version`) 409 `version_conflict` verir. `Idempotency-Key` başlığı kullanılmaz. Cevap gönderimi de gövdedeki `request_id` ile idempotenttir ve (grup, soru) çiftine göre benzersizdir; ikinci cevap 409 `already_answered` döner, ikinci kayıt oluşturmaz. Benzersizlik kısıtı son savunmadır.
- Alan adları `snake_case`, tarihler RFC 3339 UTC, kimlikler tutarlı tiptedir.
- `play` ve `display` yanıtları ayrı DTO'larla üretilir; ortak modeli doğrudan serileştirmek yasaktır (Bölüm 5).
- Sözleşme değişikliği `docs/PROJECT_CONTEXT.md` ile aynı değişiklikte güncellenir.

---

## 5. Güvenlik kuralları

### 5.1 Cevap sızıntısı yasağı: kod inceleme kontrol listesi
Doğru cevap, host "cevabı aç" demeden `play` ve `display` istemcilerine gitmez. İncelemede her madde işaretlenir:

- [ ] `play`/`display` yanıtları için ayrı DTO var; GORM modeli doğrudan `c.JSON`'a verilmiyor.
- [ ] DTO'da doğru şık, `is_correct`, doğru cevap metni, açıklama ve puan ipucu alanı yok (cevap açılmadan önceki durumlarda).
- [ ] Alanlar sonradan eklenirken "varsayılan olarak dahil" değil, "izinli listeyle dahil" yöntemi kullanılıyor.
- [ ] SSE olayları cevabı taşımıyor; olay yükünde doğru cevaba dair hiçbir alan yok.
- [ ] Soru listeleme, tek soru, durum, sonuç/puan tablosu ve yenileme (reconnect) uçları cevabı açılmamış durumda tarandı.
- [ ] `log` çıktılarında (hata mesajları dahil) doğru cevap yok.
- [ ] Hata yanıtları ve 4xx gövdeleri doğru cevabı içermiyor; JSON alan sırası/uzunluğu gibi yan kanallar yok.
- [ ] Ses/görsel dosya adları ve URL'leri doğru şıkkı ele vermiyor (rastgele adlar; şık sırası dışında anlamlı ad yok).
- [ ] Önbellek başlıkları (`Cache-Control`) cevap açılmadan önce yanıtın saklanmasına yol açmıyor.
- [ ] Cevap açılma anı yalnızca host geçişiyle olur; sunucu durumu "cevap açık" olmadan hiçbir yolla ifşa etmez.
- [ ] Bu kuralı doğrulayan entegrasyon testi var ve yeni uç/alan için güncellendi (Bölüm 8).
- [ ] Arayüzde gizleme tek önlem olarak kullanılmadı; veri istemciye hiç gelmiyor.

### 5.2 Kimlik doğrulama ve yetki
- Parolalar bcrypt/argon2 gibi uyarlanabilir bir algoritmayla saklanır; düz metin veya hızlı özet yasaktır.
- JWT'nin imza algoritması sabitlenir (algoritma karıştırma kabul edilmez), sona erme süresi zorunludur (sabit 12 saat); claim'ler `sub`, `tv`, `iat`, `exp` ve hatırlanan cihazda `sid`'dir (yenileme: PC §9.2), rol claim'i yoktur: rol ve kullanıcı her istekte sunucuda yeniden doğrulanır (`tv` uyuşmazlığı 401). Detay: `docs/PROJECT_CONTEXT.md` "Kimlik (admin)" ve "Şifreler ve JWT" bölümleri.
- Host PIN'i (6–8 hane) bcrypt ile saklanır (pepper yok), karşılaştırması bcrypt ile yapılır; yarışma başına 5 ardışık hatada 15 dk kilit (423) ve IP oran sınırı uygulanır; PIN loglanmaz.
- Grup kodları tahmin edilemez uzunlukta ve rastgele (`crypto/rand`) üretilir; kod girişi oran sınırlıdır.
- Oyuncu, yalnızca kendi grubu için cevap gönderebilir; grup kimliği gövdeden değil kimlik bilgisinden türetilir.
- Host token'ı yalnızca kendi yarışmasındaki kaynaklara erişir; her istekte kapsam kontrolü yapılır. Yöneticiler tüm yarışmaları görür ve düzenler (tek kiracı).
- Açık kayıt yoktur: ilk admin `cmd/seed` ile, diğerleri `POST /admin/users` ile oluşturulur. Frontend ve API aynı origin'dir; CORS middleware'i eklenmez (`docs/PROJECT_CONTEXT.md` "Aynı origin ve CORS").

### 5.3 Yükleme (ses, görsel, logo)
- Tür, uzantıya değil **içerik imzasına** (magic bytes / `http.DetectContentType`) bakılarak izinli listeyle doğrulanır.
- Boyut sınırı hem `http.MaxBytesReader` ile hem de uygulama düzeyinde uygulanır; görsel boyutları (piksel) ve dosya boyutu sınırlanır; ses için yalnızca bayt imzası ve boyut denetlenir (süre/LUFS denetimi yok). Sınırlar: görsel ≤ 5 MiB, ses ≤ 10 MiB (MP3/OGG/WAV/M4A), font ≤ 2 MiB.
- Dosya adı istemciden alınmaz: rastgele (UUID/`crypto/rand`) ad + sunucu belirlediği uzantı kullanılır.
- Yol gezinmesi engellenir: kaydetme yolu `filepath.Join(kök, ad)` sonrası kök ile doğrulanır; `..` ve mutlak yol reddedilir.
- Tek yükleme ucu `POST /api/v1/media`'dır. Dosyalar `/uploads` volume'ünde saklanır, `web` (nginx) tarafından `/uploads` altında yürütülemez biçimde servis edilir (`Content-Type` sabit, `X-Content-Type-Options: nosniff`, CSP `sandbox`).
- SVG kabul edilmez: SVG logo ve diğer tanınmayan türler 415 ile reddedilir.
- Yüklemeyi yapan yetkili roldür (`admin`); `play` ve `display` yükleme yapamaz.

### 5.4 Sır yönetimi
- `.env`, `JWT_SECRET`, yönetici şifreleri ve host PIN'leri commit edilmez; yalnızca `.env.example` (sahte değerlerle) commit edilir.
- Sırlar ortam değişkenlerinden `config` paketine okunur; eksik zorunlu sır başlangıçta hata verir, varsayılan sır kodda yoktur.
- Sır, log, hata mesajı, test çıktısı veya DEVLOG'a yazılmaz; testlerde yalnızca açıkça sahte değerler kullanılır.
- İstemciye (frontend paketine) hiçbir sır gömülmez; `VITE_` ile başlayan değişkenler herkese açıktır.
- Kullanıcı girdisi içeren her çıktı (HTML, e-posta, log) bağlama uygun kaçışlanır; React'te `dangerouslySetInnerHTML` yasaktır.

---

## 6. SQL ve veritabanı

- Tablo ve sütun adları `snake_case`, tablo adı çoğul; birincil anahtar tutarlı tiptedir; yabancı anahtar sütunu `<tekil>_id` biçimindedir.
- Zaman sütunları `timestamptz`'dir; `created_at` her tabloda, `updated_at` değiştirilebilir tablolarda bulunur (`score_events` gibi değişmez tablolarda `updated_at` yoktur); saklanan zaman UTC'dir.
- Her yabancı anahtar için kısıt tanımlanır ve silme davranışı bilinçli seçilir (`RESTRICT` varsayılan; `CASCADE` yalnızca sahip nesne silinince anlamlıysa).
- Gerçek benzersizlik ve geçerlilik veri tabanı kısıtıyla da korunur: `UNIQUE`, `NOT NULL`, `CHECK` (örn. `(sq_id, team_id)` (geçerli, `voided_at IS NULL` olan cevap) cevap için benzersiz); yalnızca uygulama kodundaki kontrole güvenilmez.
- Durum/enum alanları sınırlı değerlerle `CHECK` veya kodda tek tanım olarak tutulur; serbest metin durumu yasaktır.
- İndeks: her yabancı anahtar, sık süzülen/sıralanan sütun ve listeleme sorgusunun `WHERE`+`ORDER BY` kombinasyonu için indeks değerlendirilir; gereksiz indeks eklenmez (yazma maliyeti); indeks eklerken `EXPLAIN` ile kanıtlanır.
- `score_events` değişmez log'dur: `UPDATE`/`DELETE` yapılmaz, toplam puan olaylardan türetilir (veya türetilmiş önbellek olaylarla tutarlı güncellenir); düzeltme yeni olay satırıdır.
- Çok dilli içerik `JSONB` `LocalizedText` alanlarında tutulur (`{"tr": "…", "en": "…"}`); soru metni için "tek dil varsayımı" yazılmaz.
- Soft delete yoktur: içerik tabloları (yarışma, etap, soru, şık, grup, tema, medya) sert silinir, canlı/oynanmış veriye bağlıysa silme 409 döner; oyun verisi yalnızca yarışmanın bütünüyle silinmesiyle (prova kopyası dahil) gider.
- Sorgularda `SELECT *` yerine gereken sütunlar seçilir (özellikle büyük metin alanlarında).
- Geliştirmede ve testte gerçek PostgreSQL kullanılır (yığındaki sürüm); SQLite/bellek veritabanıyla test yazılmaz.

### Migration geçiş politikası
- İlk üretim dağıtımına dek: şema `AutoMigrate` ile yönetilir; seed idempotent ve yalnızca ekleyicidir.
- Aşağıdakiler `AutoMigrate`'e **bırakılmaz** ve elle, gözden geçirilmiş SQL ile yapılır: sütun/tablo silme, sütun yeniden adlandırma, tip daraltma, `NOT NULL` ekleme (dolu tabloda), büyük tabloda indeks.
- İlk üretim dağıtımından **önce** baseline'lı **sürümlü, ileri-yönlü migration** düzenine geçilir (karar ROADMAP'te; geçiş yapıldığında bu bölüm güncellenir, `AutoMigrate` kapatılır).
- Geçişten sonra kurallar: her migration küçük ve geri alınabilir; üretimde yalnızca ileri yönlü uygulanır (geri alma = yeni ileri migration); veri taşıma ile şema değişikliği ayrı adımlardır; yeniden adlandırma "genişlet–taşı–daralt" ile iki yayında yapılır; büyük tabloda indeks `CONCURRENTLY` ile eklenir; geri doldurma partilerle yapılır.
- Şema değişikliği olan her PR, `docs/PROJECT_CONTEXT.md` veri modeli bölümünü aynı değişiklikte günceller.

---

## 7. Frontend

### 7.1 Dosya düzeni
```
frontend/src/
  api/          # fetch istemcisi, zarf çözümü, sorgu/mutasyon kancaları
  components/   # paylaşılan bileşenler (ui/ altında temel parçalar)
  features/     # özellik klasörleri (display, host, play, admin ...)
  hooks/  lib/  # genel kancalar ve saf yardımcılar
  i18n/         # i18next kurulumu; çeviri dosyaları locales/{tr,en}/<ns>.json
  routes/       # lazy yüklenen rota bileşenleri
  index.css     # tasarım tokenlarının TEK yeri
```
- Üç ekran (display, host, play) ayrı özellik klasörleri ve ayrı lazy rotalardır; bir ekranın kodu diğerine içe aktarılmaz, ortak olan `components/`/`lib/`'e çıkarılır.
- Dosya başına bir ana bileşen; dosya adı bileşen adıyla aynı (`PascalCase.tsx`); kancalar `useX.ts`; testler yanında `X.test.tsx`.
- Bir dosya yaklaşık 300 satırı geçiyorsa bölünür; iç içe 3+ seviyeli koşullu JSX çıkarılır.

### 7.2 Bileşen kuralları
- Bileşenler fonksiyon bileşenidir; render saf kalır (yan etki `useEffect` veya olay işleyicisinde).
- Props küçük ve tipli tutulur; "her şeyi geçen" props nesnesi yerine açık alanlar; boolean yığını yerine `variant` birleşimi tercih edilir.
- Türetilebilen değer `state`'e konmaz, render'da hesaplanır; `useEffect` ile `state` eşitleme yasaktır.
- Liste öğelerinde kararlı `key` (indeks değil kimlik) kullanılır.
- `useMemo`/`useCallback`/`memo` ölçülmüş bir sebep olmadan eklenmez; ama sık yeniden çizilen liste öğelerinde (puan tablosu) ölçümle eklenir.
- Sınır hata yakalayıcı (error boundary) rota düzeyinde bulunur; yükleme ve hata durumları her sunucu verisi için tasarlanır.
- Bileşende `fetch` doğrudan çağrılmaz; yalnızca `src/api/` katmanı üzerinden.

### 7.3 TanStack Query ve SSE
- Sunucu durumu yalnızca TanStack Query ile tutulur; sunucu verisi `useState`/global store'a kopyalanmaz.
- Sorgu anahtarları fabrika fonksiyonlarla tek yerde tanımlanır (`['session', id, 'state']`); elle yazılmış anahtar dizileri dağıtılmaz.
- API katmanı `{success, data | error}` zarfını çözer, hata nesnesine dönüştürür; 401'de oturum kapanır.
- Mutasyon sonrası ilgili anahtarlar `invalidateQueries` ile tazelenir; iyimser güncelleme yalnızca geri alma yolu olan, yarış durumu riski olmayan işlerde kullanılır.
- SSE olayları yalnızca `changed {"v":n}` ve `revoked` biçimindedir: `changed` gelince istemci kendi rolünün durum ucunu **yeniden çeker**; olay yükünü kaynak doğruluk olarak saklamaz. `revoked` gelince token silinip giriş ekranına dönülür.
- Akış `EventSource` ile değil, `Authorization` başlığı gönderebilmek için `fetch` + `ReadableStream` ile okunur; `Last-Event-ID` kullanılmaz. Bağlantı tek yerde (kanca) yönetilir; bileşen sökülünce kapatılır; kopmada otomatik yeniden bağlanır ve her (yeniden) bağlanmada durum ucu çekilir (kaçırılan olay telafisi).
- Olay birleştirme sunucuda (hub, 150 ms) yapılır; istemcide ek debounce yazılmaz.
- Geri sayım gösterimi sunucudan gelen bitiş anına göre yapılır; istemci saati yalnızca çizim içindir ve karar vermez (kullanıcı eylemi sunucuda reddedilebilir; arayüz bunu zarifçe işler).

### 7.4 Durum yönetimi
- Karar sırası: yerel `useState` → URL (arama/filtre/sekme) → bağlam (Context, yalnızca düşük sıklıkta değişen: tema, dil, oturum) → TanStack Query (sunucu durumu).
- Genel (global) istemci durumu için ek kütüphane gerekçesiz eklenmez; gerekirse önce `search-first`.
- Form durumu formun içinde kalır; çok alanlı formlarda tek `useReducer` veya form kütüphanesi (gerekçeli).
- Context değeri her render'da yeni nesne üretmez.

### 7.5 Tasarım tokenları
- Renk, aralık, yarıçap, gölge, yazı ve hareket tokenları **yalnızca** `src/index.css` içinde tanımlanır.
- Bileşenlerde sabit renk (`#...`, `rgb(...)`, `bg-[#...]`, `text-red-500` gibi palet dışı sınıf) yazılmaz; yalnızca token tabanlı sınıf/değişken kullanılır.
- Yeni token gerekiyorsa `index.css`'e (açık ve koyu tema birlikte) eklenir ve `docs/DESIGN.md` güncellenir.
- Metin kontrastı en az 4.5:1'dir; iki temada da doğrulanır.

### 7.6 i18n anahtar kuralları
- Kullanıcıya görünen her metin i18next üzerinden gelir; JSX içinde sabit görünür metin yazılmaz (alt metin, `aria-label`, `title`, `placeholder` dahil).
- Çeviri dosyaları `frontend/src/locales/{tr,en}/<ns>.json` düzenindedir (ns: `common`, `studio`, `host`, `play`, `display`, `errors`). Anahtarlar **TR ve EN'de birlikte** eklenir; yalnızca birine eklenen anahtarla PR açılmaz. API hata kodları `errors.<kod>` anahtarıyla çevrilir.
- Anahtarlar `alan.öğe` biçiminde, küçük harf ve `snake_case`'dir: `host.controls.start_timer`; anlamdan türetilir, İngilizce metinden değil.
- Çoğul ve sayı için i18next çoğul kuralları kullanılır; metin birleştirmesi (`"Toplam " + n`) yasaktır, enterpolasyon (`{{count}}`) kullanılır.
- Çevrilen sabit olmayan veri (yönetici tarafından girilen soru metni) i18n dosyasına değil içerik verisine aittir; içerik dili yoksa bir yedek dil kuralı (şartnamede) uygulanır.
- Tarih/sayı biçimlendirmesi `Intl` ile yapılır, dilin yerel ayarıyla.
- Anahtar ekleme/silme sonrası `i18n-sync` ile TR/EN eşitliği doğrulanır (Bölüm 11).

**Dil ve terimler (TR metinler):**
- Yarışmacının telefonunda "sen" (katılım, oyun, yalnız orada çıkan hatalar), diğer her yerde "siz". İki yerde de çıkan hata metni hitapsız yazılır.
- Oyunu yöneten kişi **host**, ekranı **host ekranı**. "Sunucu" yalnız makine anlamındadır ve kullanıcı metninde geçmez (Yönetim paneli hariç).
- **Cevap** (yanıt değil), **grup** (takım değil), **salon ekranı** ("display" değil), **oyun** (quiz'in oynanışı), **etap** yalnız çok etaplı yarışmada.
- Boyut birimi KB/MB/GB yazılır. Teknik sınır (bayt, dosya türü) yalnız aşılınca söylenir.

### 7.7 Erişilebilirlik asgarileri
- Anlamsal HTML (`button`, `nav`, `main`, `h1..`) kullanılır; tıklanabilir `div` yasaktır.
- Her form alanının görünür veya programatik etiketi vardır; hata mesajı `aria-describedby` ile alana bağlanır.
- Tüm etkileşim klavyeyle yapılır; görünür odak halkası kaldırılmaz; modal açılınca odak içeri alınır, kapanınca tetikleyiciye döner, `Esc` kapatır.
- Dinamik güncellemeler (süre, sonuç açıldı) uygun yerde `aria-live` ile duyurulur; ancak her saniye değişen geri sayım duyurulmaz (eşik anlarında duyurulur).
- Bilgi yalnızca renkle verilmez (doğru/yanlış için simge veya metin de bulunur); `prefers-reduced-motion` saygı görür.
- Dokunma hedefi `play` ekranında en az 44x44 CSS pikseldir; etkileşimli görsellerde alternatif metin vardır; ses içeriğine metin karşılığı sunulur.

### 7.8 Performans (projeksiyon ekranı için)
- `display` ekranı salon ekranında uzun süre açık kalır: bellek sızıntısı olmaz (abonelikler, zamanlayıcılar, SSE akışı (`fetch` okuyucusu) temizlenir), kare düşüren iş yapılmaz.
- Animasyonlar `transform`/`opacity` ile yapılır; yerleşim tetikleyen animasyon (genişlik, üst konum) kullanılmaz; ağır animasyon `prefers-reduced-motion` ile kapanır.
- Puan tablosu gibi sık güncellenen listelerde yalnızca değişen satırlar yeniden çizilir (kararlı `key`, gerekçeli `memo`).
- Rotalar lazy yüklenir; `display`/`host`/`play` paketleri ayrıdır; `play` (telefon) paketi küçük tutulur.
- Medya (görsel/ses) için gelecek soruların URL'sini sızdıracağından preload yapılmaz; medya yalnızca soru gösterilince yüklenir, boyutu uygun sunulur ve akışı kesintiye uğratan blokaj yapılmaz.
- Yeniden bağlanma sonrası tüm ekran yeniden kurulmaz, yalnızca ilgili veri tazelenir.
- Performans iddiası ölçümle desteklenir (React Profiler / tarayıcı performans izi).

### 7.9 TypeScript sıkılığı
- `strict` açıktır; `any` yasaktır (gerekirse `unknown` + daraltma), `@ts-ignore` yasaktır, `@ts-expect-error` yalnızca gerekçe yorumuyla.
- API zarfı ve olay tipleri tek yerde tanımlanır; sunucudan gelen veri çalışma anında doğrulanır veya en azından tipli arayüzden geçirilir (cast ile değil).
- Birleşim tipler ve ayırt edici alan (`status`) kullanılır; `switch` kapsamlılığı (`never` kontrolü) sağlanır.
- `!` (non-null assertion) kullanılmaz; `as` yalnızca kaçınılamazsa ve yorumla.
- Dışa açık fonksiyonların dönüş tipi belirtilir; enum yerine birleşim (`'host' | 'players' | 'both'`) tercih edilir.
- Kullanılmayan değişken/import lint hatasıdır.

---

## 8. Test stratejisi

### 8.1 Hangi test ne zaman
| Tür | Ne zaman | Araç |
|---|---|---|
| Birim | Saf mantık: puanlama, durum geçişi tablosu, süre penceresi, doğrulayıcılar, yardımcılar | `go test`, Vitest |
| Entegrasyon | HTTP uç + servis + gerçek PostgreSQL; yetki, cevap sızıntısı, durum makinesi, yükleme | `go test` (test DB) |
| Bileşen | Etkileşimli bileşenler, form, erişilebilirlik, durum görünümleri | Vitest + Testing Library |
| e2e | Kritik kullanıcı yolları: host akışı, grup girişi → cevap → sonuç, üç ekran birlikte | Playwright |

- Alt katmanda yakalanabilecek hata e2e'ye bırakılmaz; e2e sayısı küçük ve kritik yollarla sınırlıdır.
- Go testleri tablo güdümlü (`t.Run` ile alt testler) yazılır; bağımsız alt testler `t.Parallel()` ile çalışır (paylaşılan DB'ye dokunmuyorsa).
- Testler uygulama ayrıntısını değil davranışı sınar; mock yalnızca dış sınırda (saat, dosya sistemi); repository sahte yapılıp servis testi "geçirildi" sayılmaz, kritik yollar gerçek DB ile sınanır.

### 8.2 TDD akışı
1. Önce başarısız test yazılır (kırmızı) ve beklenen nedenle düştüğü görülür.
2. Testi geçiren en küçük kod yazılır (yeşil).
3. Tekrar temizlenir (refactor), testler yeşil kalır.
4. Hata düzeltmede önce hatayı yeniden üreten test yazılır, sonra düzeltilir.

### 8.3 Zorunlu testler
- **Cevap sızıntısı testi:** Cevap açılmadan önce `play` ve `display` yanıtlarının (durum, soru, sonuç, yenileme uçları) ve SSE olaylarının doğru cevabı içermediği entegrasyon testiyle doğrulanır; her yeni uç/alan bu teste eklenir; test atlanamaz (`t.Skip` yasak).
- **Süre testleri:** Pencere içi kabul, pencere sonrası ret, sınır anı, host geçişiyle pencere kapanması ve çift gönderim; sahte saatle (gerçek `Sleep` yok) yazılır.
- **Durum makinesi:** Her geçerli geçiş ve her geçersiz geçiş (409) tablo testiyle kapsanır; çift gönderim idempotenttir.
- **Yetki:** Her uç için doğru rol (2xx), yetersiz rol (403) ve kimliksiz (401) testlenir.
- **Puan olayları:** Düzeltme/geri alma yeni olay ekler; satır silinmez/güncellenmez.
- **Yükleme:** Yanlış tür, aşırı boyut, yol gezinmesi, sahte uzantı reddedilir.
- **Eşzamanlılık:** Zamanlayıcı haritası, kilit ve hub testleri `go test -race` ile çalışır; sızıntı ve yavaş abone senaryosu içerir.

### 8.4 Sahte saat
- `Clock` arayüzünün test uygulaması elle ilerletilir (`Advance(d)`); testlerde `time.Sleep` ile bekleme yasaktır.
- Frontend'de geri sayım testleri Vitest sahte zamanlayıcılarıyla yapılır; sunucu bitiş anı enjekte edilir.

### 8.5 Test veritabanı kuralı
- Entegrasyon testleri ayrı bir test veritabanına bağlanır (`TEST_DATABASE_URL`); veritabanı adı `_test` ile bitmiyorsa testler başlamadan reddeder.
- Geliştirme veya canlı veritabanına test yazdırılmaz; temizlik her testte kendi verisini kurup siler (transaction geri alma veya tablo temizliği).
- Testler birbirine sıra bağımlılığı olmadan çalışır; paylaşılan DB'ye dokunan paketler `-p 1` ile çalıştırılır.
- Canlı/çalışan API'ye tüm tabloları sıfırlayan uç çağırtılmaz; böyle bir uç projede açılırsa varsayılanı kapalı ve onay ister.

### 8.6 Kapsam hedefleri
- Backend `services` ve durum makinesi paketlerinde satır kapsamı en az %80; güvenlik ve süre mantığında dallar tamamen kapsanır.
- Frontend'de mantık içeren kancalar ve etkileşimli bileşenler için kapsam %70+ hedeflenir; salt sunum bileşenleri için zorunlu değildir.
- Kapsam yüzdesi hedef değil göstergedir: kritik yol testsizse yüzde yüksek olsa da eksik sayılır.
- Kararsız (flaky) test yeniden deneme ile gizlenmez; kök neden bulunur veya test karantinaya alınıp bilet açılır.

---

## 9. Git

- Öneri (kullanıcı onayı bekliyor): Dal adı `<tür>/<kısa-aciklama>` küçük harf, kebab-case; türler `feat`, `fix`, `refactor`, `docs`, `test`, `chore` (örn. `feat/host-reveal-answer`). Doğrudan `main`'e commit atılmaz.
- Öneri: Dallar kısa ömürlüdür ve `main`'den açılır; uzun süren iş küçük, birleştirilebilir parçalara bölünür.
- Öneri (kullanıcı onayı bekliyor): Commit biçimi Conventional Commits'tir: `<tür>(<kapsam>): <özet>`; özet emir kipinde, nokta yok, en çok ~50 karakter; kapsamlar örn. `api`, `ui`, `db`, `realtime`, `auth`, `i18n`.
- Gövde "ne"yi değil "neden"i anlatır; kırıcı değişiklik `!` veya `BREAKING CHANGE:` altbilgisiyle belirtilir.
- Bir commit bir mantıksal değişikliktir; commit'te derlenmeyen veya testi kıran durum bırakılmaz.
- **Sürüm notu:** kullanıcının fark edeceği her değişiklik (yeni özellik, görünür düzeltme, davranış değişikliği) PR açılmadan önce `frontend/release-notes/<kısa-konu>.json` dosyasına TR ve EN olarak yazılır (`{"tr": [...], "en": [...]}`, madde sayıları eşit). Sürüm numarası ve tarih yazılmaz; her PR kendi dosyasını ekler. İç değişiklikler (refactor, test, CI, doküman) yazılmaz. Maddeler son kullanıcı dilindedir, kısa ve teknik terimsizdir. Denetim: `npm --prefix frontend run test:release`.
- **Sürüm:** `main`'e birleşen iş siteyi değiştirmez. Bekleyen notları tek sürüm PR'ı toplar (`release/next`, Actions açar ve günceller); `VERSION` ve `changelog.ts`'i yalnız o değiştirir. Birleşince yayınlanır, `vYYYY.AA.N` etiketi yayından sonra kendiliğinden atılır (DEPLOY §11). Sürüm biçimi `YYYY.AA.N`; kod adı aya aittir (2026.12.* = Cetvel), yeni ayın adı `frontend/scripts/release.mjs` içindeki listeden gelir.
- Öneri: Birleştirmeden önce yerel geçmiş toparlanır (anlamsız "wip/fix" commit'leri birleştirilir); paylaşılmış dalda geçmiş yeniden yazılmaz.

PR kontrol listesi:
- [ ] Amaç ve kapsam açık; tek konu.
- [ ] Bölüm 11 "Bitti tanımı" maddeleri tamam.
- [ ] Yeni/değişen davranış için test var; cevap sızıntısı ve süre testleri etkilendiyse güncellendi.
- [ ] Sözleşme/şema değiştiyse `docs/PROJECT_CONTEXT.md` güncellendi.
- [ ] Çeviri anahtarları TR ve EN'de birlikte.
- [ ] Sabit renk yok; token yalnızca `index.css`'te.
- [ ] Sır, `.env`, PIN, yükleme dosyası yok.
- [ ] `docs/DEVLOG.md` girdisi eklendi; ROADMAP durumu gerekiyorsa güncellendi.
- [ ] Kullanıcıya görünen değişiklikse `frontend/release-notes/` altına sürüm notu TR/EN eklendi (§9).
- [ ] Ekran değişikliğinde ekran görüntüsü veya tarayıcıda doğrulama notu var.

Commit edilmeyecekler: `.env` ve türevleri, `JWT_SECRET`, yönetici şifreleri, host PIN'leri, `/uploads` içeriği ve gerçek kullanıcı verisi, derleme çıktıları (`dist/`, derlenmiş ikili), `node_modules`, yerel veritabanı dökümleri, editör/OS dosyaları, kimlik bilgisi içeren `.claude/settings.local.json`, test çıktıları ve kapsam raporları.

---

## 10. Alt ajan çalışma kuralları

- Bağımsız işler paralel alt ajanlarla yürütülür; birbirine bağımlı iş sırayla yapılır.
- Dosya sahipliği: bir dosyaya aynı anda yalnızca bir ajan yazar; sahiplik her ajan prompt'unda dosya/klasör yoluyla açıkça yazılır ve "yalnızca bu dosyalara yaz" denir.
- Paralel bölme sınırları: backend/frontend, ayrı özellik klasörleri veya ayrı doküman dosyaları doğal sınırlardır; ortak dosyalara (`index.css`, i18n sözlükleri, rota tablosu, `go.mod`, `package.json`) dokunacak iş tek ajana verilir veya sırayla yapılır.
- Ajan prompt'u kendi kendine yeterlidir: hedef, okunacak dosyalar, yazılacak dosyalar, yasaklar, beklenen çıktı ve doğrulama komutu bulunur.
- Model seçimi `CLAUDE.md` ile aynıdır: **opus** mimari, durum makinesi, eşzamanlılık, güvenlik, şartname ve zor hata ayıklama; **sonnet** standart uygulama, ekranlar, testler, dokümantasyon, kod inceleme; **haiku** mekanik ve küçük işler (taşıma, boilerplate, liste/çeviri doldurma, DEVLOG girdisi).
- Yalnızca Claude kullanılır; `antigravity` ve genel `ecc` eklentileri bu projede kapalıdır, projeye özel `.claude/` skill'leri kullanılır.
- Ajan raporu kanıt değildir: diff'i oku, testi/derlemeyi kendin çalıştır, raporda "yapıldı" denen dosyanın gerçekten değiştiğini doğrula, sonra kabul et.
- Ajan kendi alanı dışına yazmışsa değişiklik geri alınır ve sahibine yönlendirilir.
- PR'a giden işi yapan ajan, kullanıcıya görünen değişiklik için sürüm notunu da yazar (§9); ana oturum PR'dan önce notun varlığını denetler.
- Öneri: Ajan commit/push/dağıtım yapmaz; bunlar onay gerektirir ve ana oturumda yapılır.
- Ajanlar yalnızca kendi görev tanımındaki skill'leri çağırır; güvenlik ve eşzamanlılık değişikliği incelemesi ayrı bir ajanla (veya ikinci bir geçişle) yapılır.

---

## 11. "Bitti" tanımı

Bir iş şu maddelerin hepsi sağlanmadan bitmiş sayılmaz ve bildirilmez:

1. **Build:** `cd backend && go build ./...` ve `npm --prefix frontend run build` hatasız.
2. **Tip:** TypeScript tip denetimi hatasız (`strict`); `go vet ./...` temiz.
3. **Lint:** Go ve frontend lint/biçim denetimleri temiz; yeni uyarı eklenmedi.
4. **Test:** `cd backend && go test ./...` (eşzamanlılık değişikliğinde `-race` ile), `npm --prefix frontend test` yeşil; ilgiliyse e2e (`npm --prefix frontend run test:e2e`) yeşil. Yeni davranış için önce başarısız olan test eklendi.
5. **Zorunlu testler:** cevap sızıntısı ve süre testleri çalıştı ve geçti (etkilenen yüzeyde).
6. **i18n:** Yeni/değişen anahtarlar TR ve EN'de birlikte var, eksik/artık anahtar yok (`i18n-sync` ile doğrulandı).
7. **Tasarım:** Sabit renk yok; token yalnızca `src/index.css`'te; kontrast 4.5:1.
8. **Erişilebilirlik:** Klavye ile kullanılabilir, etiketler ve odak doğru (ekran değiştiyse).
9. **El ile doğrulama:** Arayüz değişikliği tarayıcıda gerçekten çalıştırıldı; ilgili üç ekran (display/host/play) için etkilenenler görüldü, konsolda hata yok; süre ve SSE davranışı gözlendi. Doğrulanamayan şey açıkça "doğrulanmadı" diye raporlanır.
10. **Doküman:** Sözleşme/şema/kural değiştiyse `docs/PROJECT_CONTEXT.md`, `docs/DESIGN.md` veya bu belge; `docs/DEVLOG.md` girdisi güncel; ROADMAP durumu doğru.
11. **Güvenlik:** Bölüm 5.1 listesi (cevap sızıntısı) ve sır/yükleme kontrolleri uygulanan değişiklik için tarandı.
12. **Rapor:** Ne değişti, nasıl doğrulandı (komut ve sonuç), neyin yapılmadığı/açık kaldığı dürüstçe yazıldı.
