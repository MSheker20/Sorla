# Keşfet — Plan (2026-12-26)

Hesaplar quizlerini **Keşfet**'te herkese açar, başka hesaplar bunları inceler, dener ve kendi hesabına kopyalar. Yanında bunu yönetmek için gereken görevler (üye, moderatör, site sahibi), hesap paketleri, bildirme ve kaldırma gelir.

Çalışma zamanı (durum makinesi, puan, host/display/play, SSE) **değişmez**. Değişenler: hesap (görev, paket), quiz (paylaşım alanları), demo (kaynağı başka hesabın quizi olabilir).

`AS-n` işareti, sondaki [Açık sorular](#açık-sorular) maddesidir. İşaretli davranış henüz karar değildir; metinde yazan, önerilen hâlidir ve kullanıcı onaylamadan kodlanmaz.

## Kararlar

| # | Karar (kullanıcı, 2026-12-26) |
|---|---|
| X1 | **Keşfet stüdyo menüsündedir**, yalnız giriş yapan hesap görür. Herkese açık sayfası, bağlantıyla paylaşımı yoktur. |
| X2 | **Quiz "Özel" ya da "Herkese açık"tır.** Varsayılan ve bütün mevcut quizler özeldir. Paylaşım onay beklemez, hemen yayına girer. |
| X3 | **Hep güncel hâli görünür.** Paylaşırken kopya alınmaz; sahibin düzenlemesi Keşfet'e hemen yansır. |
| X4 | **Kartta hesap adı yazar, e-posta hiçbir yerde yazmaz.** Hesap adını kişinin kendisi ve site sahibi değiştirir. |
| X5 | Paylaşırken sabit listeden bir **kategori** ve bir **kitle** seçilir. Kitle: Çocuk, Ortaokul, Lise, Yetişkin, Herkes. Kategori: Tarih, Bilim, Müzik, Film, Spor, Genel kültür ve devamı (AS-1). |
| X6 | Keşfet'te arama, süzgeç ve sıralama vardır; "en çok eklenen" sıralamalardan biridir. Kartta quizin kaç kez eklendiği yazar. |
| X7 | **Önizleme salt okunurdur.** Cevaplar ancak "Cevapları göster" ile gelir. |
| X8 | **Quizin tamamı ya da seçilen sorular kopyalanır.** Kopya bağımsızdır: kaynağın sonraki düzenlemesi, kaldırılması ya da silinmesi onu etkilemez. Medya da kopyalanır ve kopyalayanın kotasından düşer. |
| X9 | **Özel tema kopyalanmaz:** varsayılan temaya döner ve bu söylenir. Sistem temaları korunur. |
| X10 | Keşfet'teki quiz **kopyalanmadan canlı demoda denenebilir.** |
| X11 | **"Bildir" ilk sürümdedir**; sebep seçilir. Bildirenin kimliği quiz sahibine gösterilmez. Kaldırılan quizin sahibi sebebi görür. |
| X12 | **Keşfet'ten kaldırma kilitler:** sahibi quizi yeniden açamaz, kilidi yalnız site sahibi açar. Quiz sahibinde kalır, düzenlenir ve oynanır. |
| X13 | **"Tamamen sil" ayrı bir işlemdir**, yalnız site sahibindedir: quiz oyunları ve sonuçlarıyla silinir, onay için quizin adı yazılır. Açık oyun ya da yarışma kullanımı silmeyi bugünkü gibi engeller. |
| X14 | **Görev ve paket ayrıdır.** Görev: üye, moderatör, site sahibi. Paket yalnız sınırları belirler. |
| X15 | **Moderatör** bildirimleri görür ve kapatır, quizi Keşfet'ten kaldırır, hesabın paylaşma yetkisini 7 ya da 30 gün kapatır. Kilidi açamaz, tamamen silemez, hesap ve paket yönetemez; özel quiz, sonuç ve e-posta göremez. Her işlemi Son işlemler'e yazılır. |
| X16 | **Paketler:** aşağıdaki tablo. Sayılar öneridir ve kodda tek yerde sabittir. Mevcut hesaplar Standart olur, hak kaybetmez. |
| X17 | **Hesaba istisna verilebilir;** kalıcı ya da süreli. Süreli olan dolunca kendiliğinden kalkar. |
| X18 | **Paylaşma yetkisi kapanınca** hesabın bütün paylaşımları gizlenir, yetki geri gelince yeniden görünür. |
| X19 | Alanı küçülen hesabın dosyası silinmez, yalnız yeni yükleme durur. Sınır değişince süren oyun kesilmez. |

**Paketler**

| Paket (`users.plan`) | `explore` | `share` | `media_quota_mb` | `open_games` | `teams_per_game` |
|---|---|---|---|---|---|
| Kısıtlı (`limited`) | 1 | 0 | 100 | 1 | 20 |
| Standart (`standard`) | 1 | 1 | `MEDIA_QUOTA_MB` (varsayılan 500) | sınırsız | 100 |
| Güvenilir (`trusted`) | 1 | 1 | 1024 | sınırsız | 100 |
| Kurum (`institution`) | 1 | 1 | 3072 | sınırsız | 100 |

`teams_per_game` var olan ürün sınırlarını yükseltmez: hazır gruplu oyun yine en çok 40, açık giriş en çok 100 gruptur (PC §3.6).

## Veri modeli

**`users`** (yeni sütunlar)
- `duty` VARCHAR(16) NOT NULL DEFAULT `member`; CHECK ∈ (`member`,`moderator`). Site sahibi `is_platform_owner` ile kalır; `duty` onun yetkisini değiştirmez.
- `plan` VARCHAR(16) NOT NULL DEFAULT `standard`; CHECK ∈ (`limited`,`standard`,`trusted`,`institution`).

**`account_overrides`** (istisna ve kısıtlama)

| Alan | Kural |
|---|---|
| `user_id` | FK → `users.id` |
| `capability` | CHECK ∈ (`explore`,`share`,`media_quota_mb`,`open_games`,`teams_per_game`) |
| `value` | INTEGER NULL; `explore`/`share` için 0 ya da 1. NULL yalnız `open_games`'te geçerlidir: sınırsız |
| `expires_at` | NULL = kalıcı kayıt; dolu = süreli kayıt |
| `reason` | NULL olabilir, en çok 200 karakter |
| `created_by`, `created_at` | kaydı yazan hesap ve zaman |

- Hesap ve yetki başına en çok bir kalıcı ve bir süreli kayıt durur; yenisi aynı türdekinin yerine geçer.
- **Geçerli değer** = süresi dolmamış süreli kayıt → yoksa kalıcı kayıt → yoksa paketin değeri. Her istekte hesaplanır. Dolan kaydı kaldıran bir zamanlayıcıya gerek yoktur.

**`quizzes`** (yeni sütunlar)

| Alan | Kural |
|---|---|
| `visibility` | VARCHAR(8) NOT NULL DEFAULT `private`; CHECK ∈ (`private`,`public`) |
| `category` | VARCHAR(24) NULL; sabit liste: `history`, `science`, `music`, `film`, `sports`, `general` ve devamı (AS-1) |
| `audience` | VARCHAR(16) NULL; `child`, `middle_school`, `high_school`, `adult`, `everyone` |
| `shared_at` | TIMESTAMPTZ NULL; ilk paylaşım anı. Kapatıp açmak değiştirmez: quiz "en yeni" sıralamasında bu yolla öne çıkarılamaz |
| `removed_at`, `removed_by`, `removed_reason`, `removed_note` | Kilit. `removed_at` doluysa quiz kilitlidir. `removed_by` FK → `users.id` RESTRICT; sahibine gösterilmez |

- CHECK: `visibility = 'public'` ise `category`, `audience` ve `shared_at` dolu, `removed_at` NULL ve `is_demo` false.
- Kaldırma `visibility`'yi `private` yapar ve kilidi yazar. Kategori ve kitle kalır.
- Kısmi indeks: (`shared_at DESC`, `id`) WHERE `visibility = 'public'`.
- Bu alanlar `updated_at`'i ilerletmez; stüdyo listesinin sırası değişmez.

**`quiz_copies`**: `id`, `source_quiz_id` (FK CASCADE), `account_id` (FK → `users.id`), `request_id`, `result_quiz_id` (FK yok; kopya silinebilir), `created_at`. UNIQUE(`account_id`, `request_id`): çift tıklama ikinci kopya açmaz. Eklenme sayısı bu tablodan sayılır (AS-4), ayrı sayaç sütunu yoktur.

**`quiz_reports`**: `id`, `quiz_id` (FK CASCADE), `quiz_title` (bildirim anındaki başlık), `reporter_id` (FK → `users.id`), `reason`, `note` NULL, `created_at`, `closed_at` NULL, `closed_by` NULL, `outcome` NULL ∈ (`dismissed`,`removed`). Kısmi UNIQUE(`quiz_id`, `reporter_id`) WHERE `closed_at IS NULL`.

**`games.demo_owner_id`**: UUID NULL, FK → `users.id`. Yalnız başka hesabın quizinden açılan demoda dolu: demoyu açan hesap. CHECK: doluysa `is_demo` true.

**`platform_events`**: yeni işlemler `quiz_removed`, `quiz_unlocked`, `quiz_deleted`, `reports_dismissed`, `share_suspended` (`action` en çok 24 karakterdir). `account_id` quizin sahibidir, `actor_id` işlemi yapandır. `detail` JSONB NULL eklenir: `{quiz_id, reason, days}`. Quiz başlığı ve bildiren hesap yazılmaz; tablo değişmezdir, sonradan silinemez. 1. adımın işlemleri: `name_changed`, `duty_changed`, `plan_changed`, `override_set`, `override_removed`.

**Görünürlük kuralı** tek bir repository süzgecidir; liste, önizleme, cevaplar, kopyalama, bildirme ve demo aynısını kullanır:

> `visibility = 'public'` ve sahibinin geçerli `share` değeri 1 ve sahibi dondurulmamış (AS-10)

Yetkinin süresi istek anında değerlendirildiği için paylaşımlar kısıtlama bitince kendiliğinden geri gelir; `quizzes` satırlarına dokunulmaz.

## API

### Hesap, görev ve paket (1. adım; sözleşme sabittir)

| Yöntem | Yol | Rol | Not |
|---|---|---|---|
| PUT | `/me/name` | admin | `{name}` → `{}`; 1–80 rune |
| GET | `/me` | admin | `duty`, `plan`, `capabilities` eklenir. `capabilities` beş yetkinin geçerli değeridir (`explore` ve `share` true/false); `open_games` sınırsızsa `null` |
| PATCH | `/admin/accounts/:id` | owner | `{name?, duty?, plan?}` |
| PUT | `/admin/accounts/:id/overrides/:capability` | owner | `{value, expires_in_days?, reason?}`; gün verilirse süreli, verilmezse kalıcı kayıt |
| DELETE | `/admin/accounts/:id/overrides/:capability?kind=permanent\|temporary` | owner | Kalan kayda ya da pakete döner |

Hepsi `platform_events`'e yazar.

### Paylaşma (quiz sahibi)

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| PUT | `/quizzes/:id/sharing` | admin | `{visibility, category?, audience?}` → quiz. `public` için ikisi de zorunlu. `private` her zaman serbesttir, `share` yetkisi istemez | 400 `validation_failed`, 403 `capability_disabled`, 409 `quiz_share_locked`, 422 `quiz_not_ready` (AS-5) |

`GET /quizzes` öğesine ve `GET /quizzes/:id`'ye `sharing` eklenir: `{status, category, audience, copy_count, removed_reason, removed_note}`. `status`: `private`, `public`, `hidden` (paylaşılmış ama hesabın yetkisi kapalı), `removed` (kilitli). Kaldıranın ve bildirenin kimliği, açık bildirim sayısı bu yanıtta yoktur.

### Keşfet

Rol: admin JWT + geçerli `explore` yetkisi; yoksa 403 `capability_disabled` (kod adı 1. adımda kesinleşir). Görünürlük kuralına uymayan quiz 404 `not_found`: özel, gizli, kaldırılmış ve hiç var olmamış quiz ayırt edilemez.

| Yöntem | Yol | İstek → Yanıt | Hatalar |
|---|---|---|---|
| GET | `/explore/quizzes` | `?q=&category=&audience=&locale=&sort=recent\|most_added&limit=&cursor=` (AS-7) → `{items, next_cursor}` | 400 `validation_failed` |
| GET | `/explore/quizzes/:id` | → kart alanları + `description`, `questions`, `slides` (salt okunur, doğru cevapsız) | 404 |
| GET | `/explore/quizzes/:id/answers` | → `[{question_id, correct_option_ids, correct_value, explanation}]` | 404 |
| POST | `/explore/quizzes/:id/copy` | `{request_id, question_ids?, target_quiz_id?}` → `{quiz_id, question_count, missing_media, theme_reset}`, 201; aynı `request_id` ile 200 + aynı `quiz_id` | 400 `validation_failed` (bu quizin olmayan ya da yinelenen soru, boş liste, `question_ids` olmadan `target_quiz_id`), 404 (kaynak ya da başka hesabın hedefi), 409 `storage_quota`, 409 `question_limit`, 429 |
| POST | `/explore/quizzes/:id/reports` | `{reason, note?}` (AS-8) → `{}`, 201; açık bildirimi olan hesap için 200, yeni kayıt açılmaz | 400, 404, 429 |
| POST | `/demo` | Var olan uç: `quiz_id` artık Keşfet'te görünen bir quiz de olabilir | 404, 422 `quiz_not_ready` |

- **Kart öğesi:** `{id, title, account_name, category, audience, content_locales, default_locale, question_count, copy_count, cover_url, first_question, theme, shared_at, mine}`. `first_question` stüdyo kartındaki gibi doğru şık taşımaz.
- **`theme`:** sistem teması kimliği ya da `null` (AS-6).
- `most_added` imleci (`copy_count`, `id`) taşır. Sayı sayfalar arasında değişirse öğe yinelenebilir; istemci kimliğe göre ayıklar.

### Bildirimler (moderatör ve site sahibi)

Yeni ara katman `RequireModerator`: admin JWT + (`duty = 'moderator'` ya da `is_platform_owner`). İkisi de her istekte kullanıcı satırından okunur. Başka hesap 404 alır (site sahibi uçlarındaki desen).

| Yöntem | Yol | Rol | İstek → Yanıt | Hatalar |
|---|---|---|---|---|
| GET | `/moderation/reports` | moderator | `?status=open\|closed&limit=&cursor=` → quiz başına bir öğe: `{quiz_id, title, account_name, visible, reports: [{reason, note, created_at}]}`. `title` bildirim anındaki başlıktır (AS-9) | — |
| POST | `/moderation/quizzes/:id/dismiss-reports` | moderator | → `{}`; quizin açık bildirimlerini `dismissed` olarak kapatır | 404 |
| POST | `/moderation/quizzes/:id/remove` | moderator | `{reason, note?}` → `{}`; kaldırır, kilitler, açık bildirimleri `removed` olarak kapatır. Zaten kilitliyse hiçbir şey yazmaz | 400, 404 |
| POST | `/moderation/quizzes/:id/suspend-sharing` | moderator | `{days: 7 \| 30, reason?}` → `{expires_at}`; quizin **sahibine** süreli `share = 0` kaydı yazar | 400, 404, 409 `suspension_longer` (AS-15) |
| GET | `/admin/explore/removed` | owner | → kilitli quizler: `[{quiz_id, title, account_name, removed_at, removed_by_name, reason, note}]` | — |
| POST | `/admin/quizzes/:id/unlock` | owner | → `{}` (AS-13) | 404 |
| DELETE | `/admin/quizzes/:id` | owner | `{confirm_title}` → `{}` | 400 `confirmation_mismatch`, 409 `game_open`, 409 `quiz_in_competition`, 404 |

- **Kapsam:** moderatör uçları yalnız Keşfet'te görünen, kilitli ya da bildirimi olan quizde çalışır; `/admin/quizzes/:id` yalnız paylaşılmış ya da kilitli quizde. Öbür kimlikler 404'tür: hiç paylaşılmamış özel quizin varlığı bile sızmaz.
- Kısıtlama hesap kimliğiyle değil quiz üzerinden verilir. Moderatör yanıtlarında hesap kimliği ve e-posta yoktur.
- Site sahibinin silme hatalarında gövde boştur: kendi hesabında dönen `game_id` ve `competitions` burada **dönmez**, yarışma başlıkları özel içeriktir.
- `GET /admin/events` öğesine `actor_name` ve `detail` eklenir; işlemi site sahibi mi moderatör mü yaptı görülür. Moderatör bu listeyi göremez.

### Hız sınırı

Kopyalama: hesap başına 10/dk ve aynı anda tek kopya (geri yüklemeyle ortak kilit, ikincisi 429). Bildirme: hesap başına 10/dk. Diğerleri "diğer admin uçları" kovasındadır (300/dk).

## Kopyalama akışı

`backup.go` içeriği başka hesaba taşımayı zaten biliyor; zip'e gerek kalmadan aynı parçalar kullanılır.

1. Görünürlük denetlenir. İçerik tek transaction'da, quiz satırı `FOR SHARE` kilitliyken okunur (`PrepareBackup`'ın topladığı manifest). Yarım düzenleme kopyalanmaz.
2. `question_ids` verilmişse manifest o sorulara indirilir; sıra kaynaktaki sıradır.
3. Medya kopyalayanın kütüphanesine eklenir. Aynı içerik (SHA-256) hesapta varsa yeniden kullanılır ve kotadan düşmez. Dosya bayt bayt kopyalanır, yeniden kodlanmaz (JPEG her kopyada bozulurdu, SHA eşleşmezdi). Yeni `storage_key` üretilir.
4. Quiz, sorular, şıklar, girişler ve slaytlar yeni kimliklerle tek transaction'da yazılır; `quiz_copies` satırı da oradadır. Hata olursa kopya ve bu istekte eklenen medya geri alınır.

Koddan gelen üç tuzak:
- **Tema adla eşlenmemeli.** Yedek temayı adıyla taşır ve `themesByName` hesabın kendi temalarına da bakar: kopyalayanda aynı adlı özel tema varsa ona bağlanırdı. Kopyada yalnız `owner_id IS NULL` temalar, kimliğiyle korunur; quiz, soru ve slayt temalarının üçü için de geçerlidir. Biri bile düşerse `theme_reset: true`.
- **92 MiB sınırı** zip içindir, kopyada uygulanmaz; sınır kotadır.
- `original_name` ve medya etiketi (`label`) kopyalanmaz; sahibin özel notu olabilir. Yedek etiketi taşır, kopya taşımaz.

Kopyalanan: başlık, açıklama, diller, cevap modu, oyuncu girişi, `options_with_timer`, `grand_final`, kapak, soruların bütün alanları, slaytlar. Kopyalanmayan: paylaşım alanları (kopya hep özeldir), oyunlar, sonuçlar, yarışmalar.

## Demo

Keşfet'ten açılan demo, var olan demodur (PC §3.3, S52, S53); quiz yine kopyalanmaz. Yeni olan, oyunun sahibinin quizin sahibi olmamasıdır. Bugün oyunun sahibi quizden okunur; düzeltilmezse demo **quiz sahibine** ait görünür, açan hesap kendi demosunu yönetemez.

- Sahip her yerde `COALESCE(games.demo_owner_id, quiz sahibi, yarışma sahibi)` olur: `OwnedGame`, `OwnedSession`, `ListDemoGames`, `RevokeOwnerSessions`.
- `deleteSource` demoları kaynağın sahibine göre arıyor; kaynağa göre aramalıdır. Yoksa quiz silinirken başka hesabın demosu `revoked` almadan CASCADE ile gider.
- Quiz sahibi bu demoyu hiçbir listede görmez, eklenme sayısı artmaz.
- Quiz sonradan özel yapılır ya da kaldırılırsa açık demo sürer (en çok 3 saat, süpürme). Quiz silinirse demo kapanır.
- Demo kaynağın medyasına bağlıdır ve medya silmeyi `media_in_use` ile engellerdi. Engel yalnız başka hesabın demosuysa o demo kapatılır, silme sürer; sahibi göremediği bir kullanımla karşılaşmaz.

## Sızıntı kuralları

Oyun içi sızıntı yasağı (PC §5) aynen sürer. Keşfet ona şunları ekler:

1. **Doğru cevap istenmeden gelmez.** Liste ve önizleme yanıtında `is_correct`, `correct_value`, `explanation` alanları hiç yoktur; arayüzde gizlemekle yetinilmez. Yalnız `/answers` taşır.
2. **E-posta ve hesap kimliği** Keşfet ve bildirim yanıtlarının hiçbirinde yoktur, yalnız hesap adı vardır.
3. **Paylaşılmayan hiçbir şey görünmez:** oyunlar, sonuçlar, son oynanma, yarışma kullanımı, medya etiketi ve özgün dosya adı, sahibin özel teması (AS-6).
4. **Bildirenin kimliği** quiz sahibinin hiçbir yanıtında yoktur. Sahip açık bildirimi değil, yalnız kaldırmayı ve sebebini görür.
5. **Ayırt edilemezlik:** görünmeyen quiz her uçta aynı 404'ü alır.
6. Yanıtlar ayrı DTO'larla üretilir ve anahtar izin listesiyle korunur (`leak_allowlist` deseni); stüdyonun quiz ve soru DTO'ları yeniden kullanılmaz.
7. Quiz metni, bildirim notu ve arama sözcüğü loglanmaz.

**Bilinen sınır:** medya dosyaları kimliksiz sunulur (PC §3.10). Quiz özel yapılsa da dosya adresini önceden almış biri dosyayı açabilir.

## Yetki denetimi

`ownerGuard`, eşlemesi olmayan `:id`'li admin rotasında açılışta panikler; bu koruma gevşetilmez. `/explore/quizzes/:id…` için ayrı bir kimlik türü (`AuthExplore`) ve görünürlük kuralını uygulayan kendi koruması eklenir, `/moderation` için `AuthModerator`. `RegisterUnavailable` listesine `/explore` ve `/moderation` girer.

## Kenar durumlar

| Durum | Davranış |
|---|---|
| Önizleme açıkken quiz özel yapıldı ya da kaldırıldı | Sonraki istek 404; arayüz "Bu quiz artık Keşfet'te değil" der. Başlamış kopya tamamlanır |
| Kopyalarken kota doldu | 409 `storage_quota`; quiz ve eklenen medya kalmaz |
| Kaynağın bir medya dosyası diskte yok | Kopya sürer, `missing_media` sayılır ve söylenir (yedekle aynı) |
| Seçilen soru o arada silindi | 400 `validation_failed`; kısmi kopya yok |
| Hedef quizde yer yok | 409 `question_limit`; hiçbiri eklenmez |
| Hedef quizin dilleri farklı | Metinler olduğu gibi eklenir; varsayılan dilde eksik kalan metni hazırlık kontrolü söyler (`missing_default_text`) |
| Paylaşma yetkisi kapalı hesap | `private` yapabilir, ama paylaşamaz ve kategori değiştiremez; paylaşımları `hidden` görünür |
| Bildirimden sonra sahibi quizi özel yaptı | Bildirim kalır, `visible: false`. Moderatör içeriği göremez ama kilitleyebilir ve kısıtlama verebilir |
| Bildirimden sonra sahibi quizi düzeltti | Moderatör güncel hâli görür; eski hâlin kopyası tutulmaz (X3) |
| İki moderatör aynı anda kaldırdı | Quiz satırı kilitlenir; ikincisi değişiklik yapmaz, ikinci kayıt yazılmaz |
| Kilitli quizin sahibi onu siliyor | Serbest; bildirimleri de gider, `platform_events` kaydı kalır |
| Kaldırılan ya da silinen quizin kopyaları | Kalır (X8). Kopya da sorunluysa ve paylaşılırsa ayrıca bildirilir |
| Paket Kısıtlı'ya indi | Paylaşımlar gizlenir, dosyalar ve açık oyunlar kalır; yeni oyun açık oyun sayısı sınırın altına inince açılır |
| Görevi ya da yetkisi alınan hesabın açık sayfası | Sonraki istek reddedilir; değerler JWT'de değildir |
| Yedekten yükleme | Quiz özel açılır; yedek dosyası paylaşım alanlarını taşımaz |
| Hesap adı değişti | Kartlarda hemen yeni ad görünür; ad kopyalanıp saklanmaz |

## Testler (bitiş ölçütü)

- **Kiracı testi** (`tenant_test.go`) bozulmadan geçer. Ek olarak B hesabı, A'nın özel, gizli, kilitli ve dondurulmuş hesaba ait quizleriyle her `/explore` ucunu çağırır: hepsi aynı 404, A'nın verisi değişmez. Rotalar router'dan alınır; yeni uç kendiliğinden taramaya girer.
- **İzin listesi:** her Keşfet ve bildirim yanıtının anahtarları birebir listeye eşittir. Değer taraması: önizlemenin ham baytlarında açıklama metni ve `is_correct`, hiçbir yanıtta e-posta ve bildiren adı yoktur.
- **Yetki tablosu:** üye, moderatör, site sahibi × her `/moderation` ve `/admin` ucu.
- **Yetkinin geçerli değeri:** paket, kalıcı, süreli, süresi dolmuş birleşimleri (sahte saatle); süre dolunca paylaşım satırına dokunulmadan geri görünür.
- **Kopya:** bütün soru tipleri, slaytlar ve medya; tekrar kopyada kota artmaz; kota aşımında iz kalmaz; aynı adlı özel temaya bağlanmaz; sistem teması üç düzeyde korunur; kaynak silinince kopya oynanır; aynı `request_id` tek quiz açar.
- **Demo:** açan hesap yönetir ve kapatır; quiz sahibi listede görmez ve 404 alır; quiz silinince `revoked` gider; başka hesabın demosu medya silmeyi engellemez; `L1`–`L10` Keşfet demosunda da geçer.
- **Kaldırma ve silme:** kilitliyken sahibi açamaz; moderatör açamaz ve silemez; silme hataları yarışma başlığı taşımaz; her işlem tam bir `platform_events` satırı yazar.
- **Migration:** `TestMigrateSQLMatchesAutoMigrate`; dolu veritabanında bütün quizler özel, bütün hesaplar `member` ve `standard`.
- **E2E:** A paylaşır → B bulur, dener, kopyalar, oynar → B bildirir → moderatör kaldırır → A sebebi görür.

## Adımlar

Main'e birleşen her PR yayına çıkar. Bu yüzden her adım tek başına yayınlanabilir; menü girişi ve paylaşma düğmesi, bildirme ve kaldırma hazır olmadan açılmaz.

1. **Görev, paket, sınırlar ve hesap adı (sunucu):** `users.duty`, `users.plan`, `account_overrides`, sınırların uygulanması, yukarıdaki hesap uçları. *(Ayrı oturumda sürüyor.)*
2. **Yönetim ve Hesap ekranları:** görev, paket, istisna, ad değiştirme; dolan sınırların iletileri.
3. **Paylaşma ve Keşfet okuma (sunucu):** quiz alanları, görünürlük süzgeci, `/quizzes/:id/sharing`, liste, önizleme, cevaplar, sızıntı ve kiracı testleri.
4. **Kopyalama ve demo (sunucu):** `quiz_copies`, kopya akışı, `games.demo_owner_id`.
5. **Bildirme ve kaldırma (sunucu):** `quiz_reports`, `RequireModerator`, kaldırma, kilit, tamamen silme, kayıtlar.
6. **Stüdyo ekranları:** Keşfet menüsü, kart ve önizleme, kopyalama, paylaşma penceresi, "Bildir", moderatörün bildirim listesi, site sahibinin kaldırılanlar listesi. Tek PR'da açılır.
7. **Kapanış:** e2e, erişilebilirlik ve arayüz denetimi, yardım sayfası, sürüm notu (TR+EN), DEVLOG.

Bağımlılık: 3 ve 4, 1'deki `share` ve kota değerlerini kullanır; 5, 3'ten sonra; 6, 3–5'ten sonra. 2, 1'den sonra her an yapılabilir.

## Kapsam dışı

Destek talebi (ticket), yarışma paylaşma, yorum ve puanlama, bağlantıyla paylaşma, giriş yapmadan görüntüleme. Şimdilik istenmeyen, bu yüzden yazılmayanlar: yazar sayfası, bildirim e-postası, belli sayıda bildirimde kendiliğinden gizleme.

## Açık sorular

Hiçbiri karara bağlanmadı. Öneri yalnız öneridir; sorunun adımı cevaplanmadan başlamaz.

| # | Soru | Öneri | Adım |
|---|---|---|---|
| AS-1 | Kategori listesinin tamamı nedir? | Sayılan altıya ek: Coğrafya, Edebiyat, Matematik, Teknoloji, Sanat, Dil, Diğer | 3 |
| AS-2 | Seçilen sorular nereye kopyalanır? | Kullanıcı seçer: yeni quiz (kaynağın adıyla) ya da kendi quizlerinden biri (sona eklenir) | 4 |
| AS-3 | Yalnız bazı sorular seçilince ara slaytlar da gelir mi? | Hayır; slaytlar yalnız quizin tamamı kopyalanınca gelir | 4 |
| AS-4 | "Kaç kez eklendi" neyi sayar? | Farklı hesapları; aynı hesabın ikinci kopyası ve sahibin kendisi sayılmaz, birkaç soru alan sayılır | 4 |
| AS-5 | Boş ya da eksik (oynanamayan) quiz paylaşılabilir mi? | Paylaşırken hayır (`quiz_not_ready`). Sonradan eksilirse Keşfet'te kalır | 3 |
| AS-6 | Sahibin özel teması önizlemede ve Keşfet demosunda görünür mü? | Hayır; varsayılan temayla gösterilir. Kopyalayan ne alacaksa onu görür, okul logosu da yayılmaz | 3, 4 |
| AS-7 | Arama nereye bakar, başka hangi süzgeç ve sıralama olur, hangisi varsayılan? | Başlık ve hesap adı; süzgeçler kategori, kitle ve dil; sıralamalar "en yeni" (varsayılan) ve "en çok eklenen" | 3 |
| AS-8 | Bildirme sebepleri nelerdir, not yazılabilir mi? Kaldırırken aynı liste mi kullanılır? | Yanlış bilgi, uygunsuz içerik, telif hakkı, kişisel bilgi, reklam/spam, diğer; isteğe bağlı kısa not (300). Kaldırmada aynı liste, not sahibine gösterilir | 5 |
| AS-9 | Moderatör ve site sahibi bildirenin adını görür mü? | Moderatör hayır, site sahibi evet (kötüye kullanımı ayıklamak için) | 5 |
| AS-10 | Dondurulmuş hesabın paylaşımları görünür mü? | Hayır; hesap açılınca geri gelir | 3 |
| AS-11 | Kişi kendi quizini Keşfet'te görür mü? | Evet, "Senin" işaretiyle; kopyalama ve bildirme düğmeleri çıkmaz | 3, 6 |
| AS-12 | Kopyalanan quiz yeniden paylaşılabilir mi, kaynağı yazar mı? | Paylaşılabilir ve kaynak yazılmaz (kopya bağımsızdır). Aynı quizin çoğalması kabul edilir | 3 |
| AS-13 | Site sahibi kilidi açınca quiz kendiliğinden yayına döner mi? | Hayır; özel kalır, sahibi isterse yeniden paylaşır | 5 |
| AS-14 | Kaldırılmış quizin içeriğini kim görebilir? | Yalnız site sahibi, kilitli kaldığı sürece ve salt okunur: kilidi açmaya karar vermek için gerekir. Bunun ucu cevaptan sonra eklenir | 5 |
| AS-15 | Moderatörün sınırı: site sahibine ya da başka moderatöre işlem yapabilir mi, verdiği kısıtlamayı kaldırabilir mi, daha uzun bir kısıtlama varsa ne olur? | Görevlilerin quizini kaldırabilir, paylaşma yetkisini kapatamaz. Kısıtlamayı yalnız site sahibi kaldırır. Daha uzun süreli kayıt kısalmaz (`suspension_longer`) | 5 |
| AS-16 | "Tamamen sil" quizin görsel ve seslerini de siler mi? | Evet, yalnız başka yerde kullanılmayanları. Bugün quiz silmek medyayı kütüphanede bırakır ve adresi açık kalır | 5 |
| AS-17 | Kısıtlı hesabın grup sınırı (20) demoda da geçerli mi, demo açık oyundan sayılır mı? | İkisi de hayır; demo iz bırakmaz ve hesap sayılarına girmez (S53) | 1, 4 |
| AS-18 | Adı e-posta biçiminde olan hesap ne olur? | Kart e-postayı göstermiş olurdu (X4): ad düzeltilmeden paylaşamaz | 3 |
