# Sorla — Geliştirme Günlüğü (DEVLOG)

> Bu dosya **ne yaptığımızı** ve **neden öyle yaptığımızı** kayıt altında tutar.
> Kullanım: Her anlamlı adım veya karar sonrası **en üste** yeni bir girdi eklenir (en yeni en üstte). Tarih biçimi `YYYY-MM-DD`.
> Girdi düzeni: **Yapılanlar**, varsa **Kararlar**, gerekiyorsa **Açık konular**.

---

## 2026-12-30 — Geri bildirim penceresi

**Yapılanlar:** stüdyo menüsü, yardım, hata sayfası ve host'un oyun sonu ekranından açılan geri bildirim penceresi; Yönetim'de "Geri bildirim" sekmesi, site sahibine ve yazana zil bildirimi (S75, PC §3.2g). Pencere `features/feedback` içindedir ve ilk açılışta yüklenir.
**Kararlar:** pencere kipli değildir; kullanıcı arkadaki sayfaya bakarak yazabilir. Yalnız yol kaydedilir, sorgu ve `#` parçası sunucuda da reddedilir.

## 2026-12-30 — Quiz ayarları kendiliğinden kaydedilir

**Yapılanlar:** ayarlar formundan Kaydet düğmesi kalktı (`QuizAutosaveForm`, `useAutosave`); alanlar oluşturma ve yarışma formlarıyla ortak kalır (`QuizFields`).
**Neden:** UX incelemesi: soru editörü kendiliğinden kaydederken ayarlar düğme bekliyordu.
**Kararlar:** ayrılırken bekleyen değişiklik önce yazılır, yazılamazsa sorulur. Paylaşım, yarışma ve oluşturma formları düğmeli kalır.

## 2026-12-28 — Telefon durumu bir kez hesaplanır

**Yapılanlar:** (1) açık girişte katılım, telefonları yalnız sıralama görünürken uyandırır; (2) aynı anda gelen `/play/state` istekleri tek hesabı paylaşır (`controllers/batcher.go`, `services.PlayShared`); (3) sıralama görünmeyen ekranlarda telefona yalnız kendi puan satırı gider. Ayrıntı PC §7.3, §8.10.
**Neden:** canlıda 100 oyuncuyla durum p95 1,8 sn, katılımda CPU %96 idi; her telefon için ~23 sorguyla bütün gruplar baştan hesaplanıyordu.
**Yerel ölçüm** (100 oyuncu, 2 soru, aynı iki çekirdek; her sürüm bir kez): durum ortancası 153 → 33 ms, p95 312 → 44 ms; katılım p95 207 → 9 ms; durum isteği 5.918 → 1.800; API işlemci süresi 2.112 → 495 tik; soru sırasında yanıt 17,9 → 1,2 KB (sıkıştırmasız). Canlıda henüz ölçülmedi.
**Kararlar:** sonuç önbelleğe alınmaz; istek yalnız kendisinden sonra başlayan hesabı paylaşır, geçersiz kılma ve bayat durum derdi yoktur. Sürüm notu kullanıcı kararıyla yeni sürüm açılmadan 2026.12.21'e eklendi.

## 2026-12-28 — Cevap yalnız ilgili telefonları uyandırır

**Yapılanlar:** cevap ve oy değişikliğinde `changed` yalnız host, display ve cevap veren grubun telefonlarına gider (`Hub.TeamAnswered`, PC §7.3).
**Neden:** canlıda 100 sanal oyuncuyla cevap p95 1,10 sn, durum p95 1,90 sn çıktı; iki çekirdek doldu. 450 cevaba karşılık telefonlar durumu 9.199 kez çekti.
**Yerel ölçüm** (100 oyuncu, 2 soru, aynı iki çekirdek): cevap ortancası 148 → 5 ms, p95 252 → 7 ms; durum isteği 13.264 → 4.862. Canlıda henüz ölçülmedi.
**Açık konu:** katılım hâlâ bütün telefonları uyandırır (telefondaki "3 / 12" toplamı değişir).

## 2026-12-28 — Yük testine sanal oyuncu modu

**Yapılanlar:** `backend/test/load -pin <PIN>`: oyunu bir insan stüdyodan açıp yönetir, araç yalnız PIN'le katılan telefonları taklit eder (SSE, her olayda durum, yoklama, dağınık cevap). Yönetici şifresi istemez, canlı sitede de kullanılabilir.
**Neden:** eski mod bütün cevapları aynı anda gönderiyor. Dağınık cevapta her birleştirme penceresi bütün telefonlara yeniden durum çektirir; asıl yük budur.
**Yerel ölçüm:** API ve veritabanı aynı iki çekirdekte, 100 oyuncu, hata yok; cevap p95 208 ms, durum p95 292 ms (20.000+ durum isteği).

## 2026-12-27 — Hesap isteme (arayüz)

**Yapılanlar:** stüdyo girişinde "Hesap isteyin" formu, açılış sayfasındaki bağlantı forma gider, Yönetim panelinde "İstekler" sekmesi (hesabı aç / reddet) ve zil bildirimi. Ayrıntı DESIGN §5.4.
**Kararlar (kullanıcı):** form stüdyo girişindedir; açık kayıt yoktur; şifre belirleme bağlantısını kişiye site sahibi kendisi gönderir.

## 2026-12-27 — Yeni açılış sayfası

**Yapılanlar:** cevap şıkkı kılığında dört giriş, kendi kendine oynayan canlı sahne ve arkada akan şekil yağmuru. Ayrıntı DESIGN §5.0; durum makinesi testi `features/landing/demo.test.ts`.
**Kararlar (kullanıcı):** beş taslaktan ikincinin düzeni ile birincinin düğmeleri birleşti; şekiller birikmez, perdenin arkasında büyük şekil yoktur.
**Neden gerçek demo değil:** sahne her ziyarette oynar; canlı demo (S52) her seferinde sunucuda oyun açardı.

## 2026-12-27 — UX incelemesinin 12 küçük düzeltmesi

**Yapılanlar:** sekme adları, paylaşım kartı, tek renkli açılış, ortak uyarı sayfası, tek hitap ve terim listesi (CODING_RULES §7.6), sade boyut ve şifre metinleri, yarışma silme metni, yarışma sayfalarında "Tekrar dene", kart düğmesinin kapaktan inmesi, telefonda tam quiz adı, büyük ekranda tek cevap sayısı, açıklayıcı PIN hatası. Ayrıntı DESIGN §5.0, §5.1, §5.4.
**Karar:** telefonda "sen", yönetim tarafında "siz"; oyunu yöneten kişi "host", çünkü "sunucu" makineyle karışıyordu.
**Açık konu:** paylaşım kartı tek dilde (Türkçe); bağlantıyı okuyan botlar dil bildirmediği için sayfa başına çeviri sunucu işi ister.

## 2026-12-27 — Grup kartları: A4 baskı, PDF ve gönderme

**Yapılanlar:** kart sayfası A6 yerine A4'e basar (sayfada 8 küçük ya da 2 büyük kart); PDF, zip, grup başına görsel ve hazır mesaj eklendi. Ayrıntı DESIGN §5.4; test `e2e/team-cards.spec.ts`.
**Kararlar:** dosyalar tarayıcıda üretilir, kodlar yeni bir uçtan geçmez. PDF yalnız görsel taşıdığı için kütüphanesiz yazılır (`imagePdf.ts`); zip için `fflate` eklendi, yalnız indirirken yüklenir.
**Neden hazır mesaj:** kart telefona gönderilince alıcı kendi ekranındaki QR'ı okutamaz; mesajdaki bağlantı doğrudan oyuna götürür.

## 2026-12-27 — Etapsız oyunda tek "Oyunu bitir"

**Yapılanlar:** tek etaplı oyunda son cevaptan podyuma 9 yerine 7, Büyük final kapalıyken 4 yerine 2 dokunuş. `end_stage` eylemi `finalize: true` alır, host durumu `session.stage_count` taşır; host, telefon ve büyük ekran etapsız oyunda "etap" yazmaz.
**Kararlar (kullanıcı):** sıraları host açmaya devam eder, tören kendiliğinden ilerlemez. Etaplı yarışmanın akışı değişmedi.
**Neden sunucuda tek işlem:** iki ayrı istekte ikincisi düşerse oyun yarıda kalır, büyük ekranda da sonuç ekranı bir an görünürdü.

## 2026-12-27 — Oyun anında okunurluk

**Yapılanlar:** UX incelemesinin ilk üç bulgusu. Yatay telefonda bütün şıklar ekrana sığar; uzun grup adı podyumda ve basılı kartta kesilmez; telefonda doğru, yanlış ve cevapsız sonuç birbirinden ayrılır. Ayrıntı DESIGN §5.1.8, §5.3; test `e2e/readable-play.spec.ts`.
**Karar (kullanıcı):** cevap açılınca yanlış şıkların solması bilinçlidir. İnceleme bunu okunurluk sorunu saymıştı; PR 108'de kalkan solma yayına çıkmadan geri geldi.

## 2026-12-27 — Temel imajların GHCR kopyası, AWS yedeği

**Yapılanlar:** haftalık kopya (`base-images.yml`, `ops/base-images.sh`), CI ve Deploy'un kopyadan indirmesi, yedek olarak AWS hesabıyla `public.ecr.aws` (OIDC). Ayrıntı DEPLOY §7.
**Kararlar (kullanıcı):** ikisi birlikte kuruldu; kopya asıl yol, AWS yedek.
**Neden Postgres artık `services:` değil:** servis imajı adımlardan önce iner, kopya yoksa yedeğe geçilemezdi.

## 2026-12-27 — Ana ekrana ekleme ve kararmayan ekran

**Yapılanlar:** web manifesti, ana ekran simgeleri (`scripts/app-icons.mjs` favicon'dan üretir), zemini izleyen durum çubuğu rengi, oyun sürerken ekran kilidi (`useWakeLock`; play, host, display). Yardımda ekleme yolu.
**Kararlar:** service worker yok; Chrome menüden kurulum için istemiyor, oyun zaten bağlantı ister ve önbellek deploy sonrası eski sürümü tutabilirdi. Bedeli: Chrome kurulumu kendiliğinden önermez, kullanıcı menüden ekler.
**iOS Simulator (iPhone 18 Pro, iOS 27.3):** kurulum, tam ekran açılış, oyun ve kilit isteği çalıştı. İki görüntü hatası düzeltildi: play'de bağlantı şeridi başlığın üstündeyken durum çubuğunun rengi donuyordu (şerit başlığın altına indi); alt menü ve sayfa altları ana ekran çizgisinin alanına giriyordu (`--safe-b`).
**Bilinen sınır:** iPhone'da ana ekrandan açılınca ekranın açık kalması iOS 18.4 ister. Kamerayla okutulan QR tarayıcıda açılır.

## 2026-12-27 — Yardım sayfasının yeni düzeni

**Yapılanlar:** 17 konu tek uzun sayfada alt alta duruyordu (masaüstünde yaklaşık 14.800 px). Artık resimli kart listesi ve konu başına ayrı görünüm var; `/help#host` gibi paylaşılmış bağlantılar aynen çalışır.
**Kararsız test:** "adresteki başlığa kayar" testi, kaydırmayı yapan `useEffect` çalışmadan bakabiliyordu. Konu artık yönlendiricinin adresinden çizilir, ilk açılışta kaydırma yoktur; test yerine her konunun bağlantısı denenir.

## 2026-12-27 — Stüdyo oturumunu açık tutma

**Yapılanlar:** girişte "Bu cihazda oturumumu açık tut" kutusu, sessiz yenileme, Hesap sayfasında cihaz listesi. `admin_sessions`, migration `0037`; `/auth/refresh`, `/auth/logout`, `/me/sessions`; şartname §3.2e, §8.2, §9.2, S73.
**Kararlar (kullanıcı):** kutu boş gelir; son kullanımdan 30 gün, en çok 90 gün.
**Neden uzun ömürlü JWT değil:** `localStorage`'daki anahtarı sayfaya sızan kod kopyalayabilirdi ve tek cihaz kapatılamazdı.
**Neden anahtar her yenilemede değişmiyor:** birlikte açılan sekmeler aynı çerezle yeniler; değişseydi geç kalan sekme düşerdi.
**Geri alma güvenli mi:** evet. Eski sürüm `sid`'i ve tabloyu yok sayar; hatırlanan cihazlar yeniden giriş ister.

## 2026-12-27 — Stüdyodan oyuna katılma

**Yapılanlar:** yan menüde "Oyuna katıl" (`Alt+K`; telefonda anasayfa ve hesap paneli). Katılım formu `JoinScreen`'den `JoinForm`'a ayrıldı; `/play` ve stüdyo penceresi aynı formu kullanır. Cihaz bir oyundaysa pencere önce o gruba dönmeyi önerir. Play'de yönetici oturumu olan sekmede "Stüdyoya dön" görünür. Sunucuda değişiklik yok.
**Neden aynı sekme:** yönetici oturumu `sessionStorage`'dadır, dönüşte sürer; yarışmacı oturumu `localStorage`'dadır, stüdyoya dönünce silinmez.

## 2026-12-27 — Kesinti ve yedek uyarısı

**Yapılanlar:** `GET /health/backup`, `ops/check-site.sh` (testi `check-site_test.sh`) ve 10 dakikada bir çalışan `monitor.yml`. Site ulaşılamazsa ya da gece yedeği başarısızsa GitHub'da issue açılır ve depo sahibine e-posta gider; düzelince kapanır (DEPLOY §12).
**Neden GitHub Actions:** yeni hesap ve sır gerektirmez, sunucunun dışındadır, herkese açık depoda ücretsizdir. Bedeli: zamanlama gecikebilir.
**Neden issue:** her başarısız koşuda e-posta yerine sorun başına tek bildirim; açık issue "zaten bildirildi" kaydıdır.
**Neden yedek dışarıdan okunuyor:** uyarıyı sunucu gönderseydi, cron hiç çalışmadığında ya da sunucu kapandığında haber gelmezdi.
**Geri alma güvenli mi:** evet. Eski sürüm `/health/backup`'ı tanımaz; denetim uyarı satırı yazar, alarm vermez.

## 2026-12-27 — Sürümle yayın

**Yapılanlar:** `main`'e birleştirmek artık siteyi güncellemiyor. PR'lar notunu `frontend/release-notes/` altına yazar, `release-pr.yml` bunları tek sürüm PR'ında toplar; o birleşince `deploy.yml` yayınlar ve etiketi atar. Actions'tan önceki sürüme dönülebilir. Ayrıntı: DEPLOY §11.
**Kararlar (kullanıcı):** yayın her birleştirmede değil, sürüm PR'ıyla. Yönetim'e sürüm paneli ertelendi: site çökünce açılmaz, sürüm PR'ı aynı bilgiyi gösterir.
**Neden `VERSION` dosyası:** yayın kararı `changelog.ts`'ten okunsaydı, numarayı eski alışkanlıkla elle yazan bir PR birleşince yayın başlardı. Şimdi böyle bir PR testte kalır.
**Neden not başına dosya:** aynı anda açık PR'lar aynı girdiye yazıp çakışıyordu; yayımlanmış girdiye sonradan eklenen maddeyi "Neler yeni" penceresini kapatmış kullanıcı görmüyordu.

## 2026-12-27 — Tema geçişlerinde tek karelik kaymalar

**Yapılanlar:** yedi stil ve soru başına tema değişen oyun canlı oynatılıp her karede öğe konumları kaydedildi. Cevap açılışında harf kutusu artık daralmıyor (şekil ve harf yerini korur, ✓/✕ üstüne gelir), metin eski yerinden yukarı kayıyor (`d-make-room`), kart kilitteki yerinden kalkıp düşüyor. Stillerin harf kutusu ölçüleri `[data-opt]`'tan `.d-letter`'a alındı: açılışta `data-opt` kalkınca ölçü değişiyordu. Cevap sayacı PIN'in solunda, yeri soru boyunca ayrılmış. Etap sonucu tablosu baştan giriyor. Telefonda süre satırının yeri kilitte ve sonuçta kalıyor.
**Kök neden (açıklamalı sorular):** `*:[grid-area:1/1]${…}` sınıfı `${`'e bitişik yazıldığı için Tailwind onu hiç üretmemişti; açıklama şeridin üstüne değil altına ekleniyor, `FitToHeight` bütün sahneyi yeniden ölçekliyordu. Şerit iki satır açıklama için 6 rem ayırır.
**Soru başına tema:** stil tören ortasında değişince CSS animasyonları baştan başlıyordu (perde açılıp yeniden kapanıyordu); `QuestionIntro` yeni animasyonları törenin o anına sarar. Büyük finaldeki “puanlar kapalı” ekranında sıradaki soru satırının yeri kalır.
**Test:** `stageLayout` (e2e) kilit ile cevap açılışı arasında yatay düzeni karşılaştırır; altı hazır stilde ve görselli + açıklamalı soruda koşar.
**Açık konular:** lobide her katılımda grup paneli ortadan büyüdüğü için adlar yarım satır yukarı kayar; panelin yeri sabitlenecekse görünüm kararı gerekir.

## 2026-12-27 — Keşfet'te kaybolan tıklama

**Yapılanlar:** aramayı yazıp hemen karta tıklayınca sayfa bazen açılmıyordu (`explore.spec.ts` arada bir düşüyordu). `useUrlSearch` artık süre dolduğunda yönlendiricinin o anki durumuna bakar; quiz ve yarışma listeleri de aynı kancayı kullanır.
**Kök neden:** `useNavigation` durumu React geçişiyle, gecikerek yansır. Arada dolan 300 ms'lik arama zamanlayıcısı `setParams` ile başlamış sayfa geçişini iptal ediyordu.
**Neden `UNSAFE_DataRouterContext`:** React Router anlık durumu başka yoldan vermiyor; `App.tsx`'teki `router`'ı içe aktarmak döngü kurardı.

## 2026-12-26 — Keşfet şartnamesi

**Yapılanlar:** `docs/EXPLORE.md` (kararlar, veri modeli, API, sızıntı kuralları, 7 adım); şartname §3.2c, §8.3b, S54–S72; ROADMAP Faz 5.6. ACCOUNTS A2, A4 ve "Kapsam dışı", S42 ve S50 "değişti" diye işaretlendi. Kod yok.
**Kararlar (kullanıcı):** quizler Özel ya da Herkese açık, onaysız ve hep güncel; kopya bağımsız; görev ve paket ayrı; kaldırma kilitler, silme yalnız site sahibinde. 18 açık sorunun önerileri aynı gün onaylandı. Görev, paket, istisna ve quiz silme şifre istemez ("hep şifre yorucu"). Stüdyoya bildirim zili eklendi, e-posta sonraya kaldı. İstisna ve kısıtlama sebebini hesap sahibi görür. Adımlar ayrı ayrı değil, Keşfet bütün olarak yayınlanır. Moderatör kendi quizinin bildirimini kapatamaz; Son işlemler quizin adını tutar; kaldırılan quizin yedekten yeniden paylaşılması bilinen sınırdır. Depolama paketten ayrıldı: istisna, yoksa Yönetim'den değişen site varsayılanı. Boş disk 2 GB'ın altına inince yalnız yeni medya dosyası yazmak durur.
**Neden görünürlük istek anında hesaplanıyor:** süreli kısıtlama bitince paylaşımlar geri gelmeli. Quiz satırlarını değiştirmek zamanlayıcı isterdi ve hangi quizin önceden açık olduğunu ayrıca tutmayı gerektirirdi.
**Neden `games.demo_owner_id`:** oyunun sahibi bugün quizden okunuyor; Keşfet demosu quiz sahibinin oyunu sayılırdı.
**Neden bildirene sonuç söylenmiyor:** kaldırma ve kapatma aynı iletiyi üretir; bildirim, başkasının quizine ne olduğunu öğrenme yolu olmasın.

## 2026-12-25 — Demo kendi quiz ve yarışmalarla

**Yapılanlar:** demo sayfasında kaynak seçimi, quiz ve yarışma kartında ve "Oyna" penceresinde "Demo olarak dene"; sahte gruplar sayı tahmini, karşılaştırma, eşitlik turu ve etapları oynuyor. `games.is_demo`, migration `0029`; şartname §3.3, §8.4, S53.
**Kararlar (kullanıcı):** iki yerden de başlatılır; yarışmalar da kapsamda; gerçek telefonlar katılabilir. S24'ün "bot istemci yoktur" hükmü değişti.
**Neden kopya quiz değil, işaretli oyun:** oyun soruları açılışta zaten donduruyor. Kopya, yarışmada etapları, grupları ve kart kodlarını da çoğaltmayı gerektirirdi. Bedeli: `games` okuyan her sorgu demoyu bilerek içerir ya da dışlar.
**Neden belirteçleri sunucu veriyor:** sahte grup kartla girseydi, aynı yarışmanın açık gerçek oyununa girip onun yerine cevap verebilirdi.
**Geri alma güvenli mi:** önce açık demolar kapatılırsa evet. Eski sürüm `games.is_demo`'yu bilmez; aynı kaynağın demosu ve gerçek oyunu birlikte açıksa o hesabın quiz ya da yarışma listesi hata verir. Geri almadan önce: `UPDATE games SET status='finished', pin=NULL, finished_at=now() WHERE is_demo AND status='open'`. Kapatılan demolar eski sürümde geçmişte görünür.

## 2026-12-25 — Öğrenme yolu: canlı demo, ilk giriş rehberi, yardım sayfası ve videolar

**Yapılanlar:** `/studio/demo` (`POST`/`DELETE /demo`, `quizzes.is_demo`, migration `0028`), stüdyoda bir kez açılan dört adımlı rehber, herkese açık `/help` ve `/studio/help`, 17 konunun TR/EN seslendirmeli videosu (`video/yardim`). Şartname §3.3, §8.4, §9.8, S52; plan `docs/OGRENME_PLANI.md`.
**Kararlar (kullanıcı):** demo gerçek oyundur ve iz bırakmaz; yalnız hazır demo quiz; rehber var olan hesaplara da bir kez açılır; yardım herkese açık; videolar konu konu ayrı dosyadır, biri değişince yalnız o yeniden üretilir.
**Neden gerçek ekranlar çerçevede:** ayrı bir demo arayüzü ilk değişiklikte gerçeğinden ayrılırdı. Bedeli: `/host/<oyun>` ve `/display` kendi kökenimizden çerçevelenebilir; çerçevedeki display, ortak `sessionStorage`'daki host ve yönetici oturumunu silmez.
**Neden demo quiz'i de siliniyor:** sekme kapanırken gönderilen silme isteği ulaşmayabilir; geride kalanı API 3 saatte süpürür.
**Geri alma güvenli mi:** evet, `0028` yalnız sütun ekler. Eski sürüm `is_demo`'yu bilmez: o an açık demo quiz listesinde görünür, elle silinir.
**Açık konular:** videolar depoyu yaklaşık 28 MB büyüttü. Telefonda hesap menüsü açıkken kartın "Oyna" düğmesi menünün üstünde kalabiliyor; İngilizce arayüzde grup kartlarında "Grup 1" yazıyor.

## 2026-12-25 — Büyük final ve birincilik eşitliği

**Yapılanlar:** son sorularda puanlar salona kapanıyor (`scores_closed_at`), oyun bitince perde, puan yarışı, 3., 2., 1. ve podyum host'un düğmesiyle açılıyor (`final_view` adımları, `next_final_view`). Ayar quiz, yarışma ve oyunda (`grand_final`, `set_grand_final`). Birincilik eşitliği son etapta da host'a soruluyor. Migration `0027`; şartname §6.6, §6.7, S51.
**Kararlar (kullanıcı):** yalnız ileri adımlar; yarışı host başlatır; erken bitirilen etaba dönülünce puanlar yeniden görünür; oylama ve puanlı soru karışık oyunda eşitlik sorulur; demo quizde açık; açılmış oyunlar eskisi gibi biter. 1.'de temanın `final` sesi, öteki adımlarda ortak sentez.
**Neden sunucuda:** gizleme arayüzde değil yanıtta yapılıyor (alan hiç gitmez) ve L1 izin listesiyle korunuyor. Kapalıyken grup dizilişi numara sırasıdır, yoksa sıra sızardı.
**Ölçüm:** 100 grup, 200 soru, 1920×1080 Chromium: 20 sn'lik yarışta 1230 kare, en uzun kare 33 ms.
**Sonradan (kullanıcı):** "Podyuma geç" onay ister; 0-0 biten oyunda da birincilik sorulur; demo yarışmada da ayar açık.

## 2026-12-25 — Yönetim paneli 5/5: yayın koruması

**Yapılanlar:** `deploy.sh` oynanan oyun varsa hiçbir şeyi değiştirmeden durur; `--force` ve Deploy işinde `force` kutusu. Sorgu `ops/active-games.sql`'de, CI'da `ops/deploy_test.sh` ve `TestDeployGuardQuery`.
**Kararlar (kullanıcı):** açık oyunda 30, biten oyunda 10 dakika; duran yayın kırmızı biter, elle başlatılır; veritabanı okunamazsa yayın durmaz. Açık oyunda "işlem" panelin tanımıdır (oyun, oturum, katılan grup): eski lobiye grup katılıyorsa ya da oyun yeni açılıp başlatılmadıysa da yayın durur.
**Kararlar (kullanıcı, 4/5 için):** başarılı gece yedeği, hem doğrulanan hem sunucu dışına kopyalanan yedektir. Yönetim sayfasında yalnız Canlı oyunlar 15 saniyede bir yenilenir; Durum sayfa açılınca okunur.
**Neden `incoming/`:** iş, compose dosyasını ve betikleri `deploy.sh`'tan önce kurulu olanların üstüne yazıyordu; duran yayın yeni dosyaları eski imajla bırakırdı.
**Neden sorgu ayrı dosyada:** sütun adı değişirse koruma sessizce "ulaşılamadı"ya düşerdi; test bunu yakalar.
**Geri alma güvenli mi:** evet, migration yok. Oyun sürerken geri almak için `--force` gerekir.
**Açık konular:** `deploy.sh` ve iş akışı yalnız gerçek dağıtımda uçtan uca denenir. 12 saat sonra kendiliğinden kapanan oyun da 10 dakika "yeni biten" sayılır.

## 2026-12-25 — Yönetim paneli 4/5: canlı oyunlar ve durum

**Yapılanlar:** `GET /admin/games`, `GET /admin/status` ve panelde iki bölüm. `backup.sh daily` sonucunu `status/` altına yazar, api klasörü salt okunur bağlar (`STATUS_DIR`), `deploy.sh` klasörü önceden açar. CI'da `ops/backup_test.sh`.
**Kararlar (kullanıcı):** son 30 dakikada işlem = "oynanıyor"; aşama durum + etap + soru numarası; yedek kaydı yoksa uyarı.
**Neden iki dosya:** başarısız gece, son başarılı yedeğin saatini silmemeli.
**Neden dosya değil klasör bağlanır:** yeniden adlandırarak yazılan dosyanın tek başına bağlanan kopyası eskide kalır.
**Geri alma güvenli mi:** evet, migration yok. Yayından sonraki ilk gece yedeğine kadar panel "kayıt yok" uyarısı verir.
**Açık konular:** API yeniden başlayınca ilk 15 saniye bütün sunucular "bağlı" görünür (kopma toleransı).

## 2026-12-25 — Yönetim paneli 3/5: Yönetim ve şifre belirleme sayfaları

**Yapılanlar:** `/studio/admin` (Hesaplar, Son işlemler), hesap menüsünde yalnız site sahibine görünen bağlantı, `/set-password`, TR/EN metinler, sürüm notu 2026.12.15, e2e (`admin.spec.ts`). Sunucu kodu değişmedi.
**Kararlar (kullanıcı):** sürüm notu yalnız şifre bağlantısını anlatır; `seed account disable` site sahibini de dondurabilir; sekmede başka hesap açıkken şifre belirleyen kişi sayfada uyarılır.
**Neden istek kimliksiz:** istemci kimlikli isteğin 401'inde stüdyo oturumunu siler; bağlantı sayfası aynı sekmedeki başka oturumu düşürmemeli.
**Neden e2e yöneticisi site sahibi:** panel testi ayrı bir hesap kurmasın diye `e2e/seed.ts` `account set-owner` da çalıştırır.

## 2026-12-25 — Yönetim paneli 2/5: hesap uçları ve şifre bağlantısı

**Yapılanlar:** `/admin/accounts…` ve `/admin/events` (yeni `owner` kimlik türü), `POST /auth/password-link`, `/me`'de `is_platform_owner`. Migration `0026`: `account_links` ve `users.password_pending`.
**Kararlar (kullanıcı):** bağlantı ön denetimi yok, bütün geçersizlikler tek 401 `invalid_ticket`; kullanınca oturum açılmaz; şifre başka yolla değişince bağlantı düşer; dondurulmuş hesaba bağlantı üretilmez.
**Neden hesap başına tek satır:** yenileme, dondurma ve kullanım aynı satırı siler ya da ezer; süresi dolanlar için temizlik işi gerekmez.
**Neden `account_frozen`:** var olan `account_disabled` 401'dir ve arayüz 401'de site sahibinin kendi oturumunu siler.
**Açık konular:** `/set-password` sayfası ve yeni hata kodlarının TR/EN metinleri 3/5'te gelir; o zamana dek uçların arayüzü yoktur.

## 2026-12-25 — Yönetim paneli 1/5: site sahibi işareti, hesap kaydı, ortak hesap servisi

**Yapılanlar:** `users.is_platform_owner` ve `seed account set-owner`; değişmez `platform_events` kaydı; hesap kodu `cmd/seed`'den `services.Accounts`'a taşındı. Migration `0025`.
**Kararlar (kullanıcı):** A4 ve S42'deki "arayüz yok" kararı değişti (S50). İşareti yalnız sunucu komutu verir; kayıt üç kaynağı ayırır: panel, komut, bağlantı.
**Neden silme istisnası yok:** hesap silinmediği için kaydı temizleyecek meşru bir yol yoktur; puan olaylarındaki `allow_purge` bayrağı burada işlemez.
**Geri alma güvenli mi:** evet, `0025` yalnız ekler. Kaydı olan hesap satırı artık silinemez (FK RESTRICT).
**Davranış farkı:** 72 baytı aşan şifre artık bcrypt hatası yerine açık iletiyle reddedilir; zaten dondurulmuş hesabı dondurmak hiçbir şey yazmaz.

## 2026-12-24 — Ses oynatıcı ve kesme barı, sesleri tek tek çalma, şıklar süreyle

**Yapılanlar:** stüdyoda tarayıcının ses denetimi yerine kendi oynatıcımız (`AudioPlayer`); kesme barı videodan ayrıldı (`TrimBar`), soru ve şık sesinde de var. Host her sesi ayrı çalar (`set_audio_playing` + `track`), display çalan sesi gösterir. Yeni ayar `options_with_timer` (quiz/yarışma varsayılanı + host anahtarı `set_options_with_timer`). Migration `0024`.
**Kararlar (kullanıcı):** her sesin kendi düğmesi, "Hepsi" yanında; ayar quizde seçilir, host oyunda değiştirir. Kesme ilk hâliyle büyük ve karışık bulundu: oynatma ve kesme tek barda birleşti, "buraya al" düğmeleri ve yardım yazıları kalktı. Gizli şıklar arayüzde saklanmaz, sunucu göndermez.
**Neden kuyruk listesi değişebiliyor:** şıklar süreyle gelince sesleri de sonradan eklenir; kuyruk yeniden kurulsaydı çalan soru sesi baştan başlardı.
**Açık konular:** ses kendiliğinden bitince host düğmesi "durdur"da kalır, aynı sesi yeniden çalmak iki basış (display'den geri kanal yok).

## 2026-12-24 — Kopan telefon, oyunu bitirme, slayt teması, video kesme, anasayfa

**Yapılanlar:** telefon 10 sn'de bir yokluyor (`/play/ping`); 30 sn susan grup "bağlantı yok" oluyor ve beklenmiyor, lobide 2 dk sonra çıkıyor. Başka telefondan dönüş host onayıyla (`/play/rejoin`). "Oyunu bitir" sonuçlu ya da sonuçsuz (`finish_game`); 12 saat işlemsiz oyun kapanıyor. `skip` artık `discard` alıyor. Slayta tema (migration `0023`) ve canlı önizleme. Videoya kesme barı, süreye `1.30`. `/studio` artık anasayfa (`GET /games`).
**Kararlar (kullanıcı):** süreler, host onayı, iki bitirme ve iki iptal seçeneği. Stüdyodaki "Bitir" açılmış soru varsa sonuçları saklar. Slayt önceki sorunun temasını artık taşımaz: kendi teması yoksa quiz'inki.
**Neden yoklama:** sessizce ölen telefonun SSE akışı dakikalarca açık görünüyor, akış sayısı kopmayı göstermiyor.
**Açık konular:** yoklama ve dönüş istekleri bellekte; API yeniden başlarsa silinir. İlk dağıtımda 12 saatten eski bütün açık oyunlar kapanır. YouTube'da ilk sürükleme oynatıcıyı kısa süre sessiz başlatır (yoksa `seekTo` takılıyor).

## 2026-12-24 — Telefonda kalıcı kimlik, çıkış ve daha hızlı güncellenen ekran

**Yapılanlar:** yarışmacı oturumu `localStorage`'a taşındı, aynı PIN'in QR'ı gruba döndürüyor. Açık sekmeye düşen QR (`hashchange`) artık okunuyor; önce yok sayılıp PIN soruluyordu. "Oyundan çık" eklendi. Durum çekimi olay geldikçe kendini iptal etmiyor, takılan istek 4 sn'de kesilip hemen yineleniyor, geri sayım ağ gecikmesini düşüyor. Puan tablosunda ş/g kuyrukları kesilmiyor.
**Kararlar (kullanıcı):** açık girişte çıkan grup sıralamadan düşer ve ona dönülmez, kopan aynı telefonla döner; hazır grupta kodla aynı puanla dönülür. Başka telefondan dönüş host onayıyla olacak. Aynı tarayıcının sekmeleri artık tek gruptur; iki grubu tek bilgisayarda denemek için gizli pencere gerekir.
**Açık konular:** iPhone'daki 2-3 sn gecikme gerçek cihazda ölçülmedi; sürerse sıradaki şüpheli edge Caddy'nin HTTP/3'ü. Kalan üç madde yukarıdaki girdide yapıldı.

## 2026-12-24 — Soru sesi videodaki gibi kontrol ediliyor

**Yapılanlar:** host'ta "Sesi çal/durdur" (`set_audio_playing`, `audio_playing`), editörde soru sesinin başlangıç/bitişi ve sesi kimin başlatacağı (migration `0022`). Display kuyruğu duraklayınca yerini koruyor; host'a yalnız durum gider, ses adresi gitmez.
**Kararlar (kullanıcı):** kapsam "tam video gibi". Bu yüzden ses artık süre başlayınca kesilmez; host durdurur ya da soru ekrandan kalkınca durur. Alan `audio_manual` (varsayılan false): eski sorular, eski yedekler ve alanı göndermeyen istemciler kendiliğinden çalmaya devam eder.
**Açık konular:** ses bitince host düğmesi "durdur"da kalır (videoda da öyle); yeniden çalmak iki basış.

## 2026-12-23 — Yeni görünüm bütün uygulama ekranlarında, Minimal yenilendi

**Yapılanlar:** stüdyonun görünümü (nötr zemin, ince kontur, turuncu düğme) host, eşleştirme, giriş sayfası, sürüm notları, hata sayfası, katılım ve lobi beklemesine geldi; tokenlar ortak (`data-screen` = `studio`/`host`/`home`), host düğmeleri stüdyonun sınıflarını kullanıyor. Minimal aynı kayıtta yenilendi: konturlu kart, köşe ışığı, turuncu vurgu, Archivo; sesleri aynı.
**Kararlar (kullanıcı):** oyun sahneleri seçilen temada kalır, Sorla teması değişmez; Minimal yerinde değişir, kullanan quizler kendiliğinden geçer; host hep koyu. Telefon temayı artık katılımda değil ilk soruda alır.
**Not:** `seed sound-packs` stil temalarının rengini ve yazısını da eşitliyor, hesap kopyaları dahil; kilitli stilde eski renkli kopya `theme_locked` yüzünden bir daha kaydedilemezdi.

## 2026-12-23 — Boş kalan tema önizlemesi

**Yapılanlar:** tema düzenleyicideki sahne çerçevesi "hazırım" iletisini bir kez gönderiyordu. React sayfa geçişi sürerken effect'leri beklettiği için ileti dinleyici takılmadan gelip kayboluyordu; yenileyince geçiş olmadığından düzeliyordu. Çerçeve artık ilk mesajı alana dek iletiyi yineliyor, yenilenen çerçeve sahneyi yeniden alıyor. Stil paketi beklemesi de aynı boşluğa karşı `useSyncExternalStore` kullanıyor.

## 2026-12-23 — Oturum iptali ve katılım sınırında kalanlar

**Yapılanlar:** "tüm oturumları iptal" şifre istiyor ve projeksiyon ekranlarını da kapatıyor (şifre değişimi ve seed ile sıfırlama da). Host oturumu kimin eşleştirdiğini tutuyor (`paired_by`, `started_at`, migration `0021`): çıkarılınca bağladığı telefonlar da düşüyor, eşleştirme 48 saati yeniden başlatmıyor. PIN/kod denemesinde denetim ve sayma tek sırada, biçimsiz girdi sayılmıyor. Üretimde örnek `JWT_SECRET` reddediliyor; puan geri almanın tekrarı yalnız kendi olayının kaydını döndürüyor.
**Kararlar:** katılım engeli 10 ve 30 dakikadan 2 dakikaya indi, çünkü okul ağında tek cihaz herkesi durdurabiliyordu; kod eşiği 20'den 100'e çıktı (kod 40 bit, tahmin yine olanaksız). PIN tahmini tek adresten saatte ≈ 1.500 denemeye çıkar; PIN zaten sır değil. Telefon kendisini bağlayan bilgisayarı çıkarırsa düşmez.
**Açık konular:** engel hâlâ adres başına; cihaz başına ayrım yok.

## 2026-12-23 — Bağlantı sınırları, hafif quiz listesi, depolama kotası

**Yapılanlar:** oyun başına 300 yarışmacı akışı ve host/display'e ayrılmış %10 pay; SSE'ye belirteç başına bağlanma hızı; nginx'te adres başına eşzamanlı istek sınırı ve kısa gövde süresi; edge Caddy'de başlık boyutu ve süresi. Quiz listesi yalnız ilk soruyu yüklüyor, tema ve eksik sayıları SQL'de sayılıyor. Hesap başına medya kotası (`MEDIA_QUOTA_MB`, 500 MiB, kullanıcı kararı) yüklemede ve yedekten yüklemede uygulanıyor.
**Kararlar:** toplam akış sınırı 2000'den 1000'e indi: 64 MB'lık web konteyneri gerçek nginx denemesinde 2000 akışta bellek sınırına dayandı, varsayılan `worker_connections` ile zaten ~1020 akışta tıkanıyordu (şimdi 4096). Kota kodu 507 değil 409: sunucu arızası değil, kullanıcının çözebileceği bir durum.
**Açık konular:** `ops/edge/Caddyfile` elle yüklenir (DEPLOY §15). Hesap başına akış payı yok; bir hesap çok sayıda oyun açarak yarışmacı payını doldurabilir, host ve display etkilenmez. Kütüphanede kullanılan alan gösterilmiyor.

## 2026-12-23 — Katılımı kapatma ve giriş kilidi

**Yapılanlar:** açık girişte host katılımı kapatıp açabiliyor (`games.join_closed`, migration `0020`) ve seçtiği grupları tek onayla çıkarabiliyor; ikisi de lobide ve "Düzelt ve ayarlar"da. Çekilmiş gruplar artık 100 satırlık listede etkin grupların yerini almıyor. Giriş kilidi IP+e-posta başına; bütün IP'lerin toplamı için eşik 100.
**Kararlar:** kapatma sunucuda uygulanır ve display'e PIN hiç gitmez. PIN değişmez, çünkü yeniden açınca gruplar aynı PIN'i kullanır. Sorgulardaki sessiz `LIMIT 100` kalktı; sayıyı katılım sınırlar (etapta çekilmişlerle 500 satır). Başarılı giriş e-posta geneli sayacı sıfırlamaz. Deneme parola denetiminden önce sayılır.
**Açık konular:** sayaçlar bellekte, API yeniden başlayınca sıfırlanır. nginx/SSE sınırları ve depolama kotası sonraki PR'da.

## 2026-12-23 — Yükleme ve oturum sınırları

**Yapılanlar:** Go 1.27.5. Yedek, Excel/CSV ve görsel dosyaları belleğe açılmadan ya da açılırken sınırlanıyor; dosyayı belleğe alan işler ortak yuva bekliyor. Şifre değişimi, seed ile sıfırlama ve "tüm oturumları iptal" hesabın bütün host oturumlarını kapatıyor. Deploy yalnız bu deponun PR olmayan CI koşusuyla başlıyor.
**Kararlar:** görsel sınırı yalnız piksele bakıyordu; 16 bit PNG ve kademeli JPEG aynı pikselde birkaç kat bellek tuttuğu için başlıktan bellek hesabı eklendi (256 MiB'lık konteyner denemesinde çıktı). Büyük görselden önce çöp toplama elle çalışır, yoksa önceki görselin artığıyla sınır aşılıyordu. Hesap dondurma host oturumlarına dokunmaz (A5).
**Açık konular:** grup sayısı sınırı, katılımı kapatma ve giriş kilidi ayrı PR'da; nginx/SSE sınırları ve depolama kotası ondan sonra.

## 2026-12-22 — Stüdyonun yeni görünümü

**Yapılanlar:** stüdyo onaylı prototipe göre yenilendi: açık/koyu görünüm, küçülen simgeli menü, telefonda alt menü, temadan çizilen quiz ve yarışma kartları, açık oyuna dönüş şeridi. Soru editöründe ayarlar altta sabit çubukta; süre (1 saate kadar), puan ve tema soru aralığına uygulanır, silme ve toplu uygulama 10 sn geri alınır, metin yapıştırarak soru eklenir. Medya kart ızgarası oldu.
**Kararlar:** silinen soru sunucuda 10 dakika içinde aynı kimlikle geri konur; istemci kopyasından yeniden oluşturmak temayı ve slayt yerini kaybettirirdi. Metin yapıştırma yeni uç açmaz, içe aktarmanın CSV yolunu kullanır. Yarışma listesi `theme_id` ve `stage_names` döner.
**Açık konular:** Safari'de ve gerçek telefonda denenmedi. Ertelenenler BACKLOG'da.

## 2026-12-22 — Soru bazında tema

**Yapılanlar:** her sorunun isteğe bağlı kendi teması var (`questions.theme_id`, migration `0018`). Editörde "Tema" bölmesi seçimi hemen yazar ve bir soru aralığına uygular; şeritte tema adı ve rengi görünür. Ekran ve telefon soruyla birlikte temaya geçer; lobi ve sonuçlar quiz'in temasında kalır.
**Kararlar:** tema soru gövdesinde değil ayrı uçta, çünkü açık formun otomatik kaydı toplu seçimi ezebilirdi. Yarışmada soru temaları yok sayılır. Bütün stil paketleri ekranda önceden iner ve inmiş paket beklemeden uygulanır; yoksa her geçişte bir an Sorla görünüyordu.

## 2026-12-22 — Temalar ekranı, 4. PR: quiz'e tema seçme

**Yapılanlar:** quiz ve yarışma ayarındaki tema listesi yerine seçili temanın küçük hâli, adı ve "Temayı değiştir" var; düğme aynı galeriyi pencerede açar. Tanıtım penceresinin birincil düğmesi "Quiz'de kullan": quiz ya da yarışma seçilir, tema hemen değişir. Açılmış oyunlar değişmez.
**Kararlar:** Sorla'nın Kâğıt dışındaki rengi seçilince "Sorla Mürekkep" gibi bir tema Temalarım'a eklenir; birebir aynısı varsa o kullanılır. Eski hazır temalar (Sade, Egzotik, Gerilim, Kalem) galeride yok, kullanan quiz'de eski adı ve notuyla görünür.

## 2026-12-22 — Temalar ekranı, 3. PR: tema düzenleyici

**Yapılanlar:** düzenleyici kendi adresine taşındı (`/studio/themes/new`, `/studio/themes/:id`): ad ve Kaydet sabit, canlı sahne sabit, ayarlar dört sekmede (Renk, Yazı, Görseller, Ses). Güçlü temada yalnız logo ve kapak görseli var. Hata hangi sekmedeyse o açılır ve alan odaklanır. Stil kartları, "önerilen görünüm" ve `themeStyles.ts` kalktı.
**Kararlar:** güçlü temaların sesleri artık paket olarak seçilemez; eskiden seçilmişse "Özel" görünür ve kaydedince aynen kalır. Sekmeler quiz ayarlarındaki `SectionTabs` ile aynı bileşen.

## 2026-12-22 — Temalar ekranı, 2. PR: galeri ve tanıtım penceresi

**Yapılanlar:** Temalar ekranı görsel galeri oldu: "Temalarım", Sorla (yedi renk) ve altı güçlü tema. Karta basınca tanıtım penceresi dört sahneyi gerçek display bileşeniyle, istenirse temanın sesleriyle oynatır. Sekiz şablon ve şablondan düzenleyiciye büyüme geçişi kalktı. Çoğalt kopyayı hemen oluşturur. Üç ses yuvasının adı düzeldi (süre doldu, cevaplar kapandı, kimse bilemedi). Kara tahta'nın durgun önizlemesinde soruyu kapatan örtü kalktı.
**Kararlar:** sahne ayrı bir belgedir (`/theme-scene` çerçevesi), çünkü tema `<html>`'e yazılır ve ölçüler ekran genişliğine bağlıdır; sesleri de display'in kendi kodu çalar, ayrı liste tutulmaz. Bunun için CSP `frame-src`'ye `'self'` eklendi ve yalnız bu yol kendi kökenimizden çerçevelenebilir (PC §9.8).
**Açık konular:** düzenleyici henüz eski (3. PR); "Quiz'de kullan" 4. PR'da.

## 2026-12-22 — Temalar ekranı, 1. PR: güçlü temaların görünümü kilitli

**Yapılanlar:** Sorla dışındaki stillerde sunucu yalnız ad, logo ve kapak görselini değiştirtir; renk, yazı tipi ve ses o stilin sistem temasından kopyalanır, farklısı `theme_locked` ile reddedilir. Stil kayıttan sonra değişmez. Plan `docs/THEMES_REWORK.md`; tıklanabilir prototip onaylandı.
**Karar:** şema ve migration yok. Kural öncesi farklı görünümle kaydedilmiş tema çalışmaya devam eder, ilk düzenlemede sistem temasının görünümüne döner (üretimde böyle bir tema yok).
**Açık konular:** düzenleyici henüz eski hâliyle: güçlü stil seçilince "önerilen görünüm" düğmesine basılmazsa kayıt `theme_locked` verir. 3. PR'daki yeni düzenleyici bu alanları hiç göstermez.

## 2026-12-22 — Görünüm sürümü, 7. PR: altı temanın kendi sesleri

**Yapılanlar:** Minimal, Kara tahta, Cyberpunk, Retro arcade, TV stüdyosu ve Uzay için 13'er yuvalı ses paketi (`cmd/seed/sounds/`); temalar artık eski dört paketten ses ödünç almaz. Stüdyodaki "Ses paketi" listesi stil temalarını da gösterir. Sesler ElevenLabs (sound effects v3), istemlerde Codex görüşü alındı.
**Kararlar (kullanıcı):** sesler dinleme sayfalarında yuva yuva seçildi. Cyberpunk iki kimliğin (synth ve davul) karışımıdır.
**Açık konular:** `seed sound-packs` var olan temaya dokunmaz: bu PR'dan önce stil temalarını açmış bir veritabanında eski sesler kalır (üretimde bu temalar henüz yok). Gerçek hoparlörde denenmedi.

## 2026-12-22 — Ekranda soru ve şıkların yeniden boyutlanması

**Neden oluyordu:** "HAZIR / SON 5 / SÜRE DOLDU" yazıları halkanın altında yer kaplıyor, geniş damga soru kutusunu daraltıyordu; `FitToHeight` da sahneyi her durumda baştan ölçekliyordu (0,90–1 arası). Kilit simgesi, grup adları, cevap şeridi ve "Sunucu bağlantısı bekleniyor" çipi aynı etkiyi yapıyordu.
**Yapılanlar:** yazılar halkaya biner; değişen öğelerin yeri baştan ayrılır; bağlantı çipi alt kenar payında durur. Pasajlı soruda dördüncü şık 1080p'de taşıyordu: soru bir basamak küçüldü, cevap şeridi halkanın yanına alındı. Ekran metni "Duraklatıldı" → "Durdu" (halkaya sığsın diye).

## 2026-12-22 — Görünüm sürümü, 6. PR: TV stüdyosu ve Uzay

**Yapılanlar:** son iki stil paketi, iki hazır tema, şık şekli ve renkleri. Süre halkasına `d-timer` ve son 3 saniyede `data-last` eklendi (Uzay'ın roketi).
**Karar:** yıldız alanı plandaki tuval yerine tek katmanlı SVG döşeme; yalnız `transform` ile kayar, her karede çizim yapmaz.

## 2026-12-22 — Görünüm sürümü, 5. PR: Cyberpunk ve Retro arcade

**Yapılanlar:** iki stil paketi, iki hazır tema, şık şekli ve renkleri, telefon düğmesinde stil çerçevesi (`.opt-tile`), arcade final başlığı (TR "En yüksek skor", EN "High score").
**Karar:** arcade yazısı plandaki Pixelify Sans yerine Jersey 15. Pixelify'da 2/8, 5/S ve B/6, denenen Tiny5'te 9/3 karışıyordu; katılım kodu ve puan okunmuyordu.

## 2026-12-22 — Görünüm sürümü, 4. PR: Minimal ve Kara tahta

**Yapılanlar:** iki stil paketi, iki hazır tema (seed), stil başına şık şekli ve rengi, `e2e/theme-styles.spec.ts` (sızıntı, axe, 1080p/4K/telefon görüntüsü).
**Kararlar (kullanıcı):** şık şekli, rengi, şık ve soru çerçevesi ile hareketler temaya göre değişir, harf ve grup şekilleri sabit kalır; kara tahta siyaha yakın yeşil, Minimal'in vurgusu mavi. Şık renkleri dört görüş türünde ayrışacak biçimde aramayla seçildi.
**Düzeltilen:** Vitest CSS dosyalarını boş okuyordu, stil paketi denetimi boşa geçiyordu (`css.include`). Telefonda sonuç ekranındaki küçük şık kutusunda şekil harfe biniyordu.

## 2026-12-22 — Görünüm sürümü, 3. PR: tema motoru

**Yapılanlar:** `src/themes` (stil paketi yükleyici, `StyleBackdrop`, her paketi denetleyen test), `data-style`, `--f-title` başlık rolü; stüdyoda Stil kartları ve "Önerilen görünümü uygula"; soru ve tema önizlemesi ortak `DisplayFrame` kullanır.
**Kararlar:** planda ayrı yazılan `motion.ts` yok: roller zaten `d-*` sınıfları, stil onları `style.css` içinde ezer. Stil adları ve öneriler `themeStyles.ts`'te toplanır.
**Düzeltilen:** özel koyu temada `--c-ok`, `--c-warn` ve şık renkleri açık set kalıyordu: Lightning CSS `light-dark()`'ı `--lightningcss-*` değişkenlerine çeviriyor, tema yalnız `color-scheme` yazıyordu.

## 2026-12-22 — Görünüm sürümü, 2. PR: tema stili (sunucu)

**Yapılanlar:** `themes.style` (migration 0017, varsayılan `stamp`), oluşturma/düzenlemede allowlist, `theme_style_invalid`; admin, display, play ve host yanıtlarındaki `theme` nesnesinde `style`. Sızıntı allowlist'i güncellendi.
**Kararlar:** eski temalar `stamp` kalır, görünüm değişmez. Stil listesi `models.ThemeStyles`'ta; yeni stil eklemek migration ister (CHECK).
**Doğrulama:** `go vet`, `go test ./...`.

## 2026-12-22 — Görünüm sürümü, 1. PR: akıcı hareket ve sayfa geçişleri

**Yapılanlar:** bütün sitede sayfa geçişleri (`RootLayout`, `StudioShell`, `lib/pageTransition`), quiz başlığı ve tema şablonu paylaşılan geçişi, telefonda adım girişleri; yay eğrisi derlemede `spring-easing` ile `linear()` olur; süre halkası tek WAAPI animasyonu, puan sayacı ayrı bileşen, soru görseli perde arkasında çözülür; hafif mod (`lib/liteMotion`). `/studio` yönlendirmesi loader'a taşındı.
**Kararlar:** yeni tema stilleri görsel yasaklardan muaf, erişilebilirlik kuralları değil (DESIGN §4.1). Tarayıcının geri tuşu animasyonsuzdur (React popstate'te geçişi atlar). Hafif modun ayarı yoktur, bellek ≤ 2 GB ise açılır; kare ölçümü denendi ve kaldırıldı (yavaş cihazı değil, ekranın yenileme hızını ölçüyordu).
**Doğrulama:** Vitest, e2e. Kare hızı, headless Chromium, 4× yavaş işlemci: display 3840×2160 ve 20 grupta her aşama 59–60 fps (main de aynı, yani ölçülebilir fark yok); telefon boyutunda geçişler 57–60 fps. chrome-devtools MCP penceresi arka planda 15 fps'e kısıldığı için sonuçları kullanılmadı.
**Açık konular:** gerçek projeksiyon ve gerçek eski telefonda denenmedi.

## 2026-12-19 — "O mu bu mu": etap sonucunda şampiyon

**Yapılanlar:** yalnız oylamadan oluşan oyunda `stage_results` ekranı 0 puanlı tablo yerine şampiyonu gösterir; display `champion` alanını son etabın `stage_results`'ında da alır. Telefonda sıra yerine "Ekrana bakın" yazar, 0 puanlı sıra ekran okuyucuya da okunmaz.
**Kararlar:** play şampiyonu almaz (K5); telefon, son etapta bütün puanlar 0 ise sırayı gizler.

## 2026-12-19 — "O mu bu mu", 10. parça: sonuçlar ve tam akış testi

**Yapılanlar:** Excel'de "Oylamalar" sayfası (yalnız oynandıysa), oyun özetinde "O mu bu mu kazananı" (`versus_winners`), oylamaların soru istatistiğinden ve ilk üç sayfadan çıkarılması, sürüm notu (oyun özetiyle birlikte 2026.12.8), `e2e/versus.spec.ts`.
**Kararlar:** "Cevaplar" sayfasında sütun adı sorunun gerçek sırasıdır (araya oylama girerse S1, S3). Yalnız oylamadan oluşan oyunda telefonda sıra/özet, stüdyoda grup tablosu ve sonuç kartları gösterilmez.
**Doğrulama:** `go test ./...`, Vitest, bütün e2e paketi (axe dahil).

## 2026-12-19 — "O mu bu mu", 9. parça: telefon

**Yapılanlar:** `QuestionPanel` oylamada iki büyük düğme, kilitli oy, taraf sonucu ve beraberlik gösterir; `useAnswerSubmit` oyu da aynı tekrar kurallarıyla (tek istek, aynı `request_id`) gönderir; ekran okuyucu duyuruları.
**Kararlar:** yeniden oylamada eşleşme kimliği aynı kalır; cihazdaki eski oy, sonuç ekranında ya da sunucu saatine göre oydan sonra "oyun yok" yanıtı gelince bırakılır (arada uyuyan telefon kilitli kalmaz).
**Doğrulama:** Vitest; gerçek oyunda 390×844 ve 360×640, axe.

## 2026-12-19 — "O mu bu mu", 8. parça: host

**Yapılanlar:** tek birincil düğme akışı, beraberlik paneli, canlı sayım (`VersusPane`), `useAnswerWriter` üzerinden A/B oy girişi, ekran okuyucuya kazanan/beraberlik duyurusu, bitişte şampiyon. Etap özetindeki soru başına doğru oranı oylamayı saymaz.
**Kararlar:** "Kazananı göster" süre akarken de birincildir, ayrı kilitleme adımı yoktur. Yerel seçimler eşleşme + oylama turuna bağlıdır; yeniden oylamada eskisi taşınmaz. Verilen oyu düzeltme ucu yok; tek yol yeniden oylatmaktır.
**Doğrulama:** Vitest; gerçek oyunda 1366×768 ve 390 px, axe.

## 2026-12-19 — "O mu bu mu", 7. parça: projeksiyon

**Yapılanlar:** `VersusStage` (tablo, eşleşme, sonuç, şampiyon), oylama oyununda finalde podyum yerine şampiyon, sesler ve ekran okuyucu duyuruları. Stüdyo önizlemesi aynı bileşenle tabloyu ve ilk eşleşmeyi gösterir. Ad satırı ve yanıt şeridi `TeamRows.tsx`'e taşındı.
**Kararlar:** bir turda 4'ten çok eşleşme varsa yalnız o tur + küçük tablo çizilir (9–16 girişin ilk turu), sonraki turlarda tam tablo. Şampiyon, final sonuçlandığı anda açılır. Beraberlikte ses çalmaz; karar gelince çalar.
**Doğrulama:** Vitest; gerçek oyunda 5 ve 16 giriş, 1366×768: kırpılma ve axe ihlali yok; mevcut e2e paketi.

## 2026-12-19 — "O mu bu mu", 6. parça: stüdyo

**Yapılanlar:** soru tipi seçicide "O mu bu mu"; `VersusFields` giriş listesi (sürükle ya da ↑/↓, görsel, 16'da kapanır), karıştırma ve canlı sayım ayarları, "8 giriş · 7 eşleşme · 3 tur · yaklaşık 2,5 dk" satırı. Puan, medya, pasaj ve açıklama bu tipte gizlidir.
**Kararlar:** liste 8 boş satırla açılır; tamamen boş satırlar kaydedilmez ve sayılmaz.
**Doğrulama:** typecheck, lint, Vitest 654 yeşil; gerçek tarayıcıda 1440 ve 390 px görünüm, sürükle-bırak, axe ihlalsiz.

## 2026-12-19 — "O mu bu mu", 5. parça: ekran yanıtları ve sızıntı testleri

**Yapılanlar:** display, host ve play durum yanıtlarına oylama eklendi. Geçerli eşleşmenin iki girişi `question.options`'ta, oylar mevcut `option_id` / `option_counts` / `my_answer` alanlarında taşınır; `question.versus` yalnız tabloyu (telefonda yalnız eşleşme kimliği ve kazanan taraf) taşır. Yalnız oylamadan oluşan oyun bitince `champion`.
**Kararlar:** canlı sayım kapısı servistedir (`live_tally` ve durum). Yeniden oylamada süre halkası 10 sn üzerinden hesaplanır.
**Doğrulama:** `TestLeakVersus` (L10) oylamanın her anını izin listesiyle birebir karşılaştırır; canlı sayım açık ve kapalı ayrı koşulur.

## 2026-12-19 — "O mu bu mu", 4. parça: oyun akışı ve oy uçları

**Yapılanlar:** `show_question`, `start_timer`, `close`, `reopen`, `reveal`, `skip` ve süre dolması versus'ta geçerli eşleşmeye yazar (`setWindow` tek yerde); yeni eylemler `next_match` ve `resolve_tie`; `POST /play/vote` ve `POST /host/game/:sid/votes`. Yalnız oylamadan oluşan etap bitirilebilir; puan olayı yazılmaz.
**Kararlar:** oy kabulü cevapla aynı kilidi kullanır (oturum FOR SHARE, `received_at` transaction'dan önce). Kura ve karıştırma `crypto/rand` iledir. Çekilen grubun oyu sayılmaz.
**Doğrulama:** iki kumandanın aynı anda "Sonraki eşleşme" ve iki ayrı beraberlik kararı, aynı grubun eşzamanlı üç oyu, kazananı gösterme ve süre dolması ile yarışan oylar `-race` ile tekrarlı çalıştırıldı.

## 2026-12-19 — "O mu bu mu", 3. parça: eleme tablosu

**Yapılanlar:** `services/versus.go` içinde veritabanına dokunmayan üç fonksiyon: tabloyu kurma, kazananı sonraki tura taşıma, sıradaki eşleşmeyi bulma. 2–16 arası 11 farklı giriş sayısı baştan sona oynatılarak sınanır.

## 2026-12-19 — "O mu bu mu", 2. parça: veri modeli ve stüdyo API'si

**Yapılanlar:** migration 0016, `versus` tipi ve giriş doğrulaması, soru uçlarında `entries`/`shuffle_entries`/`live_tally`, oyun açılışında yeni kimlikli kopya ve karıştırma (`crypto/rand`), eşitlik havuzundan dışlama, quiz yedeğinde girişler ve görselleri, medya kullanım sayımı, Excel içe aktarmada `versus_not_importable`.
**Düzeltme:** değer tahmini sorusu çoğaltılamıyordu (`correct_value` kopyalanmadığı için DB kısıtına takılıyordu); kopya artık satırın tamamını alır.
**Karar:** yedek sürümü 3 kaldı; yeni alanlar isteğe bağlıdır, eski yedekler açılır.

## 2026-12-19 — "O mu bu mu", 1. parça: şartname

**Kararlar (kullanıcı, plan dokümanı):** S43–S49: puansız mola turu, oyu gruplar verir, 2–16 giriş ve tek eleme tablosu, beraberlikte kura/yeniden oylat/ben seçerim, canlı sayım projeksiyonda varsayılan kapalı, telefona giriş adı gitmez, ayrı oyun türü yok.
**Planda yazmayan seçimler:** oylama yarıdayken `revealed`'dan başka soruya ya da skora geçilemez, yol `skip`'tir (aksi hâlde yarım tablo sahipsiz kalırdı); atlanan oylama yeniden gösterilirse kaldığı yerden sürer; beraberlik ayrı alan değil, kapalı ve kazanansız eşleşmeden türetilir; canlı sayım ayarı için `live_tally` alanı eklendi; oylama sorusunda görsel, ses, video, pasaj ve açıklama yoktur; host'un yazdığı oyu düzelten uç yoktur.

## 2026-12-19 — Oyun özeti, 5. parça: yayın öncesi doğrulama (2026.12.8)

**Yapılanlar:** üretim derlemesi `nginx.conf.template`'teki CSP ile sunulup oyun sonu akışı WebKit (iPhone 15 profili) ve Chromium'da (Pixel 7 profili) denendi: kart çiziliyor, paylaşma çağrısı doğru PNG ile ve dokunma izni geçerliyken yapılıyor, konsolda hata yok. 100 gruplu ve milyonluk puanlı kartlar taşmıyor.
**Düzeltme:** `@fontsource/fredoka` dosyalarında ğ, ş, İ, Ş, Ğ yok (ölçülerek doğrulandı); 2026.12.7'deki CSP düzeltmesi bunu çözmemişti. `index.css`'te bu harfler artık `Fredoka Ek` ailesiyle Nunito'dan, gözle aynı duracak kalınlıkta (590/950) gelir.
**Denenmedi:** gerçek paylaşma menüsü (Web Share HTTPS ister, yerel ağ adresinde çalışmaz; yayından sonra iPhone ve Android'de bakılacak), projeksiyon, Firefox (test tarayıcısı bu ortamda açılmadı).

## 2026-12-19 — Oyun özeti, 4. parça: sonuç kartı (2026.12.8)

**Yapılanlar:** `features/share`: kart içeriği (`cardSpec`), metin sığdırma (`fitText`), tuval çizimi (`renderCard`), paylaş ya da indir (`shareCard`). Telefonda "Kartı paylaş", stüdyoda oyun ve grup kartı indirme. `/games/:id/summary` yanıtına ad, tema ve grup pulu; play özetine toplam puan ve bitiş zamanı eklendi.
**Planda yazmayan seçimler:** telefonda kart düğmeye basılmadan çizilir (Safari paylaşma menüsünü yalnız dokunuşun hemen ardından açar); ilk üçe eşitlikle üçten çok grup girerse kart üçünü gösterir, kalanını sayıyla yazar. Grup logosu kartta yoktur, pul vardır.
**Doğrulama:** Go testleri `-race` ile, Vitest, Playwright; gerçek oyundan açık ve koyu temada, Türkçe ve çok uzun adlarla kart görüntüleri.
**Açık konular:** gerçek iPhone ve Android'de paylaşma menüsü (5. parça).

## 2026-12-19 — Oyun özeti, 3. parça: canlı ekranlar (2026.12.8)

**Kararlar (kullanıcı):** merak payı (önce ödülün adı, sonra sonuç), "Şimşek" ve "Durdurulamayanlar" adları, en çok seçilen yanlış şık ayrı bir an. Utandıran bulgu yok; podyumdan önce özet yok.
**Yapılanlar:** migration 0015 (`game_sessions.final_view`), host eylemi `set_final_view`, özetin Host/Display/Play durumundaki payı (PC §5.1), display bulgu ekranları (`FinalFinding`), host özeti (`FinalPanel`, mevcut kumanda çubuğuyla), telefonda `TeamSummary`.
**Planda yazmayan seçimler:** yanlış şık anı ayrı görünüm değil, en zor soru ekranının son adımıdır; telefona ödül sahipleri gönderilmez (sürpriz bozulmasın); oyun bitince host durumu `session: null` yerine biten son oturumu döner. Özet oturumun `rev`'iyle bellekte tutulur: her görünüm değişiminde bir kez hesaplanır.
**Doğrulama:** Go testleri `-race` ile, Vitest, Playwright; 1080p'de altı uzun şıkta kırpılma yok. Yük testi 100 grupla (yerel): cevap p95 89 ms; oyun sonunda herkesin durumu çekmesi en çok 152 ms. `test/load` artık oyunu bitirip özeti de açar.
**Açık konular:** 5. parça (yayın denemesi).

## 2026-12-19 — Oyun özeti, 2. parça: stüdyo (2026.12.8)

**Yapılanlar:** oyun geçmişinde bitmiş oyunun sonuç tablosunun üstünde "Özet" (`GameSummaryPanel`): oyun bulguları ve grup grup tablo. Herkesin bildiği soru "en zor" diye, 1 uzunluğundaki seri de "en uzun seri" diye gösterilmez. Etap başlıkları 0'dan değil 1'den numaralanır (eski hata).
**Doğrulama:** Playwright ile iki etaplı gerçek oyun; masaüstü, 390 px ve İngilizce ekran görüntüleri.

## 2026-12-19 — Oyun özeti, 1. parça: hesap ve uç

**Kararlar (plan, varsayılanlarla):** özet bütün etapları kapsar; telefona yalnız soru numarası gidecek; sonuç kartı yalnız PNG; display özeti host düğmesiyle açılacak.
**Yapılanlar:** `services/summary.go` ve `GET /games/:id/summary` (PC §8.12). Soru istatistiği `writeAnalysis`'ten buraya taşındı, Excel de bunu kullanır; Excel'in saydığı cevaplar ve çıktısı değişmedi.
**Planda yazmayan seçimler:** geç katılan grup önceki soruların paydasına girmez; yarışmada genel sıra kalınan etaba göredir; en uzun seride eşit grupların hepsi döner; çekilen grup en hızlı/en uzun seri olmaz.
**Açık konular:** 3–5. parçalar (canlı ekranlar, sonuç kartı, yayın). Sürüm 2026.12.8 olur (2026.12.7 kullanıldı).

## 2026-12-19 — Küçük kontroller: büyük yedek, Excel, Firefox (2026.12.7)

**Yapılanlar:** iki hata düzeltildi. (1) nginx gövde sınırını aşan yükleme HTML 413 döndürüyordu ve arayüz "beklenmeyen hata" yazıyordu; `fallbackCode` artık `body_too_large` verir. (2) Vite 4 KB'tan küçük Fredoka `latin-ext` dosyalarını CSS'e gömüyor, CSP `font-src 'self'` de bunları engelliyordu: ğ, ş, ı, İ yedek yazı tipiyle çiziliyordu. `assetsInlineLimit` woff2'yi dosya olarak bırakır; CSP gevşetilmedi.
**Doğrulama (üretim kopyasında, yerelde):** 91 MB quiz yedeği indirildi ve başka hesaba geri yüklendi. Sonuç, soru ve grup dosyaları Microsoft Excel'de uyarısız açıldı; Excel'de doldurulan iki şablon geri alındı. Playwright Firefox 159: vurgu, geri al, yazı tipi yükleme, özel yazı tipi, yansıtma, katılım ve cevap. Safari ⌘Z: sistem WebKit'inde gerçek tuş olaylarıyla hata çıkmadı, kod değişmedi.
**Açık konular:** Safari uygulamasının kendisi ve iOS denenmedi. `izleme` (kesinti ve başarısız yedek uyarısı) ertelendi.

## 2026-12-18 — Yedek: sunucu dışı kopya ve otomatik geri yükleme denemesi

**Kararlar (kullanıcı):** sunucu dışı hedef Cloudflare R2.
**Yapılanlar:** `backup.sh` yarım dosya bırakmaz (`.part`), her yedeği `verify-backup.sh` ile geçici PostgreSQL'e geri yükleyip medyayı denetler, `rclone crypt` ile şifreli kopyalar ve geri okuyup karşılaştırır. Uzakta `daily` 30 gün durur. Doğrulama hatası kopyayı engellemez ama eski uzak yedekler silinmez. `deploy.sh` yalnız yerel yedek alır (R2 kesintisi dağıtımı durdurmasın).
**Doğrulama:** yerelde, R2 yerine `rclone serve s3` ile: tam akış, bozuk dump, eksik medya, kapalı veritabanı, uzaktan geri alma, eski kopyaların silinmesi. Gerçek R2'de deneme verisiyle: yükleme, geri okuma, indirip geri yükleme, silme.
**Canlı (2026-12-18):** `rclone.conf` kuruldu, elle yedek başarılı; R2 kopyası indirilip geri yüklendi, satır sayıları canlıyla aynı.
**Açık konular:** başarısız yedeği haber veren uyarı yok (izleme adımı).

## 2026-12-18 — Editörde canlı vurgu ve yazı tipi (2026.12.6)

**Kararlar (kullanıcı):** kalın/italik ve yazı tipi, yazılan kutunun içinde görünür (WhatsApp gibi).
**Yapılanlar:** `RichField`: gerçek metin alanı kalır, biçimli kopya üstüne çizilir. Kalın kontur, italik tarayıcı eğimiyle verilir; harf genişliği değişmediğinden imleç kaymaz.

## 2026-12-18 — Cevap açılınca grup adları (2026.12.5)

**Kararlar (kullanıcı):** şıkların altında logo + numara yerine ilk cevap verenlerin şekli ve adı, en çok iki satırda 5 grup, kalanlar "+N" (onaylı prototip).
**Yapılanlar:** `DisplayTeam.answer_order` (kabul zamanına göre sıra; yalnız `revealed`, sızıntı testiyle korunur); `PickedNames` sığan ad sayısını ölçer. Puan ad başına değil, doğru şıkta bir kez yazılır. Değer tahmininde en yakın 6 grup.
**Açık konular:** host girişinde sıra, giriş sırasıdır; gerçek projeksiyonda okunurluk denenmedi.

## 2026-12-18 — Host ekranı yeniden yazıldı (2026.12.5)

**Kararlar (kullanıcı):** onaylı prototip uygulanır; cevap girişi klavyeyle art arda; yansıtma ekranı başka cihaz için bağlantı/QR ile de açılır.
**Yapılanlar:** Sabit kumanda çubuğu (tek birincil düğme hep aynı yerde, Boşluk her durumda birincil; "Cevabı aç" 0.6 sn basılı), hızlı cevap tablosu (`TeamPane`, `useAnswerWriter`: grup başına sıra, aynı `request_id` ile yeniden deneme), grup penceresi, "Düzelt ve ayarlar" çekmecesi, etap özeti, `DisplayDialog`. Sunucu: `HostState.results.questions` (soru başına doğru sayısı) ve `next_question.type/options` (yalnız host). Eski `S T D Z F R X` ve rakamla grup seçme kısayolları kalktı.
**Kararlar (teknik):** Birincil düğmenin ipucu düğmenin dışında durur; erişilebilir ad yalnız eylemdir (axe `label-content-name-mismatch`). Durum değişince düğme 350 ms kilitli kalır.
**Doğrulama:** `go test`, tsc, eslint, Vitest, Playwright (axe ve yalnız klavyeyle tam akış dahil); gerçek sunucuda 14 grupla 1366×768, 390×844 ve 360×640.
**Açık konular:** gerçek telefonda ve gerçek projeksiyonda denenmedi.

## 2026-12-18 — Excel şablonu, tek sonuç dosyası ve quiz yedeği (2026.12.4)

**Kararlar (kullanıcı):** soru yükleme Excel, CSV kabul edilmeye devam eder; dil başına bir sayfa, `No` ile eşleşir; sonuçlar dört sayfalı tek dosya; quiz yedeği (.zip) indirilir ve geri yüklenir.
**Yapılanlar:** `services/sheet.go` (şablon, xlsx okuma), `import.go` iki biçimi tek tabloya çevirip tek kuraldan geçirir; `results_xlsx.go`; `backup.go`. `results.csv`, `answers.csv`, `score-events.csv`, `export.json`, `import-template.csv` ve `pkg/csvsafe` kalktı. Excel kütüphanesi `excelize` 2.11. Yedek, quiz'in dilleri sonradan değişmiş olsa da geri yüklenir. Şablonun Tür sütunu üç soru türünü de alır; sayı hücresinde görüntü değil değer okunur. "A, Z" gibi kısmen yanlış doğru cevap artık hata verir. Yarışmanın hazır grupları da aynı panelle eklenir (`team_import.go`; yalnız ad, kimlik ve kod otomatik; aynı ad ikinci kez eklenmez).
**Düzeltme:** nginx soru dosyasını 64 KiB'ta kesiyordu (API sınırı 1 MiB); rotaya kendi sınırı verildi.
**Doğrulama:** `go test ./... -race`, tsc, eslint, Vitest; Chromium'da şablon → önizleme → içe aktarma → yedek → geri yükleme; 64 MiB bellekli nginx konteynerinden 66 MB yedek gidiş-dönüşü.
**Açık konular:** dosyalar Microsoft Excel'de açılmadı (macOS Hızlı Bakış ile bakıldı); canlıdaki host proxy'nin gövde sınırı denetlenmeli.

## 2026-12-18 — Kalın/italik, hazır yazı tipleri ve stüdyo sağ tık menüsü (2026.12.4)

**Kararlar (kullanıcı):** vurgu seçili kelimelere ve dört metnin hepsine (soru, şık, pasaj, açıklama); yazı tipi hem temadan hem soru başına; sağ tık soru listesi, quiz/yarışma kartları, tema/medya ve boş alanda.
**Yapılanlar:** Vurgu metnin içinde `**`/`*` işaretiyle saklanır (şema değişmez, HTML yok); çözücü `lib/richText.ts`, çizim `RichText`. İşaret harf/rakama bitişik olamaz ("2*3*4" düz kalır); düğme tam kelimeye uygulanır. Cevap CSV'sinde işaretler silinir (`stripEmphasis`, aynı kural). Yazı tipi: `font` sütunu (migration 0014), oyuna kopyalanır, yalnız display'e gider; temaya aynı dört tip eklendi. Sağ tık: `ContextMenuProvider` + `useContextMenu`; metin alanı, diyalog, seçili metin ve Shift+sağ tıkta tarayıcı menüsü kalır; silme menü içinde onay ister. Tema çoğaltma yeni (hazır temanın düzenlenebilir kopyası). Başka bir soru silinince açık editör yerinde kalır.
**Açık konular:** işaretler karakter sınırına sayılır.
**Sonradan kapatılanlar:** vurgu `insertText` komutuyla yazılır, Ctrl+Z geri alır; quiz JSON dışa aktarımına `image_layout`, `text_size`, `font` eklendi.

## 2026-12-18 — Sürüm kod adı aya bağlandı

**Karar (kullanıcı):** kod adı artık sürüme değil aya ait. 2026.12.* sürümlerinin hepsi "Cetvel" ("Tebeşir" ve "Pergel" adları kalktı); 2027.01.* yeni bir ad alacak (ad henüz seçilmedi).
**Yapılanlar:** `changelog.ts` girdileri, CODING_RULES §9 ve DESIGN güncellendi; kuralı `changelog.test.ts` korur.

## 2026-12-17 — Yarışma düzenleyicisi alt menülere bölündü

**Yapılanlar:** Yarışma düzenleyicisi tek uzun sayfa yerine sekmeler: Genel (ayarlar + silme) · Etaplar · Eşitlik soruları · Hazır gruplar (`SectionTabs`, WAI-ARIA sekmeleri, ←/→/Home/End; seçim `?bolum=` ile adreste). Yarışma oluşturma ve Genel sekmesinde yanıt modu, tema, kapak ve grup ekranı "Diğer ayarlar" altında katlı (`QuizForm` `collapseExtras`; doğrulama hataları yalnız açık alanlarda olduğundan gizli hata kalmaz). Quiz formları değişmedi.
**Doğrulama:** tsc, eslint, Vitest (yeni sekme testi `QuizPages.test.tsx`); tarayıcıda Genel ve Etaplar sekmeleri.

## 2026-12-17 — Büyütme ve kapatma: gözden geçirme düzeltmeleri

**Yapılanlar:** "Açık oyunu bitir ve yenisini başlat" artık onay ister ve yarışma "Oyna" penceresinde de var (ortak `OpenGameChoice`). `start_timer` büyütmeyi kapatır (metin büyütmesi şıkları gizler); metin büyütmede video susar, kapanınca sunucunun oynat durumu uygulanır. Medya büyütmesi kalan yüksekliği doldurur (`FitToHeight` `--fit-h` yazar), süre halkası medyanın sağ üst köşesinde kâğıt zeminde; metin büyütmesi dikeyde ortalı. Ara slaytta medya büyütme (`set_zoom` `slide_shown`'da; `text` 400, medyasız 409 `no_media`); başlık gizlenir, video slayt alanını doldurur. Stüdyo önizlemesi kırpılacak soruda uyarır (`data-clipped`); pasajlı soruda "medya önde" seçilince altta yerleşime düşüleceğini söyler. Bitirme: iptal ile bitirme arasında yeni oturum açılırsa 3 kez yeniden denenir. Sızıntı izin listesi sıralanmadan, yalnız iki anahtar eklenerek güncellendi.
**Doğrulama:** `go test ./...`, tsc, eslint, Vitest; tarayıcıda 1920×1080: videolu soruda medya/metin büyütme (iframe aynı öğe kalıyor), ortalı metin, süre başlayınca kapanma, slaytta video büyütme.
**Açık konular:** önizleme üst çubuğu çizmediği için kırpma uyarısı gerçekten biraz iyimser; host'taki büyütme düğmeleri tarayıcıda tıklanmadı (API ile sürüldü); videonun gerçekten durduğu oynatıcıdan okunamadı (kod yolu mevcut "perde" duraklatmasıyla aynı).

## 2026-12-17 — Açık oyunu tek adımda kapatma

**Yapılanlar:** `POST /games/:id/finish` isteğe bağlı `{"abort_session": true}` alır: açık oturum (lobi ya da oyun ortası) önce `abort` edilir, sonra oyun biter. Stüdyonun "Bitir"i bunu gönderir (onay metni oturumun da biteceğini söyler); "Oyna" penceresinde `game_open` hatasında "Açık oyuna git"in yanına "Açık oyunu bitir ve yenisini başlat" eklendi (bitirir, yeni `request_id` ile yeniden açar). Önceden host ekranında iptal + stüdyoda bitir gerekiyordu. Şartname §3.3 güncellendi.
**Doğrulama:** `go test ./...`, Vitest (yeni senaryo `Quizzes.test.tsx`), yerel API'de soru ortasındaki oyun tek istekte bitti.

## 2026-12-17 — Uzun soru, soru boyutu, "medya önde" ve canlı büyütme

**Yapılanlar:** Soru cümlesi sınırı 280 → 500 rune (stüdyo, CSV, `buildQuestion`); stüdyoda 280'i aşınca "projeksiyonda küçülür" uyarısı. Soruya `text_size` (`normal`/`large`/`huge`, oyuna kopyalanır); display kademesi iki büyük basamakla genişledi (6.5/7.5 rem), 380 üstü bir basamak daha küçülür. `image_layout`'a `media` (medya önde: medya 38 rem yüksekliğinde solda, şıklar sağda, soru bir kademe küçük). Oturuma `zoom` (`none`/`text`/`media`) ve host eylemi `set_zoom` (question_shown … revealed; medyasız soruda `no_media`; yeni soru/slayt sıfırlar). Display büyütmede öğeleri silmez, `.d-zoom-out` ile gizler: video yeniden başlamaz. Metin büyütmede punto soru boyutundan bağımsız, uzunluğa göre (10 → 5.5 rem). Host'ta "Soruyu büyüt / Medyayı büyüt" düğmeleri. Migration 0013; sızıntı izin listesine yalnız display için `question.text_size`, `question.zoom`. Şartname §3.8, §3.11, §4.3, S26 ve DESIGN §8.6 güncellendi.
**Doğrulama:** `go test ./...`, tsc, eslint, Vitest 604 (yeni: `zoom.test.tsx`, `zoom_flow_test.go`), build + bütçe 135.3 KB. Tarayıcıda 1920×1080: kocaman soru, metin büyütme, medya önde, medya büyütme ve 345 karakterlik soru (kırpma yok).
**Açık konular:** stüdyo editöründeki yeni seçimler tarayıcıda denenmedi (birim testleri var); videolu soruda büyütme gerçek oynatıcıyla denenmedi.

## 2026-12-16 — İnceleme bulguları: temizlik, yarım uçlar, paket boyutu

**Yapılanlar:** Play: ilk state çekimi başarısızsa "Bağlanılamadı" uyarısı (yoklama yeniden dener); puan tablosu başlığı "Puan durumu"; "Başka oyuna katıl" `DELETE /play/session` ile cihazı sunucuda da iptal eder. Host: "Eylemler → Grup cihazları" (hazır gruplarda grubun cihazları, onaylı çıkarma; uçlar zaten vardı). Display: tema `background_image` lobi ve finalde %85 kâğıt örtüyle zemin (DESIGN §5.1.1). SSE 403'te (başka rolün belirteci) yeniden bağlanmaz; şartname §8.1 sunucunun 403 `forbidden` davranışıyla hizalandı, ölü `wrong_token_type` çevirisi silindi. Ölü export'lar silindi (`ScreenPlaceholder`, `abortSession`, `getGame`, `getScoringRules`, `checkPassword`, `cardsKeys`, `isColorKey`, kullanılmayan tipler). Tek kaynağa inenler: hata çevirisi (3 kopya) `lib/errorText`, katılım kodu biçimi (iki farklı kural) `lib/joinCode`, `isTypingTarget` `lib/keyboard`, `COLOR_KEYS` `lib/theme`, play `QUESTION_STATUSES`. İki `SOUND_SLOTS` listesine eşleşme testi. Host ve display çevirileri ana paketten çıktı (rota ile tembel): giriş JS 142.5 → 135.3 KB gzip.
**Kararlar:** `formatClock` kopyaları farklı biçimler olduğundan birleşmedi (play'e 0 alt sınırı eklendi). State isteklerindeki satır tekrarları (oyun 3×, oturum 2×, etap grupları 2×) giderilmedi: kazanç ~%15, sızıntı korumalı `PublicState` yoluna nesne taşımayı gerektiriyor; 100 grupta p95 145 ms (sınır 300); üretimde ölçülünce yeniden değerlendirilir. Grup logosu ertelendi: API ve testler duruyor, stüdyoda yükleme ve ekranlarda çizim için DESIGN'da tasarım yok.
**Doğrulama:** tsc, eslint, Vitest 600, `npm run build` + `check:budget`. Tarayıcıda /display, /host/pair ve /studio tembel çevirilerle açıldı.
**Açık konular:** grup logosu tasarımı; state sorgu tekrarları (üretim ölçümü).

## 2026-12-16 — Grup sınırları: açık girişte 100, hazır gruplarda etap başına 40

**Yapılanlar:** Yük testi (`backend/test/load`) yerelde ölçüldü: 20 grup cevap p95 18 ms; 4 eşzamanlı oyun / 80 grup 40–46 ms; 100 grup cevap p95 108 ms, state p95 145 ms, hata 0, 20 oyunculu yeniden bağlanma testi geçti. İstek başına SQL: play state 17–22, host 33, `start_timer` 44; N+1 yok, 100 grupta yavaşlama aynı anda gelen 100 yenilemenin 25 bağlantılık havuzda beklemesinden. Sınırlar: `maxOpenTeams = 100` (101. katılım `game_full`), `maxTeamsPerStage = 40`. Grup kimliği renk, şekil ve dolgu üçlüsüyle benzersiz (`team_identity_taken`, eski `team_color_taken`/`team_shape_taken` kalktı); öneri formülü `identityAt` 400 tekrarsız kimlik verir, ilk 20'si eskisiyle aynı, stüdyo aynı formülü kullanır. `/play/pin` ve `/play/join` ayrı IP kovalarında (5/s, 300 burst): okul NAT'ında yüz telefon tek IP'den gelir; kaba kuvvete karşı başarısızlık koruması (`failGuard`) duruyor. Host sayacı, etap grup diyaloğu ve yarışma "Oyna" seçimi yeni sınırları kullanıyor. Display: 20 üstünde lobi pul ızgarası + son katılan 6 grup (hazır gruplarda bekleyen gruplar); puan tablosu en çok 20 satır (etap sonucunda kesme dışarıdaysa çevresi, `boardWindow`), altta "+N grup daha · sıranız telefonunuzda"; final birinciler satırı en çok 5 ad, basamakta 3'ten fazla eşitte 2 pul + "+N". Tarayıcıda 1080p'de iki eski taşma da düzeldi: iki sütunlu tablo satırları eziliyordu (ad/puan 40 px'e indi), podyum başlığa taşıyordu (basamaklar alanın yüzdesi, pul 9 rem). Şartname §3.6/§8/§9.4/E14, DESIGN §3.1.4/§5.1.1/§5.1.6/§5.1.8 güncellendi.
**Kararlar (kullanıcı):** açık giriş sınırı 100; kimlik kuralı renk+şekil+dolgu birlikte; display'de ilk 20 + özet, lobide pul ızgarası + son katılanlar.
**Doğrulama:** `go test ./...`, tsc, eslint, Vitest 593 (yeni: `identity_test.go`, `largeGame.test.tsx`). Tarayıcıda 1920×1080: 100 gruplu açık oyunda lobi, puan tablosu ve final; 5 gruplu finalde podyum; 40 hazır gruplu iki etaplı yarışmada lobi ve etap sonucu (30 grup kesmede eşit, tablo eşit bloktan açıldı).
**Açık konular:** üretim VPS'inde ölçülmedi; state isteklerini eşzamanlı isteklerde tek hesaplamak (singleflight) ölçüme bırakıldı.

## 2026-12-14 — Yarışma: etap sistemi quiz'den ayrıldı

**Yapılanlar:** Yeni içerik nesnesi **Yarışma** (`competitions`, `competition_stages`, 0009): sıralı etaplar, her etap bir quiz'in tamamı ya da quiz başına imleçle alınan bir dilimi. Hazır gruplar `quiz_teams` → `competition_teams` (0010); göç, grubu ya da hazır grup oyunu olan her quiz için tek etaplı bir yarışma açar, kart kodları değişmez, bitmiş ve açık hazır grup oyunları yarışmaya taşınır. `POST /competitions/:id/games` tüm etapları açılışta kopyalar; tema ve diller yarışmadan, etap quiz'inde eksik dil quiz'in varsayılan metniyle doldurulur. Quiz'in "Oyna"sı hızlı oyun oldu (yalnız açık giriş, tek tur); `default_join_mode` kalktı (0011). Sahiplik, medya ve tema kullanım denetimleri yarışma oyunlarını kapsıyor; sızıntı testleri yarışma oyununda da çalışıyor. Stüdyo: Yarışmalar menüsü (`Alt+Y`), düzenleyici (Genel / Etaplar / Hazır gruplar), yarışma "Oyna" diyaloğu, ortak oyun geçmişi. Şartname (§3.3, §3.3a, §3.5, §3.6, §8.3, §8.3a, §8.4, S32/S35/S38), DESIGN §5.4, ROADMAP Faz 5.5 güncellendi. Backend adımlarını ve quiz tarafı sadeleşmesini Codex (gpt-6.3-astra) yazdı, doğrulama ve stüdyo yarışma ekranları ana oturumda.
**Kararlar (kullanıcı):** `docs/COMPETITIONS.md` Y1–Y10; eşitlik çözümü ayrı iş (`docs/TIEBREAK.md`, §6.6 ve S09 o PR'da).
**Doğrulama:** `go test ./...` (migration eşdeğerliği ve 0010 veri göçü testi dahil), tsc, eslint, Vitest 577, Playwright 15 (README ekran görüntüsü testi isteğe bağlı, çalıştırılmadı). Ayrı boş DB'de seed + tarayıcıda: demo yarışmada aynı quiz iki etaba bölündü (2 + 1 soru, ilk 2 geçer), yarışma oyunu açıldı, host paneli lobide; API'de etaplar doğru. Quiz hızlı oyun diyaloğu açıldı.
**Açık konular:** etap sıralaması sürükle-bırak değil ↑/↓; yarışma düzenleyicisi sekmeli değil, bölümler alt alta; yarışma formu quiz formunu kullanıyor (metinler "quiz" diyebilir); `Quizzes.test.tsx` arama testi yük altında bir kez kararsız düştü.

## 2026-12-13 — Sürüm adları, sürüm notları ve beta işareti

**Yapılanlar:** Sürüm notlarının tek kaynağı `frontend/src/lib/changelog.ts` (sürüm, kod adı, tarih, TR/EN maddeler; ilk girdi sitedeki sürüm). Açılış sayfası ve studio'da wordmark yanında "Beta" rozeti ve imza altında sürüm satırı (`2026.12.1 “Tebeşir” · Beta · Yenilikler`); herkese açık `/changelog` sayfası; studio'da son görülen sürüm güncel değilse bir kez "Neler yeni" penceresi (otomasyon tarayıcısında açılmaz). DESIGN §9.3'e işlendi. Agent kuralı: kullanıcıya görünen değişikliğin sürüm notu PR'dan önce yazılır (CLAUDE.md, CODING_RULES §9 ve PR listesi, §10).
**Kararlar (kullanıcı):** sürüm biçimi tarih + kod adı (`YYYY.AA.N`, kırtasiye teması); changelog ayrı sayfa + güncelleme sonrası pencere; beta işareti yalnız açılış ve studio'da. Backend `/api/v1/version` commit SHA'sını döndürmeye devam eder (deploy duman testi SHA'yı arıyor).
**Doğrulama:** Vitest 568, tsc, eslint.

## 2026-12-13 — Yeni ses paketleri: Sorla Gerilim ve Sorla Kalem

**Yapılanlar:** İki yeni sistem ses paketi (13'er yuva) `backend/cmd/seed/sounds/{gerilim,kalem}/` altına eklendi, `soundPacks` listesine girdi; seed ve `seed sound-packs` eksik olanları açar, stüdyo paketleri kendiliğinden listeler (ön yüz değişmedi). Renkler stüdyo şablonlarından: Gerilim = Gece, Kalem = Defter. Sesler ElevenLabs (sound effects v3) ile yuva başına 4'e kadar aday üretildi, dinleme sayfasında yuva yuva seçildi; sondaki sessizlik kırpıldı, yuva başına azami süre ve 150 ms fade, sabit kazançla −18 LUFS (final/stage −16) hedeflendi, tepe −3.5 dBFS'te tutuldu (limiter yok; geçici sesi baskın kısa seslerde LUFS hedefin altında kalır). DESIGN §7.5 tablosu güncellendi.
**Kararlar (kullanıcı):** "Kim Milyoner Olmak İster" havası istendi; adı ve müziği gerçek bir TV programına ait olduğundan kopyalanmadı, özgün gergin stüdyo sesleriyle "Sorla Gerilim" adı verildi. İkinci paket kalem-kâğıt teması.
Tema düzenleyicide ses paketi seçimi radyo listesinden kart ızgarasına geçti (`soundPackLogic.ts`, `SoundPackPreview.tsx`): kartın tamamı tıklanır, köşede "Seç"/"✓ Seçili" etiketi, kartta kısa açıklama ve **Sesler** düğmesi; Sesler açılır penceresi 13 yuvayı seçimi değiştirmeden tek tek dinletir (Damga için display sentezi). Seçili kartın kenarı, gölgesi ve etiketi vurgu renginde.
**Doğrulama:** `go test ./cmd/seed/...` (4 tema × 13 yuva), tsc, lint, `Themes.test.tsx` 16 (yeni: önizleme çalar/durdurur, seçim değişmez). Demo stüdyoda önizleme tarayıcıda denendi (mp3'ler yüklendi, düğme durumu doğru); canlı oyunla deneme yapılmadı.

## 2026-12-12 — Soru editörü: canlı display önizlemesi ve tek sütunlu sade düzen

**Yapılanlar:** Soru editörüne önizleme eklendi: kaydedilmemiş form değerleri (`previewLogic.ts`, Codex ile) `DisplayState`'e çevrilip display'in gerçek `QuestionStage` bileşeniyle 1920×1080 kutuda çizilir ve sütuna ölçeklenir. Quiz teması `buildThemeCss(theme, selector)` ile yalnız kutuya uygulanır; display boyut tokenları `[data-display-preview]` kapsamında da geçerli. "Cevabı göster" doğruyu yalnız istenince işaretler; ses, video ve geri sayım çalışmaz. Ardından editör tek sütuna indi: sağ panel kalktı; tip, süre, puan, medya, "Daha fazla" ve "Önizle" tek çerçevede hap düğmeler (satırı doldurur, dar ekranda sarar); her düğme altında kendi bölmesini açar, kapalı bölmede hata varsa düğme uyarı rengine döner. Çoğalt/Sil dil satırında. Şık ve medya ızgaraları `@container` ile sütun genişliğine göre diziliyor. Codex incelemesinden: önizlemede tema fontu ve şık satırı yüksekliği düzeltildi; `QuestionStage` görsel URL değişince hata durumunu sıfırlıyor (`key`).
**Kararlar (kullanıcı):** editör P0 prototipten ve eski DESIGN §5.4'teki üç sütunlu slayt editöründen bilerek ayrılır; düzenlenebilir 16:9 slayt yerine istenince açılan önizleme. DESIGN §5.4, REDESIGN, ROADMAP ve THEME_AUDIT buna göre güncellendi.
**Açık konular:** görsel yalnız yüklenmiş medya sayfalarından çözülür; görsel "altta" yerleşiminde `max-h-[32vh]` editör penceresine göre hesaplanır; doğru/yanlış ve sayısal tipler yeni düzende tarayıcıda denenmedi; `StudioShortcuts.test.tsx` bir kez kararsız düştü.

## 2026-12-11 — Ses paketleri canlıda: dağıtımda seed, düzenleyicide doğrudan seçim

**Yapılanlar:** Paketler canlıda yoktu: dağıtım seed çalıştırmıyordu, üretimde seed de `SEED_ADMIN_*` olmadan paketlere gelmeden duruyordu (bu bilgiler sunucuda tutulmaz). Yeni `seed sound-packs` alt komutu yalnız eksik paketleri açar (yönetici/demo yok, varsa yazmaz); `ops/deploy.sh` `up --wait` sonrası `run --rm --no-deps --entrypoint /app/seed api sound-packs` çalıştırır (api ortamı ve `/uploads` volume'ü). Tema düzenleyicide ses paketi seçimi Gelişmiş'ten çıktı: radyo grubu *Damga (yerleşik)* / Sorla Sade / Sorla Egzotik; elle değişmiş yuvalar *Özel* görünür; seçim hemen forma yazılır.
**Kararlar (kullanıcı):** iki paket herkeste görünsün, temada doğrudan seçilsin.
**Doğrulama:** `go test ./cmd/seed/` (yeni `TestRunSoundPacksProductionWithoutAdmin`: üretim, yönetici yok, iki çalıştırma), `bash -n ops/deploy.sh`, tsc, lint, Vitest 526.
**Açık konular:** deploy.sh değişikliği yalnız gerçek dağıtımda denenir; seed hata verirse dağıtım kırmızı biter (site yine ayaktadır).

## 2026-12-11 — Sorla ses paketleri (Sade, Egzotik)

**Yapılanlar:** İki hazır ses paketi (13'er yuva, MP3) `backend/cmd/seed/sounds/` altında gömülü; seed her çalıştırmada (üretim dahil, şifre sıfırlama hariç) eksik paketi sistem teması olarak açar: dosyalar `Media.Upload` ile owner_id NULL medya olur, aynı sha256'lı medya yeniden kullanılır (yarım kalan çalıştırma çoğaltmaz). Stüdyo tema düzenleyicisinde "Ses paketini uygula" 13 ses yuvasını paketin medyasıyla doldurur (logo/renk korunur); `MediaPicker` kütüphanede olmayan sistem sesini "Sorla ses paketi" olarak dinletir. DESIGN §7.5 eklendi.
**Kararlar (kullanıcı):** iki paket — sade ana tema ve sinematik egzotik tema; sesler dinleme sayfasında yuva yuva seçildi (ElevenLabs, 2026-12-11). Uygulama tüm ses yuvalarını değiştirir (yalnız boşları doldurma yok); kayıt ayrıca yapılır.
**Doğrulama:** `go test ./cmd/seed/` (`TestSoundPacksValid`, run iki kez + üretim: 2 tema × 13 yuva, 23 medya, diskte dosya), `go test ./internal/...`, tsc, lint, Vitest 525 (yeni: paket uygulama testi). Ayrı DB'de gerçek seed çalıştırması iki temayı açtı. Tarayıcıda canlı deneme yapılmadı.
**Açık konular:** azaltılmış harekette final/stage kısaltması dosyalara uygulanmıyor; paket dosyası değişirse seed mevcut temaya dokunmaz (ad varsa atlar) — güncelleme için yeni ad ya da elle silme gerekir.

## 2026-12-11 — Display: aynı sekmeye yeni bilet

**Yapılanlar:** Display açıkken aynı sekmeye yeni `/display#t=…` yapıştırılınca yalnız `#` değiştiği için sayfa yüklenmiyor, bağlantı kancası yeniden çalışmıyordu; ekran eski oyunda ya da "oturum bulunamadı"da kalıyordu. Artık `hashchange` ile yeni `t` gelince sayfa yenilenir (eski sorgu önbelleği ve SSE temizlenir).
**Kararlar:** dış denetim raporundaki (`agy-report.md`) display bulguları kodla karşılaştırıldı; rapor eski bir sürümü (`#k=`, `displayConnect`) anlatıyor. D-01 (geçici hatada token silinmesi), D-02 (ses açılmayınca Başlat katmanı), D-04 (akış açıkken hatalı çekimde yoklama) zaten düzeltilmiş ve testli; yalnız D-03 geçerliydi. D-06 da geçerli: DESIGN §3.2 `latin-ext` alt kümesinin önyüklenmesini şart koşuyor, `index.html`'de önyükleme yok.
**Doğrulama:** Vitest display 139 (yeni: hashchange testi), tsc, lint.
**Açık konular:** D-05 (yoğun olayda istek iptali, aynı anahtarla çok ekranın ortak hız sınırı) kodla denetlenmedi; D-06 (yazı tipi önyüklemesi) yapılmadı. Tarayıcıda gerçek biletle denenmedi.

## 2026-12-11 — Display medya boyutu ve video başlatma

**Yapılanlar:** Alt yerleşimde medya artık tam genişlik ince şerit değil: soru üstte, medya solda 16:9 büyük, şıklar sağda tek sütun (5–6 şıkta iki sütun), süre halkası küçülüp soru satırına geçer. Eski düzen sığmadığı için `FitToHeight` her şeyi ~%75'e küçültüyordu. Yan yerleşimde kutu 16:9 (48×27 rem): video bantsız dolar. Video: komutlar oynatıcının `onReady`'sinden önce gidip kayboluyordu; artık hazır olmak beklenir, oynatıcı durumu (`infoDelivery.playerState`) izlenir, oynamıyorsa `playVideo` saniyede bir yinelenir, 3. denemede sessize alınıp oynatılır (sesli otomatik oynatma engeli).
**Doğrulama:** Vitest 520, `display-layout` + `full-flow` e2e. Geçici e2e: 1080p ekran görüntüleri (altta medya 423×240 → 846×476 px, yanda video 556×311 → 740×416 px); otomatik oynatmalı video START'lı ve START'sız açılışta oynuyor (durum 1), host durdur/oynat çalışıyor.
**Açık konular:** sessize alma yedeği gerçek bir otomatik oynatma engeliyle denenmedi (headless Chromium engellemiyor); sessiz başlayan video sonradan sesli açılmaz.

## 2026-12-11 — Soru tipleri: çok doğrulu, doğru/yanlış, değer tahmini

**Yapılanlar:** Çoktan seçmeli soruda birden çok doğru şık işaretlenebilir (tek doğru indeksi kaldırıldı, migration `0006_multiple_correct.sql`; hata kodu `exactly_one_correct_required` → `correct_option_required`; reveal'da `correct_option_ids`). Yeni tipler (migration `0007_question_types.sql`): `true_false` (iki sabit şık, metinleri sunucu yazar) ve `numeric` değer tahmini (`questions/game_questions.correct_value`, `answers.numeric_value`, `answers.option_id` ve `session_questions.correct_option_id` NULL olabilir). Play'de sayı girişi, display'de reveal'da doğru değer ve uzaklığa göre sıralı tahminler, host'ta perdeli doğru değer ve sayı ile cevap girişi; stüdyoda tip seçici.
**Kararlar (kullanıcı):** çok doğruda grup tek şık seçer, doğrulardan biri yeter; tahminde en yakın grup(lar) tam puan alır (eşitlikte hepsi), diğerleri 0; ondalık var, birim yok.
**Doğrulama:** `go test -p 1 ./...` (yeni: `TestMultipleCorrectOptions`, `TestNumericEstimate`, `TestQuestionTypesHTTP`), tsc, lint, Vitest 517. Geçici e2e: D/Y, iki doğrulu ve tahmin sorusu play + display'de uçtan uca (42,5'e 40 ve 45 eşit uzaklıkta, ikisi de +10).
**Açık konular:** değer tahmininde rekey yok (doğru değer oyunda değiştirilemez); CSV içe aktarma yeni tipleri desteklemiyor (yalnız çoktan seçmeli, çok doğru `A,C` ile); play'de tahmin sorusunda soru metni yine yalnız display'de.

## 2026-12-11 — Sorular arası ara slayt

**Yapılanlar:** Quiz'e sorular arasında gösterilen ara slayt eklenebilir (`quiz_slides`; başlık isteğe bağlı, görsel ya da YouTube videosu; migration `0005_interstitial_slides.sql`). Slayt bir sorunun arkasına bağlanır (NULL: en baş), soru taşınınca onunla gider; soru silinince önceki sorunun grubuna geçer. Oyun açılışında `game_slides` olarak dondurulur. Yeni durum `slide_shown` ve eylem `show_slide` (varsayılan: sıradaki gösterilmemiş slayt; `session_slides` izler). `set_video_playing` slayt videosunda da çalışır. Display slaytı başlık + görsel/video olarak gösterir; play yalnız "Ekrana bakın" görür, slayt içeriği almaz. Host'ta sıradaki slayt önizlemesi; İleri (Space) önce slaytı açar, "Soruyu göster"/N slaytı atlar. Stüdyoda slaytlar soru listesinde bağlı oldukları sorunun altında, "Ara slayt ekle" ve slayt editörü (video alanları soru editörüyle ortak `VideoFields`).
**Kararlar (kullanıcı):** soru listesinde ayrı öğe; içerik görsel, YouTube videosu ve başlık; sırası gelince otomatik (İleri önce slayt), host atlayabilir.
**Doğrulama:** `go test -p 1 ./...`, tsc, lint, Vitest 510. Geçici e2e: stüdyodan slayt kaydı, host önizlemesi, Space → display'de slayt (başlık + görsel), Space → soru 1.
**Açık konular:** quiz JSON dışa aktarımı slaytları içermiyor. Slaytlar listede ↑/↓ ile taşınır (grup sınırında komşu soruyu aşar); sürükle-bırak yok.

## 2026-12-11 — Soruya YouTube videosu

**Yapılanlar:** Soruya görselin yerine YouTube videosu eklenebilir (`video_id`, isteğe bağlı başlangıç/bitiş saniyesi, `video_autoplay`; migration `0004_question_video.sql`, görsel+video CHECK ile birlikte olamaz). Stüdyo adresi (`video_url`) sunucuda kimliğe çevrilir (`ParseYouTubeID`, yalnız YouTube alan adları). Oturumda `video_playing`: `show_question` sorunun otomatik oynatma ayarıyla kurar, host yeni `set_video_playing` eylemiyle oynatır/durdurur. Display `youtube-nocookie` iframe'i açar ve durumu `postMessage` ile uygular (betik yüklenmez, tıklama kapalı); play video bilgisi almaz. CSP'ye `frame-src https://www.youtube-nocookie.com`.
**Kararlar (kullanıcı):** oynatma modu soru başına seçilir (otomatik / host başlatır), host her iki modda da durdurabilir; görsel ya da video; başlangıç/bitiş seçilebilir.
**Doğrulama:** `go test -p 1 ./...`, tsc, lint, Vitest 506, e2e 15/15. Gerçek YouTube oynatıcısıyla geçici e2e: host Oynat → oynatıcı durumu 1 (oynuyor), Durdur → 2; play sayfasında video kimliği yok.
**Açık konular:** display yeniden bağlanınca video baştan (aralığın başından) başlar; internet yoksa video açılmaz; CSP yalnız nginx'te (vite dev'de denenmedi).

---

## 2026-12-06 — Faz 5: sürümlü migration, üretim compose, yedek ve dağıtım akışı

**Yapılanlar:** Üretim şeması artık gömülü SQL migration'larıyla kurulur (`internal/models/migrations/0001_baseline.sql`, `models.MigrateSQL`: `schema_migrations`, danışma kilidi, tek transaction). Baseline, AutoMigrate + `schemaExtras` şemasının `pg_dump --schema-only` çıktısıdır. `APP_ENV=production` iken api ve seed `MigrateFor` ile SQL yolunu, aksi hâlde AutoMigrate'i kullanır. `TestMigrateSQLMatchesAutoMigrate` iki yolu sütun, indeks, kısıt, fonksiyon ve tetikleyici düzeyinde karşılaştırır (bir indeksi silerek kırıldığı görüldü). `/health/ready` açılıştaki migration bitmeden 503 döner. Yeni: `docker-compose.prod.yml`, `ops/{deploy,backup,restore}.sh`, `ops/env.prod.example`, `ops/edge/` (ortak Caddy), `.github/workflows/deploy.yml` (GHCR + SSH, AlterF1 düzeni).
**Doğrulama:** `go test ./... -race` yeşil. Üretim yığını yerelde gerçek imajlarla açıldı: SQL migration, seed (`run --entrypoint /app/seed`), giriş, görsel yükleme ve sunumu, `backup.sh` → veri ve dosya silme → `restore.sh` → geri geldi; api yeniden açılışta migration no-op.
**Kararlar:** ortak edge Caddy, AlterF1 ile aynı sunucu; GHCR + SSH dağıtımı; seed sırrı yalnız komut ortamında; api healthcheck yok. Ayrıntı DEPLOY §14 karar kaydı.
**Açık konular:** sunucu kurulumu (edge Caddy, AlterF1 port geçişi, `/opt/sorla`, `deploy` kullanıcısı, GitHub sırları), yedek cron'u ve sunucu dışı kopya, prova (paket D), dış izleme.

---

## 2026-12-05 — Faz 4.5 kapanışı: host artığı, bağlantı olayları, ölçümler

**Backend (ana oturum):** hub, display ya da başka bir host akışı gelip gidince diğer host akışlarına `changed` gönderir ("Ekran bağlı" ve kumanda çipleri anında tazelenir; player akışları host'a olay düşürmez). İstemcinin bıraktığı istek (`context.Canceled` + istek bağlamı bitmiş) artık 500/ERROR değil 499 + debug log. Yük testi aracı (`test/load`) yeni modele taşındı: yönetici girişi, her çalıştırmada yeni quiz + açık girişli oyun, display bileti, PIN + grup adıyla katılım.
**Frontend (sonnet):** host "Eylemler ▾" menüsü (ARIA menü düğmesi; etap grupları: `pending` etapta tam değiştirme, açık oturumda yalnız ekleme; gerekçeli çekme; oyundan çıkarma), host kısayolları `D` `M` `Z` `1–9`/`A–F` `Delete`, stüdyo `N` `P` `/` Alt+Q/T/H (yazı alanında ve diyalogda yok sayılır).
**Ölçüm:** yük testi 20 grup × 10 tur, yerel ikili + Docker Postgres: cevap POST p50 10,4 / **p95 14,6** / p99 15,8 ms, hata 0, SSE kopma-toparlanma doğrulandı. Lighthouse `/play` (3 koşu): performans 0,95–1, erişilebilirlik 1, en iyi uygulamalar 0,96, LCP ≤ 2,87 sn, CLS 0, toplam 286 KB.
**Doğrulama:** `go test -race -p 1 ./...`, vet, gofmt; tsc, lint, Vitest 483, e2e 14/14.
**Açık konular (Faz 5'i engellemez):** haritadaki host tuşları `P` `O` `X` `E` `G` `F` `+` bağlı değil, `T` haritadan farklı; host'a hazır grup ve kalan soru listesi veren uç yok (sonradan grup ekleme ve "Soru seç" eksik); stüdyo kartlarında ok/Enter gezintisi yok.

---

## 2026-12-05 — Faz 4.5 P6: Uçtan uca doğrulama

**Backend (opus):** kabul kriterleri testlerle eşlendi; eksikler eklendi: açık giriş modunda L1–L4/L7 (`TestLeakOpenMode`, `open_mode` izin listesi), ortak denetleyicide açık L2b taraması, açık modda SSE (L5) + host'un lobide grup çıkarması, L8 rota kapsamı tüm play/display yöntemlerine genişletildi (`TestLeakEntryBodies`), IP başına 60 istek/dk ve 10 dk kilit bitişi, sistem geneli uyarı logu, display biletinin 5 dk ömrü, bir kumandanın diğerini çıkarması, `math/rand` yasağı. **Düzeltme (ana oturum):** sistem geneli PIN uyarısı 300. hatada yazılıyordu; PC "300'ün üstü" der → eşik 301, test sınırı tam denetler.
**E2E (sonnet):** `seed-competition.ts` → `seed.ts` (yalnız yönetici); yeni/yeniden yazılan: `full-flow` (hazır gruplar, CSV 20 soru, 4 grup, 2 etap; 5 soru oynanır), `open-join`, `dual-controller`, `display-layout` (1080p/4K QR oranı, dikey/yatay/16 px görsel kutusu; sınır kutusu denetimi, ekran görüntüsü karşılaştırması yok), `leak` (L9: play DOM, `/api/v1/play/*` gövdeleri ve SSE), `a11y-keyboard` (`?` dört ekranda, yalnız klavyeyle stüdyo → host → display → stüdyo), `a11y` (axe), `reconnect`. Axe'ın bulduğu iki ciddi `label-content-name-mismatch` düzeltildi (soru şeridi düğmesi, tema şablonu düğmesi).
**Doğrulama (ana oturumda):** e2e 14/14, Vitest 465, tsc, lint, `go test -race -p 1 ./...`, gofmt, vet.
**Açık konular:** display bağlanınca backend olay göndermiyor; host'taki "Ekran bağlı" çipi bir sonraki durum çekiminde güncellenir. İstemcinin iptal ettiği istekler (`context canceled`) 500 + ERROR olarak loglanıyor (gürültü). Stüdyo kısayolları `N`, `P`, `/` haritada var, bağlı değil. Faz 4 performans bütçeleri yeni ekranlarda yeniden ölçülmedi.

---

## 2026-12-05 — Faz 4.5 P5: Display bileti, play PIN girişi, tema galerisi

**Yapılanlar:** Display `/display#t=` biletini `POST /display/claim` ile tüketir (hash istekten önce silinir; kendi `sessionStorage`'ındaki host/admin oturumları önce temizlenir); eski `#k=` anahtar yolu ve `displayConnect` silindi. Lobi: açık girişte büyük PIN + `join.url` QR kartı (20 rem, ≤ %30 genişlik, ≤ %45 yükseklik), lobi dışında PIN çipi; soru görseli ≤ %40 yükseklik kutusunda. Şık etiketi play ile ortak `components/OptionTile` + `optionPos` (harf + renk + şekil). Play: PIN → grup adı → katıl ya da grup kodu; `#p=`/`#c=` QR bağlantıları; `team_name_taken`, `invalid_pin`, 429 `Retry-After` mesajı; `PlayQuestion`/`PlayOption` tiplerinde metin/medya alanı yok. Stüdyo tema galerisi: 8 şablon (Kâğıt, Mürekkep, Kara tahta, Defter, Kum, Gece, Nane, Tuğla), temel ayarlar + "Gelişmiş". `?` haritası display ve play'de.
**Doğrulama:** tsc, lint, Vitest 465 (48 dosya); şablonların S1–S3 ve K4–K6'yı geçtiği birim testi. Ajan: sonnet; sonuç ana oturumda doğrulandı. Gerçek tarayıcıda denenmedi.
**Bilerek bırakılan:** `POST /play/pin` yanıtındaki temanın ad adımında uygulanması, editörde serbest "Zemin" temel ayarı ve "Projeksiyonda önizle"; şablon önizlemesi gerçek display bileşeni değil, renk örnekleri.
**Açık konular:** display claim 429 dışındaki her 4xx'i `invalid_ticket` sayar. Küçük pencerede QR kartı ölçeklenmez, kırpılır (P6 ekran görüntüsü testinde bakılacak).

---

## 2026-12-05 — Faz 4.5 P4: Host yeni oyun API'sine geçti

**Yapılanlar:** `hostApi` ve host tipleri `/host/game`, `/host/sessions`, `/host/pairing-tickets`, `/host/display-tickets`, `/host/display-sessions`, `/host/game/teams` uçlarına taşındı; rota `/host/:gameId`, oturum alanı `gameId`. Yeni: `/host/pair` (bilet `#t=`'den okunur, istekten önce silinir), "Telefonu bağla" QR diyaloğu (Q), "Ekranı aç" (W; pencere tıklamada eşzamanlı açılır, devralınan `sessionStorage`'dan oturumlar silinir, `opener` kesilir, sonra bilet alınıp yönlendirilir; engellenirse bağlantı/kopyala), bağlı kumanda/ekran çipleri ve çıkarma, `applied:false`/`version_conflict` için hata ekranı yerine 3 sn'lik "Zaten yapıldı" notu, açık giriş lobisinde PIN ve grup "Çıkar", telefon sekmeleri. Ortak `Dialog`, `ShortcutHelp` + `shortcutMap` (`?`; host ve stüdyoda bağlı). Silinen: host PIN'i girişi, display anahtarları, host kart ekranı.
**Doğrulama:** tsc, lint, Vitest 449 (47 dosya). Ajan: sonnet; sonuç ana oturumda doğrulandı. Gerçek tarayıcıda denenmedi.
**Bilerek bırakılan:** host'ta etap grubu düzenleme/çekme ve "Eylemler" menüsü, `D`/`M`/`Z`/`1–9`/`Delete` kısayolları (ROADMAP'e "P4 kalanı" olarak yazıldı).
**Açık konular:** display hâlâ eski `#k=` akışında; "Ekranı aç" P5'te `/display/claim` gelene kadar oturum açamaz. Play katılımı eski API'de (P5). Backend: `HostState.host_devices` `last_seen_at` taşımıyor (`/host/sessions` taşıyor).

---

## 2026-12-05 — Faz 4.5 P3: Stüdyo yeni Quiz/Oyun API'sine geçti

**Yapılanlar:** `studioApi` ve stüdyo tipleri `/quizzes`, `/games`, `/quiz-teams`, `/quizzes/:id/questions` uçlarına taşındı. Yeni sayfalar: quiz kartları (arama, açık oyun rozeti), quiz oluşturma, Kahoot tarzı editör (soru şeridi sürükle-bırak + yukarı/aşağı, slayt, sağ ayarlar, 800 ms otomatik kayıt, `MediaPicker` ile satır içi görsel/ses), hazır gruplar + yazdırılabilir kart, oyun geçmişi/sonuçlar/CSV, quiz ayarları (JSON dışa aktarma, `confirm_title` ile silme). "Oyna" diyaloğu: mod, grup seçimi, etap planı, hazırlık sorunları; `request_id` ile açar, host token'ı `setSession('host')` ile `/host/:gameId`'e aktarır; 409 `game_open` → açık oyuna git. Silinen ölü kod: AdminsPage, host PIN'i, display anahtarı, yaşam döngüsü, competition/stage sayfaları ve testleri.
**Doğrulama:** tsc, lint, Vitest 450 (48 dosya). Ajan: sonnet; sonuç ana oturumda doğrulandı.
**Bilerek bırakılan:** başlıkta satır içi başlık düzenleme, slayta dosya bırakma, soru silmede "Geri al" bildirimi (satır içi onay var), `?` kısayol haritası (P4), grup sıralamada sürükle-bırak ve grup logosu yükleme, temalı slayt önizlemesi, oturum iptal arayüzü; geçersiz sorudan ayrılınca değişiklik kaydedilmez (uyarı gösterilir).
**Açık konular:** `/host/:gameId` eski HostPanel'i çalıştırıyor ve P4'e kadar çalışmaz (rota parametresi hâlâ `competitionId`). e2e ve `seed-competition.ts` eski rotalarda kalıyor (P6). `GET /quizzes/:id` `missing_default_count` da döndürüyor; şartnamede yalnız PATCH için yazıyor.

---

## 2026-12-05 — Display kararlılığı ("bazen çalışmıyor")

Dış denetim raporunun (agy, salt okuma) display bulgularından kodda doğrulanan üçü düzeltildi:
- **Başlat katmanı:** yalnız ses motoru açılınca kapanıyordu; ses aygıtı yoksa/`AudioContext` açılamazsa opak katman ekranı kalıcı örterdi. Artık tıklamayla her durumda kapanır, display sessiz sürer.
- **Yedek yoklama:** SSE açıkken kapalıydı ve `retry: false`; tek başarısız durum çekimi (ağ/429/5xx) ekranı yeni olaya kadar eski durumda ya da "Bir sorun oluştu"da bırakırdı. Son çekim hatalıyken akış açık olsa da 5 sn'de bir yoklanır (play'in "Durum yükleniyor…" takılması da çözülür; host'ta yoklama kapalı kalır).
- **Display anahtarı:** `displayConnect` her hatada anahtarı siliyordu; geçici hatadan sonra F5 ekranı kalıcı "oturum bulunamadı"ya düşürürdü. Yalnız 401'de silinir (apiRequest).
**Doğrulama:** Vitest 521 (yeni 3 test düzeltmesiz kodda kırmızı), tsc, lint.
**Doğrulanmadı:** e2e; gerçek projeksiyon bilgisayarı. **Açık konular:** aynı sekmeye yeni `#k=` yapıştırma (hashchange yok, F5 yeter), istek iptali/429 riski (ölçülmedi).

---

## 2026-12-01 — Faz 4: düşük bulguların kapanışı

**Backend (opus):** `sseVerifyTimeout` paket değişkeni kalktı (`sseHandler.verifyTimeout`, varsayılan 2 sn); verify sonucu dört durumlu (ok/revoked/failed/aborted). **Art arda 3 başarısız belirteç denetiminde akış `revoked` yazmadan düz kapanır** (istemci yeniden bağlanıp doğrular); DB kesintisinde uyarı logu süreç genelinde ilk hata + dakikada bir özet. GormLogger: `DeadlineExceeded` Debug (çift log yok); `*pgconn.PgError` için yalnız `pg_code/constraint/table` loglanır (Message/Detail yok). Hub: `MaxStreams` kontrolü belirteç başına elemeden sonra (sınıra dayanıkken aynı anahtarla yeniden bağlanma kabul edilir). `realtime` artık yalnız `models`'e bağımlı (`SessionFinder` arayüzü; main'de bağlanır).
**Frontend (sonnet):** eşik duyurusu soru başına bir kez (`trackTimerAnnouncement`, 11→10→11→10 tek duyuru; >1 sn uzatmada yeniden); display/play `timeUpFor`/`timeUpSaid` yeniden açılışta temizlenir; `LiveAnnouncer` `lang`/ReactNode (içerik dili parçası `lang`'lı span); `QuestionPanel` footer anahtarla dallanır; TR duyurularda "artı/eksi"; `FitToHeight` `data-clipped` + iç içerik gözlemi; `useFullscreen` IME/defaultPrevented.
**Doğrulama:** gofmt/vet, `go test -race -p 1 ./...` (ajan, tamamı ok), realtime+repository+SSE controllers (ana oturum), tsc, lint, Vitest 519, e2e 9/9.
**Doğrulanmadı:** gerçek DB kesintisinde log hacmi; düz kapanış sonrası istemci yeniden bağlanması e2e'de; gerçek ekran okuyucu. **Not:** `REARM_MARGIN=1` sezgisel (≤1 sn uzatma yeniden duyurulmaz). K=3 kuralı ve log seyreltme PROJECT_CONTEXT'e yazılmadı.

---

## 2026-12-01 — Faz 4 inceleme düzeltmeleri

İki paralel inceleme (Go: opus, React/TS: sonnet) sonrası **yüksek + orta** bulgular düzeltildi:
- **Hub (yüksek, Faz 4 öncesinden):** `Subscribe` kanalı elemeden önce alıyordu; `MaxPerToken` elemesi kanalın son abonesini düşürünce kanal GC'lenir, yeni abone silinmiş kanala eklenirdi → yeniden bağlanan display/play hiç olay almazdı. Eleme kanal alımından önceye taşındı; `hub_pertoken_test.go` (3 test eski kodda kırmızı).
- **Play dil değişimi (yüksek):** yeni sorgu yüklenirken eski veri + `receivedAt=0` → sahte "Süre doldu" ve kilitli şıklar. Veri ve `receivedAt` birlikte tutulur.
- **`sse.ts` `kick()` (orta):** sağlıklı bağlantıyı artık koparmaz (yalnız durum yeniler); şüpheli (22,5 sn sessiz / ≥45 sn gizli) bağlantıda yeniden kurar; sunucu kapalıyken görünürlük olayları geri çekilmeyi atlatmaz (≥2 sn aralık).
- **Play duyuruları (orta):** `Message` canlı bölge değil (tek bölge LiveAnnouncer); `players_disabled` iken ve ilk karede (yenileme) sessiz.
- **e2e:** `reconnect.spec.ts` yeniden yazıldı (route.abort + sunucu tarafı elenme ile kopma, sabit bekleme yok; banner ve soru `expect` ile beklenir); `tabTo` eksik düğmede 90 sn beklemez.
**Doğrulama:** tsc, lint, Vitest 491, backend `-race` (realtime, repository), e2e 9/9.
**Bilerek bırakılan (düşük):** eşik duyurusu tekrarı, display `timeUpFor`, LiveAnnouncer `lang`, QuestionPanel metin karşılaştırması, TR ±, FitToHeight kırpma uyarısı, `useFullscreen` IME, ping verify log seli + çift log, `sseVerifyTimeout` paket değişkeni, `notifier`→`repository` bağımlılığı, `MaxStreams` kontrolünün eleme öncesi olması (genel sınıra dayanıkken aynı anahtarla yeniden bağlanma reddedilir).

---

## 2026-12-01 — Faz 4: kalan boşlukların kapanışı

- **`?lang=de` → 400:** şartnameyle tutarlı (PC §2: dil kümesi `tr`/`en`, başka anahtar 400); §10.3'ün "yok sayılır" kuralı yalnız `content_locales` dışındaki tr/en içindir ve uygulanmıştı. Değişiklik yok; önceki "açık" notu yanlış okumaydı.
- **Host fallback:** `SessionView` okuma sırası oturum içerik dili → yarışmanın `default_locale`'ü → arayüz/sabit sıra.
- **Yeniden bağlanma e2e** (`e2e/reconnect.spec.ts`): play çevrimdışıyken host soru gösterir; 4 sn kopukluktan sonra ağ dönünce soru ≤ 3,5 sn'de görünür (geri çekilme tavanı 8 sn; `online` olayı yeniden kurar).
- **p95 yeniden ölçüldü** (havuz/log/hub değişikliklerinden sonra; yerel ikili + Docker Postgres, 20 grup × 10 tur): cevap POST p50 14,0 / **p95 16,8** / p99 18,0 ms (önceki ölçüm p95 41–49 ms), hata 0, SSE kopma-toparlanma doğrulandı. Sınır: API Docker içinde değil.
- **Lighthouse:** CI'da main'e her push'ta çalışır (a11y ≥ 0,95 ve CLS hata; perf/LCP uyarı). Yerel ölçüm `/play`: perf 0,92, LCP 2,9 sn (simulated slow 4G; LCP öğesi giriş alanı yer tutucusu, %84 render gecikmesi = JS/CSS). LCP uyarı eşiği 2,5 → 3,0 sn'ye çekildi; iyileştirme için seçenek: host/display çevirilerini de rota ile tembel yüklemek.
- **Doğrulanmadı:** GitHub Actions'ın gerçekten çalışması (YAML GitHub'da denenmedi); VoiceOver/NVDA; gerçek cihaz ağında LCP.

---

## 2026-12-01 — Faz 4: çoğul kuralları (i18next plural)

Sayılı metinler `_one`/`_other` anahtarlarına geçti (host, play, display, studio; ~25 anahtar). Düzeltilen hatalar: "1 seconds left" (play/host/display süre duyuruları), "team(s)/device(s)/question(s)" kalıpları, studio `problems_title` EN cümlesi. Birden çok sayı içeren cümleler (etap sayıları, soru meta satırı, tie_slots, import özeti) parça başına ayrı çoğul anahtarla kuruldu ve kodda birleştirilir. TR'de rakamdan sonra isim çoğul almaz: `_one` ve `_other` aynı metin. `i18n/plural.test.ts`: "(s)" yasağı, `_one`/`_other` eşliği, EN 1/2 ve TR 1/5 örnekleri. Doğrulama: tsc, lint, Vitest 482, e2e 8/8.
**Not:** tarih/sayı biçimi (`Intl`) önceki işlerde kapsandı; Rusça/Arapça gibi çok biçimli diller desteklenmiyor (yalnız TR/EN).

---

## 2026-12-01 — Faz 4: sunucu sağlamlaştırma (opus)

**SSE ping:** belirteç denetimi 2 sn zaman aşımıyla; yalnız kesin `ErrUnauthorized`'da `revoked` ile kapanır, zaman aşımı/geçici DB hatasında akış ve olay teslimi sürer, sonraki tikte yeniden denenir (3 test; eski bağlamla yavaş-verify testi kırmızı).
**Havuz:** `MaxIdleConns` = `MaxOpenConns` = 25 (`repository.ConfigurePool`, 1 sa ömür); main ve `repository.Open` kullanır.
**GORM logger:** `repository.GormLogger` (slog): `record not found` susturuldu; gerçek hata ERROR, yavaş sorgu (>500 ms) WARN; SQL ve parametre loga yazılmaz (önceki varsayılan logger değerleri stdout'a basıyordu).
**Hub:** `sessions` önbelleği kanal silinince temizlenir (kanal başına küme); 7 yeni test, 5'i eski kodda kırmızı; `-race -count=3` temiz. Ödünleşim: kanal yokken `HostConnected` her çağrıda bir PK okur; bitmiş oturumlar kanal yaşadıkça önbellekte kalır.
**Doğrulama:** vet, gofmt, `go test -race -p 1 ./...` (ajan), realtime+repository (ana oturum), e2e. **Doğrulanmadı:** p95 yeniden ölçülmedi; yeni logger'ın canlı API log çıktısı gözlenmedi.
**Hâlâ açık:** `?lang=de` 400 (PC yok say), `QuestionPreview` default_locale fallback, havuzda ölü bağlantı tek seferlik 500 (düşük).

---

## 2026-12-01 — Faz 4: display okunabilirliği, tam ekran, aria-live

**aria-live (ortak `LiveAnnouncer` + `lib/announce.ts`, 2 sonnet ajanı):** aşırı konuşmayan duyurular — yalnız durum değişimi, 10/5 sn eşikleri ve "süre doldu"; geri sayımın saniyeleri okunmaz. Play: yeni soru, süre başladı, eşikler, süre doldu, reveal sonucu (doğru/yanlış/puan), sıralama. Host: durum başlığı değişimi + eşikler. Display: durum duyuruları (DisplayAnnouncer); cevap sayısı ve lobi katılım sayısındaki `role="status"` kaldırıldı (her girişte okunuyordu).
**Display:** 16:9, 4:3 ve 1920x800'de gerçek Chromium ekran görüntüleriyle denetlendi; uzun soru şıklara biniyordu, şık metni kırpılıyordu, 20 grup lobisi taşıyordu → düzeltildi; uç birleşimler için `FitToHeight` (ölçek ≥ 0,7); kök boyut `min(100vw/120, 100dvh/67.5)`. Tam ekran düğmesi (TopBar, `aria-pressed`, F kısayolu, API yoksa gizli). reduced-motion zaten tamdı.
**Doğrulama:** tsc, lint, Vitest 476, e2e 8/8, giriş JS 137,3 KB gzip.
**Doğrulanmadı:** gerçek ekran okuyucu (VoiceOver/NVDA); gerçek tam ekrana geçiş (yalnız headless + taklit); ölçeklemenin canlı SSE akışıyla e2e'de görüntüsü; podyum/puan tablosunda görsel iyileştirme yapılmadı.
**Açık:** DESIGN §3.2 ve `index.css`'e yeni kök boyut kuralı işlenmeli (şimdilik `display.css` eziyor); DESIGN §8.6 soru tabanı 3,75 rem ile 280 karakter sınırı uzun şıklarla sığmıyor (kod 2,75 rem'e iniyor).

---

## 2026-12-01 — Faz 4: içerik dili, SSE sağlamlaştırma, yük testi, CI

**İçerik dili (opus):** `set_locale`/oturum dili/fallback zaten vardı. Eklenen: play `?lang=` yalnız `content_locales` içinden (`EffectiveLocale`), takım adları play diline uyar, play dil değiştirici + "çeviri yok" rozeti, host dil seçenekleri `content_locales`'ten, display/play metinlerinde `lang` özniteliği, `lib/contentLocale.ts`. Play varsayılanı = arayüz dili (content_locales içindeyse), PC §10.3; full-flow e2e'de play artık İngilizce içerik görür.
**SSE (opus):** hub'da iki bayat zamanlayıcı yarışı düzeltildi (kuşak sayacı: host toleransı, birleştirme penceresi); istemci görünür olunca/`online`'da hemen yeniden bağlanır (PC E11); +9 sse testi.
**Yük testi** (`backend/test/load`, yerel ikili + Docker Postgres, 20 grup + display + host, 3 koşu × 200 cevap): cevap POST p95 **41,6–49,0 ms** (sınır 300), hata 0; host eylemi → SSE teslimi p95 ≈13 ms; kopma sonrası yeniden bağlanma durumu doğru toparladı. **Sınırlar:** API Docker içinde değil; grup başına tek cihaz; gerçek tarayıcıda görünürlükle yeniden bağlanma denenmedi.
**CI/bütçe (sonnet):** `.github/workflows/ci.yml` (GitHub'da çalıştırılmadı), `check:budget` (giriş JS 136,8 KB gzip, bütçe 150), `lighthouserc.json` (`/play`: perf 0,96, a11y 1,0, LCP 2,72 sn uyarısı); axe: cevap açıldı/puan tablosu/etap sonucu/final taraması eklendi.
**Doğrulama:** backend vet+test, Vitest 449, lint, tsc, e2e 8/8.
**Açık / öneri:** `?lang=de` 400 dönüyor (PC yok say diyor; testler 400 bekliyor); play dil değiştirici altbilgide (şartname üst çubuk); `controllers/sse.go` ping `verify` için zaman aşımı yok; DB `MaxIdleConns` 5 < 25; GORM logger `record not found` gürültüsü; hub `sessions` haritası temizlenmiyor; host `QuestionPreview` `default_locale` fallback'i yok.

---

## 2026-12-01 — Faz 4: erişilebilirlik (axe + klavye e2e)

**Yapılanlar:** `@axe-core/playwright` eklendi; `e2e/a11y.spec.ts` WCAG 2.2 AA etiketleriyle ciddi/kritik ihlal arar: açılış, host girişi, play, display, stüdyo girişi (EN ve TR tarayıcı dili), canlı host/display/play durumları (etap seçimi, lobi, soru hazır, süre, cevap gönderildi) ve 9 stüdyo sayfası. `e2e/a11y-keyboard.spec.ts`: host akışı (PIN girişi → oturum → soru → süre → kilit → cevabı aç [Space basılı] → puan tablosu → etap bitir → kesinleştir) yalnızca Tab/Enter/Space ile tamamlanıyor.
**Bulunan ve düzeltilen:** (1) host soru önizlemesinde `aria-label` taşıyan `<span>` (`aria-prohibited-attr`) → `role="img"`; (2) `--c-ok` ve `--c-warn` açık temada `paper-2` üzerinde 4,5'in altındaydı (ok 4,41; warn 4,46) → 0,46 / 0,48 (5,25 / 5,28).
**Test düzeni:** seed idempotent olduğundan (başlığa göre bulur), durumu değiştiren a11y testleri `freshSeed()` ile kendi yarışmasını açar (mevcut demo test-db'de yeniden adlandırılıp yeniden seed edilir); `full-flow` ortak yarışmada kalır. Test yöneticisi (yerel yer tutucu) `env.ts`'de.
**Doğrulanmadı:** cevap açıldı / puan tablosu / final durumlarında axe taraması; ekran okuyucuyla elle deneme; `aria-live` duyurularının aşırı konuşkanlığı; display 4:3 okunabilirliği.
**Sonuç:** e2e 7/7, Vitest 418/418, lint ve tsc temiz.

---

## 2026-12-01 — Faz 4 başladı: play paket bütçesi

**Yapılanlar:** durum tespiti (graphify + kod): TR/EN anahtar eşitliği testi, dil tespiti/kalıcı seçim, rota bazlı kod bölme, `Intl` biçimleri zaten vardı. `studio` çeviri ad alanı (en büyüğü) ana pakete girmiyor; `/studio` rotası `loadStudioNamespace()` ile yüklüyor. Ana JS paketi 156,8 → 141,7 KB gzip (hedef < 150). 418 test yeşil.
**Kalan (Faz 4):** içerik dili/`set_locale`/`?lang=`, çoğul kuralları, a11y denetimi + axe e2e, klavye akışı, display okunabilirliği/tam ekran, SSE yeniden bağlanma sağlamlaştırma, 20 grup yük testi (p95), Lighthouse bütçesi, CI anahtar denetimi.

---

## 2026-12-01 — Faz 3 kapanış doğrulaması (canlı yığın)

**Senaryo:** demo yarışmanın prova kopyası (admin API: clone) → soru 1–2'ye WAV ses (medya yükleme), tema atama, host PIN, ready → host olarak oturum; 3 grup oyuncu girişi, cevaplar, tüm geçişler host eylemleriyle (show_question → start_timer → close → reveal → show_scoreboard → end_stage → finalize).
**Doğrulandı:** display durum yanıtı soru ve şık `audio_url` taşıyor; play ve host yanıtlarında ses adresi YOK (K4); display 'Başlat'tan sonra WAV'ı `audio` kaynağı olarak çekti (44 KB, nginx); soru, "puan durumu / sıradaki soru", "etap sonucu" ve "final" (eşit birinciler yan yana 1. basamakta) ekranları temayla görüldü; play ekranı tema renkleri ve logoyla görüldü.
**Bulunan ve düzeltilen:** play, final etabında da "Etap sonucu" yazıyordu → son etapta "Yarışma tamamlandı" (`stage.ordinal === stage_count`; testli).
**Doğrulanmadı:** sesin hoparlörden duyulması (yalnız ağ isteği/yükleme görüldü); hareket azaltma tarayıcıda (yalnız birim testi); özel yazı tipi (woff2) canlı.
**BACKLOG'a:** host bağlı değilken çıkan "sunucu bağlantısı bekleniyor" çipi, soru arası ekranının "Sıradaki: Soru N / M" satırının üstüne biniyor (host bağlıyken çıkmaz).

---

## 2026-12-01 — Faz 3: tema, medya ve geçiş ekranları

**Yapılanlar:** güvenli medya yükleme + kütüphane + nginx sunumu (3a, opus); tema modeli/API, WCAG kontrast (S1–S3 ≥ 4.5; `theme_contrast_too_low` + `details`), `theme_in_use`, canlı yarışmaya bildirim (3b); opus güvenlik incelemesi (kritik/yüksek yok; düzeltilenler: `%2e%2e` ile kodlanmış gezinme, soru/şık ses URL süzme, tema silme yarışı 500, doğrulama sırası); display geçiş ekranları (3e); stüdyo Medya/Temalar ekranları, tema seçimi, soru/şık sesi ekleme (3c+3d).
**Canlı doğrulama (docker yığını, nginx):** PNG yükleme → nginx 200 (`nosniff`, CSP sandbox, immutable); `../`, `%2e%2e`, `.php`, dizin → 404; SVG ve HTML-as-PNG → 415; düşük kontrast tema → 400 + üç kural; iyi tema atanınca display durumunda renkler+logo, tarayıcıda display koyu yeşil temayı ve logoyu gösterdi; stüdyo tema listesi/düzenleyici (kontrast raporu + canlı önizleme) çalışıyor.
**Doğrulanmadı:** ses dosyasının display'de gerçekten çalınması (soru/şık/tema sesi, yalnız birim testleri); özel yazı tipi (woff2) canlı; geçiş ekranlarının host kontrolüyle canlı akışı (yalnız RTL); play ekranında tema canlı.
**Açık (BACKLOG):** beraberlikte podyum yerleşimi sıkışık (hepsi 0 puan, üç grup tek basamakta dar); `HostState`'te `is_last` yok (host finali ayırt edemez); yükleme ilerleme çubuğu (XHR); `GET /media/:id` yok (soru editöründe seçili medya önizlemesi sayfalamaya bağlı); DESIGN K7/K8/K10–K12 kontrast önerileri yok; tema silme toplu ayırma.

---

## 2026-12-01 — Opus güvenlik incelemesi ve düzeltmeleri (Faz 2 backend)

**İnceleme (opus, salt okuma):** kritik/yüksek bulgu yok; 18 bulgu (5 orta, çoğu düşük). Temiz: JWT, rol ayrımı, kullanıcı numaralandırma, purge, soru kilidi, cihaz/rotate-code IDOR, clone, import sınırları, doğru cevap sızıntısı.
**Düzeltilenler (opus, test önce):** CSV `;` ile formül kaçırma (her metin hücresi tırnaklı, alt-alan başı kaçırma); host PIN kilidi iki katman (yarışma+istemci 5/15 dk, yarışma geneli 50; NAT riski kabul edildi, PC §9.3'te kaba kuvvet hesabı); kilit sırası yarışma→etap→oturum + `FOR NO KEY UPDATE` + 40P01/40001 yeniden deneme (`version_conflict`); limiter LRU + IPv6 /64; withdraw artık yalnız hazırlığı bozarsa `draft`'a düşürür, içerik uçları `competition.status` döner; production'da boş `TRUSTED_PROXIES` uyarısı; withdraw dar DTO + `withdraw_reason`/`withdrawn_by`. Kalanlar BACKLOG 15–25.
**Doğrulama:** `go test ./... -race` ve e2e temiz.
**Açık:** frontend `StageTeam` tipi withdraw yanıtıyla uyumsuz (yanıt kullanılmıyor); seed demo sıfırlama `host_pin_attempts` temizlemiyor; play.go'daki "join code attempts blocked" logu IP yazıyor.

---

## 2026-12-01 — Faz 2f-2: CSV içe aktarma, indirmeler, yönetici hesapları (arayüz)

**Yapılanlar:** soru sayfasında CSV içe aktarma paneli (istemci ön kontrol: .csv, 1 MiB, boş; önizleme hata tablosu, 100 hata notu, commit ve 422 `import_invalid` "hiçbir soru eklenmedi"), şablon indirme, yarışma detayında sonuç tablosu + `results.csv` / `export.json` indirme (fetch → blob → `createObjectURL`; dosya adı `Content-Disposition`'dan, yalnız `[A-Za-z0-9._-]`), `/studio/admins` (liste, ekleme, onaylı silme, kendi satırı kilitli). 353 Vitest testi, e2e geçer; gerçek backend'e karşı yönetici sayfası tarayıcıda görüldü.

**Açık:** oturum başına `answers.csv`/`score-events.csv` indirmesi — backend'de oturum listeleyen admin ucu yok (`downloadAnswersCsv`/`downloadScoreEventsCsv` hazır); CSV içe aktarma panelini tarayıcıda dosyayla denemedim (yalnız jsdom); medya yükleme, kaydedilmemiş değişiklik uyarısı.

**Sıradaki:** opus ile 2a (kimlik) ve 2b-i (çekirdek değişiklikleri) güvenlik incelemesi.

---

## 2026-12-01 — Faz 2f-1: stüdyo etap, grup ve soru düzenleme arayüzü

**Yapılanlar:** `/studio/competitions/:id/{stages,teams,questions}`: etap CRUD + yukarı/aşağı sıralama + ilerleme kuralı; grup CRUD + kimlik seçici (20 renk × 10 şekil × solid/ring), join_code, `rotate-code`, etaba atama, `withdraw`; soru editörü (çok dilli, pasaj, 2–6 şık, tek doğru, sayaçlar, duplicate, sıralama; oynanmış soru kilitli). 334 Vitest testi; gerçek backend'e karşı tarayıcıda soru listesi doğrulandı (oynanmış soru kilidi görüldü). `PUT /questions/:id` medya id'lerini ve şık id'lerini değiştirmeden geri gönderir.

**Kararlar/sapmalar:** DESIGN §5.4'teki 500/200 karakter sınırı PC ile çelişiyordu → PC kazandı (280/140), DESIGN düzeltildi. Soru metni/şıklar tek satırlı (sunucu kontrol karakterini reddeder); yalnız pasaj ve açıklama satır sonu alır.

**Açık:** medya yükleme (ses/görsel), kaydedilmemiş değişiklik uyarısı, grup logosu, soruyu başka etaba çoğaltma, önizleme paneli, cihaz listesi/iptali arayüzü. Eski `detail.soon`/`detail.coming_soon` çeviri anahtarları kullanılmıyor.

**Sıradaki:** 2f-2 (CSV içe aktarma, indirmeler, yönetici hesapları) → opus ile 2a/2b-i güvenlik incelemesi.

---

## 2026-12-01 — Faz 2e: stüdyo arayüzü, ilk dilim (giriş, kabuk, yarışmalar)

**Yapılanlar:** admin oturumu (`sessionStorage` 'admin', JWT hiçbir yere yazılmaz; 401'de oturum temizlenir; 423 `account_locked` geri sayım), stüdyo kabuğu (üst çubuk, gezinme, skip link), yarışma listesi (durum süzgeci, imleçli sayfalama), oluşturma, ayarlar (live'da kilitli alanlar), yaşam döngüsü paneli (readiness, ready/draft/finish/archive, clone, host PIN, ABORT, `confirm_title` ile silme), hesap sayfası (parola değiştir, tüm oturumları iptal). 283 Vitest testi. Tarayıcıda gerçek yönetici girişiyle denendi (liste + detay). Gözle bulunan hata: skip link görünür kalıyordu → `sr-only` kalıbına çevrildi.

**Açık:** etap/grup/soru düzenleme (2f), yönetici listesi/ekleme/silme (2f), tema ataması, kaydedilmemiş değişiklik uyarısı, toast. `theme_contrast_too_low` backend'de yok (DESIGN/PC'de geçiyor).

---

## 2026-12-01 — Faz 2d: çok etaplı ilerleme senaryo testleri + display anahtarı arayüzü

**Yapılanlar:** servis ve HTTP senaryo testleri: 2 etap/4 grup (carry açık/kapalı, `carry_in` değişmez log, çift yazılmaz), eşitlik (çözümsüz 409, geçersiz seçim 400, yedek soru + `reopen_stage`, E41), `advance_count` sınırları, çekilmiş grup, son etap finalize → `finished`, `reopen_stage` sonrası idempotent finalize, 6 goroutine eşzamanlı finalize (tek sonuç), sıfırdan kabul senaryosu (admin API + CSV 20 soru + ready + host oyunu + finalize). Üretim kodunda hata çıkmadı. Host panelinde display anahtarı yönetimi (oluştur/QR/iptal) eklendi — arayüzde yolu yoktu.

**Açık / şartname boşlukları:** `advance_count` en az 1 olduğundan "tüm gruplar elenir" gerçekleşemez; `advance_count=1` sonrası sonraki etapta <2 grup → yarışma `live` kalır, `create_session` 409 `not_enough_teams` (PC §6.5'e yazıldı); readiness sonraki etap grup sayısını uyarmıyor (öneri: `advance_count_too_small`); son etapta dolu `advance_count` DB'de mümkünse eşitlik kararı istenir. Kabul kriteri "ikinci yönetici ekler, iki yönetici de görür" henüz uçtan uca denenmedi.

**Sıradaki:** 2e–2f stüdyo arayüzü (giriş, yarışma/etap/grup/soru, CSV, yaşam döngüsü).

---

## 2026-12-01 — Faz 2c: CSV içe aktarma ve dışa aktarma (backend)

**Yapılanlar:** `POST /stages/:id/questions/import?mode=preview|commit` (yalnız CSV; 1 MiB, 200 satır, 40 sütun; `,`/`;`, BOM; önizleme DB'ye yazmaz, commit tek transaction ve hata → 0 kayıt, satır numaralı rapor; hücre içeriği yanıt/log'a girmez), şablon indirme, `results`/`results.csv`/`answers.csv`/`score-events.csv`/`export.json`. CSV enjeksiyonu: `pkg/csvsafe.Cell` yalnız metin hücrelerinde (`=+-@`, TAB, CR → `'` öneki), sayısal sütunlar gerçek sayı. Saatler Europe/Istanbul, UTF-8 BOM, akış yazımı. Doğru şık yalnız admin çıktısında; sızıntı testleri bozulmadı. `go test ./... -race` temiz.

**Kararlar:** CSV sütun şeması PC §8.5'te tanımlandı; `/results` ve `/export.json` zarflı JSON; çekilmiş grup `results.csv` sonunda, `rank` boş.

**Açık:** frontend `errors.*` anahtarlarına import rapor kodları eklenmeli (2e–2f); akış başladıktan sonra hata durum kodunu değiştiremez (yalnız loglanır).

---

## 2026-12-01 — Faz 2b-ii: yaşam döngüsü, clone, cevap modu (backend)

**Yapılanlar:** readiness/ready/draft/finish/archive/unarchive, admin abort (`ABORT`, version_conflict'te 3 deneme), clone (" (prova)" eki, tek transaction, oturum/cevap/puan/cihaz/anahtar kopyalanmaz, yeni join_code), cevap modu 3 düzey çözümlemesi testi (96 kombinasyon + entegrasyon), `withdraw`, admin-veya-host cihaz uçları (`RequireAdminOrHost`). `go test ./... -race` temiz.

**Kararlar:** `ready` yarışmada etap/grup/soru/şık/etap-grup/başlık/içerik dili düzenlemesi yarışmayı `draft`'a düşürür (PIN, açıklama, tema, answer_mode, players_enabled düşürmez); clone'da `withdrawn` manual StageTeam kopyalanmaz.

**Not:** ajan "`finalize` yarışmayı `finished` yapmıyor" dedi; kodu okudum, `runFinalize` son etapta `SetCompetitionStatus(finished)` yapıyor (yanlış alarm). **Açık:** admin `host-sessions`/`display-keys` uçları yok.

---

## 2026-12-01 — Faz 2b-i: stüdyo içerik CRUD API'si (backend)

**Yapılanlar:** admin uçları: yarışma (liste imleçli, PATCH, DELETE `confirm_title` + `allow_purge`), host PIN ayarla/sil, etap (sıralama, silmede konum sıkıştırma), grup (join_code, otomatik/elle kimlik, `rotate-code`, `StageTeam` atama), soru (CRUD, sıralama, `duplicate`, tip doğrulayıcı kaydı `services/questiontypes`). Admin DTO'ları `controllers/studio_dto.go`'da (is_correct/join_code yalnız admin yüzeyinde). Çekirdeğe dokunulanlar: `PurgeCompetition` önce oturumları siler (FK sırası), show_question yoluna `LockQuestionShare` (düzenleme ile doğru şık anlık görüntüsü serileşir), `RevocationHook`'a admin rotate-code. `go test ./... -race` ve e2e temiz.

**Açık (PC boşlukları):** `withdraw` ucu, admin için cihaz uçları (`RequireAdminOrHost`), `host-sessions` ve admin `display-keys` uçları; `ready` yarışmada içerik düzenleyince `draft`'a düşme kararı (2b-ii); oynanmış sorular varken `questions/order` 409 tanımsız.

**Sıradaki:** 2b-ii yaşam döngüsü (readiness/ready/draft/finish/archive/abort), clone, cevap modu çözümlemesi.

---

## 2026-12-01 — Faz 2a: yönetici kimliği (backend)

**Yapılanlar:** `POST /auth/login` (JWT HS256, 12 sa, claim `sub,tv,iat,exp`; alg sabit, exp/iat zorunlu, `tv` DB ile eşleşir), `RequireAdmin`/`AuthAdmin`, `GET /me`, `PUT /me/password`, `POST /me/sessions/revoke-all`, `GET/POST/DELETE /admin/users` (açık kayıt yok; `last_admin`, `cannot_delete_self`), giriş oran sınırı ve 5 hatada 15 dk kilit, otomatik rol matrisi testi. `go test ./... -race` temiz.

**Sapmalar:** parola >72 bayt reddedilir (bcrypt sınırı); hesap kilidi bellek içi (numaralandırma olmasın diye; yeniden başlatmada sıfırlanır; `users.failed_login_count/locked_until` sütunları kullanılmıyor → sonra sil/kullan); JWT biçimli token host/player/display uçlarında 403 `forbidden`; `JWT_SECRET` kısa olursa her ortamda config reddeder.

**Sıradaki:** 2b stüdyo CRUD API (yarışma/etap/grup/soru, yaşam döngüsü, clone, cevap modu), 2c CSV içe/dışa aktarma, 2d çok etaplı ilerleme testleri, 2e–2f stüdyo arayüzü.

---

## 2026-12-01 — Faz 1 kapanış doğrulaması

**Yapılanlar**
- Sıfırdan `docker compose down -v` + `up --build` + seed: ~2 dk (db, api, web sağlıklı). Bulgu: API ve seed `.env` okumuyordu, CLAUDE.md "Komutlar" bu haliyle çalışmıyordu → `config.LoadDotEnvFile` eklendi (gerçek ortam üstün, testli).
- Backend: `GET /host/team-cards` (geçici, host rolü; admin JWT sonrası admin ucu esas), host overview `teams[].number`, HostState `content_locales`/`default_locale`.
- Frontend: yazdırılabilir grup kartları (`/host/:id/cards`, QR), display "Damga" sentez ses paketi + Başlat katmanı, düşük kapsamlı dosyalara testler. Kapsam %90, 242 test; e2e geçer.
- Tarayıcıda görüldü: kart sayfası (docker web, 8081).

**Açık konular**
- Sentez ses seviyeleri kulakla/salonda ayarlanmadı; tema ses dosyaları ana kazanç/sınırlayıcıdan geçmiyor (§7.4).
- Yazdırma çıktısı gerçek yazıcıda/A6'da denenmedi. Display podyum/kesme çizgisi/QR görünümlerine tarayıcıda gözle bakılmadı (yalnız testler).
- Faz 1 tamam sayılır; sırada Faz 2 (admin JWT, stüdyo).

---

## 2026-12-01 — Faz 1 parça 5: eskilerin giderilmesi

**Yapılanlar**
- Backend: play/display `session.time_limit_ms`; üst düzey `stage` (play: ad/sıra/adet; display: + advance_count, carry_in, is_last, tie_pending); `GET /host/competition` (**uygulanmamıştı**, etap başlatma buna bağlıydı); `finalize` eşitlik kararı şartnamedeki `{advancing_team_ids}` nesnesine uydu; PIN ekranı temayı döner. 409 `already_answered` gövdesinde `option_id` üst düzeydedir (PC §4.7 güncellendi).
- Frontend: `lib/theme.ts` (token/font allowlist'li tema), host ayar/düzeltme/kısayollar/cevap silme, display etap şeridi + kesme çizgisi + podyum + QR (`qrcode-generator`) + tema sesleri, errors.json tamamlandı, SSE yeniden bağlanma PC §7.4'e (0,5→8 sn) çekildi.
- Playwright e2e (`npm --prefix frontend run test:e2e`, test-db tmpfs, 4 bağlam: host/display/2 grup): tam akış + cevap sızıntısı denetimi (DOM, state yanıtları, SSE) + ikinci cevap reddi + PIN kilidi (423). Frontend kapsamı %85,6 (ifade). Backend services %81,8.

**Kararlar**
- Token deposu sessionStorage, rol başına tek kayıt (PC §9.3/§9.4 güncellendi): paylaşımlı okul bilgisayarı riski.

**Açık konular**
- Display varsayılan "Damga" ses paketi (Web Audio) ve "Başlat" katmanı yok; yalnız temada yüklü sesler çalar. Grup başına yazdırılabilir QR kartı yok (ROADMAP Faz 1, kutu açık). `teams[]` host overview'da `number` yok. HostState içerik dili listesi yok (set_locale diller çıkarımla).
- Düşük kapsamlı dosyalar: PlayLive, StageStart, StageResults, ScorePanel, App.
- `docker compose up` + seed ile 10 dk kriteri ve "CLAUDE.md Komutlar" kutusu doğrulanmadı.

---

## 2026-12-01 — Faz 1 parça 4: istemci katmanı ve üç ekran

**Yapılanlar**
- Backend: `session.players_disabled` artık lobi/skor tablosunda da play'e gider; `my_answer.accepted_at` eklendi; PC display `teams[].answered` satırı koda uyduruldu; **eksik kalmış `GET /host/competitions/:id/public` uygulandı** (PIN ekranı başlığı; tema sonraya). Sızıntı izin listesi testi güncellendi (players_off lobby/aborted ayrı liste). `go test ./... -race` temiz.
- Frontend: `api/` (zarf, hata kodu, rol bazlı sessionStorage), `lib/sse.ts` (fetch+ReadableStream, her `changed`'da refetch, geri çekilme, `revoked`), `useLiveState`/`useCountdown`; `components/team/*` (10 şekil × solid/ring damga); display, host, play ekranları ve TR/EN çeviriler. tsc, eslint, 153 Vitest, build temiz.
- Tarayıcıda doğrulandı: host PIN girişi ve panel, display `#k=` (skorlar host ile aynı: 30/30/0), play `#c=` (375px), host "etabı yeniden aç" → play yenilemeden güncellendi (SSE).

**Sapmalar / açık konular**
- Token deposu rol başına tek `sorla.session.<role>` (sessionStorage); PC §9.3/§9.4 (localStorage, yarışma başına anahtar) güncellenmeli. SSE yeniden bağlanma 1s→30s (PC §7.4: 0,5→8s) — şartname ile hizalanmalı.
- Display: DTO'da `time_limit_ms`, etap/ilerleme bilgisi, tema sesleri yok; QR yok. Play: özel tema uygulanmadı; `ApiError` gövdeyi taşımıyor (`already_answered` option_id). Host: klavye kısayolları, void/rekey/set_locale/set_players_enabled UI'ı yok.
- Play ajanı `errors.json`'da `game_paused`, `team_not_in_stage`, `request_id_reused` eksik bıraktı.
- Doğrulanmadı: tam oyun akışı arayüzden baştan sona (question_shown→reveal), Playwright, frontend kapsam yüzdesi, çoklu tarayıcı/ses.

---

## 2026-12-01 — Faz 1 parça 3: SSE hub, kapsamlı sızıntı/süre/yarış testleri

**Yapıldı (iki opus ajanı, ben doğruladım):** `internal/realtime` (bellek içi hub; yalnız `changed {"v":rev}` ve `revoked`; cevap kabulleri 150 ms'de birleşir, durum geçişleri anında gider; 20 sn ping, 10 dk akış ömrü, belirteç başına 3 ve genel akış sınırı (503 `stream_limit`), yavaş istemci kapatılır, hub bloklanmaz, kapanışta tüm akışlar kapanır), `controllers/sse.go` (`/host/game/events`, `/display/events`, `/play/events`), iptal kancası + her ping'de belirteç yeniden kontrolü, `host_connected` gerçek (host akışı varken ya da kopuştan sonra 15 sn), `cmd/api` bağlaması. Testler: sızıntı L1 (durum başına izin listesi `testdata/leak_allowlist.json` ile birebir), L2–L4, L5 (SSE ham baytları), L6, L7 (log taraması), L8 (rota kapsamı); süre (deadline, +grace, +1 ms, istemci saati yok sayılır, tembel kapanış, pause/add_time); yarış (çift gönderim, çift tıklama, E6, E8).

**Doğrulama (bu oturumda, ajanlar çalışmıyorken tek başıma):** `go vet`, `gofmt`, `go test ./... -race -count=1 -cover` temiz. Kapsam: services %83,1, repository %88,7, middleware %91,3, dto %100, models %84,8, controllers %78,5, realtime %79,7. **Mutasyon denemesi tekrarlandı:** `dto/play.go`'ya reveal öncesi dolan `correct_option_id` eklenince `TestLeakAllowlistAndValues` kırıldı; dosya yedekten geri yüklendi, `diff` birebir aynı, testler yeniden geçti. **Canlı SSE denemesi:** üç akış doğru başlıklarla açıldı, bağlanınca güncel `v` geldi, `end_stage` üç akışa `changed v=26` düşürdü, display anahtarı iptal edilince display akışı `revoked` alıp kapandı; gövdelerde yalnız `v` ve `reason`.

**Bulgular (üretim koduna dokunulmadı, karar bekleyenler):**
1. Servis `Notifier` imzası "geçiş mi, cevap mı" bilgisini taşımadığından hub bunu oturum satırından okuyarak çıkarıyor; ender durumda geçiş bildirimi en fazla 150 ms gecikebilir. Temiz çözüm: imzaya `versionChanged` eklemek.
2. `host_connected` değişimi `changed` olarak aynı `v` ile gelir: istemciler her `changed`'de durumu çekmeli, `v` eşitse atlamamalı (ekran işinde uygulanacak).
3. PC §5.1 tablosu display `teams[].answered` için `question_shown` ve `revealed`'da ✔ diyor, §8.11 yalnız `answering/paused/locked` diyor; kod `question_shown`'da vermiyor, `revealed`'da veriyor (izin listesi koda uyuyor). Şartname netleştirilmeli.
4. PC §8.10 `my_answer.accepted_at` var, `dto.PlayAnswer`'da yok (eksik alan, sızıntı değil).
5. `session.players_disabled`, görünür soru olmayan durumlarda (lobby, scoreboard, aborted) play yanıtında yok; lobide oyuncu girişinin kapalı olduğu play istemcisine bildirilmiyor.
6. `reveal`, `answering` durumundan çağrılınca örtük bir `close` geçişi de yazıyor: `version` +2.
7. Kontrol eden L5 etiketli SSE testleri ile 3b'nin L8 rota testi aynı test şemasını paylaşıyor; ajanlar paralel çalışınca kararsızlık oluşuyor (tek başına temiz).
8. `controllers` testleri `-race` ile ~65 sn (bcrypt sabit maliyeti test için enjekte edilemiyor).

**Açık (Faz 1):** QR kartı çıktısı, admin JWT, frontend ekranları (display/host/play) ve Playwright, frontend kapsamı ≥ %70, `docker compose up` + seed ile 10 dakikada ayağa kalkma kriteri, kabul kriteri 1 (3 grup oyunu display'de doğru skorla; backend tarafı canlı doğrulandı, ekran yok).

**Sonraki:** parça 4: display/host/play ekranları ve istemci katmanı (API + fetch/ReadableStream SSE), önce bulgu 3–5'in kararı.

## 2026-12-01 — Faz 1 parça 2: HTTP katmanı, rol bazlı DTO'lar, kimlik, seed

**Yapıldı (sonnet ve haiku ajanları, ben doğruladım):** `internal/dto` (`PlayState`, `DisplayState`, `HostState`; doğru cevap alanları reveal öncesi anahtar olarak bile yok, çift kapı), `middleware` (rol katmanı, hız sınırlayıcı, `MapError`, `NoStore`), `controllers` (host: PIN girişi, `actions/:action`, cevap giriş/override/silme, puan düzeltme, geri alma, kod döndürme, cihazlar, display anahtarları; play: join/state/answers/session; display: state), `services/access.go` + `directory.go`, `repository/access.go`, `cmd/api` bağlaması (`Migrate`, `RecoverTimers`, graceful `Close`, DB gecikmeli açılış), `cmd/seed` (idempotent demo, üretimde demo reddi, ilk yönetici oluşturma). SSE uçları yok (parça 3).

**Doğrulama (bu oturumda çalıştırıldı):** `go vet`, `gofmt`, `go test ./... -race -count=1` temiz, gerçek PostgreSQL 19 ile. **Canlı uçtan uca deneme:** seed ile demo yarışma, gerçek API süreci, host PIN girişi (yanlış PIN 401), 3 grup kodla katıldı, 3 soru baştan sona oynandı: skorlar 30/30/0, aynı grubun ikinci cevabı 409 `already_answered`, her aşamada (soru gösterildi, süre işliyor, kilitli) play ve display yanıtlarında doğru cevap/açıklama alanı yok, reveal sonrası görünüyor; cevaplar `rev`'i artırıp `version`'ı artırmıyor.

**Sapmalar ve kararlar:** Başka rolün belirteci 403 `forbidden` (PC §8.1 401 `wrong_token_type` diyordu; 403 anlamsal olarak doğru, PC güncellenecek). `rotate-code` geçici olarak host'a kodu döndürüyor (PC: yalnızca admin; Faz 2'de admin gelince host'tan kalkacak). `already_answered` gövdesi `option_id` taşıyor. `host_connected` hub olmadığı için hep `true` (parça 3). `x/crypto` artık doğrudan bağımlılık (`go mod tidy`).

**Açık:** services kapsamı %80,2'den **%67,0**'a düştü (yeni `access.go`/`directory.go` az test edilmiş) ve repository %17: eşik ≥ %80 parça 3'te sağlanmalı. SSE hub, kapsamlı sızıntı testi (L1 izin listesi, L7 log taraması), süre testleri, QR kartı çıktısı, `revoked` olayı, admin JWT, frontend ekranları.

**Sonraki:** parça 3 (SSE hub, sızıntı/süre/yarış testleri, kapsam), parça 4 (display/host/play ekranları).

## 2026-12-01 — Faz 1 parça 1: modeller, durum makinesi, servis (HTTP yok)

**Yapıldı (opus ajanı, ben doğruladım):** `backend/internal/{models,repository,services}`: 18 varlık (PC §3), `Migrate` (AutoMigrate + CHECK, kısmi indeks, FK, `ScoreEvent` değişmezlik tetikleyicisi: güncelleme, silme ve boşaltma engelli, silme yalnızca purge bayrağıyla), `Clock` + sahte saat, oturum başına zamanlayıcı haritası, tüm host eylemleri, `request_id` idempotency, iyimser kilit, cevap servisi (ilk cevap kesin, pencere = deadline + `ANSWER_GRACE_MS`), `scoring.Rule` + `fixed@1`, puan olayları (reveal, manual, reversal, carry_in), eşitlik kuralı, `HostView` ile ayrı `PublicView` (doğru cevap tek kapıdan: `revealVisible`).

**Doğrulama (bu oturumda çalıştırıldı):** `go vet` ve `go test ./... -race -count=1` temiz, gerçek PostgreSQL 19 (test-db) ile; services satır kapsamı %80,2. Anahtar testler tek tek koşuldu: `TestAnswersDoNotBreakHostOptimisticLock`, `TestRevMonotonicUnderConcurrentAnswers`, `TestConcurrentRevealVersusAnswer`, `TestConcurrentDoubleSubmitSingleRow` geçti.

**Karar (S27):** Cevap kabulü her seferinde `version` artırınca, cevaplar akarken host'un close/reveal/skip eylemleri sürekli `version_conflict` alacaktı (şartname hatası). İki sayaç: `version` yalnızca host kilidi için, `rev` SSE ve tazelik için (her değişiklikte). Şartname (§3.11, §7, S27) ve kod buna göre güncellendi.

**Şartnameden küçük sapmalar (kodda bırakıldı):** `pkg/scoring` yerine `services/scoring`, `pkg/i18ntext` yerine `models.LocalizedText` (ileride taşınabilir); `system_deadline` koşulu `now > deadline+grace`; `score_events` için boşaltma da engelli; reversal idempotency için `score_adjustment`/`score_reversal` geçiş satırları.

**Açık:** HTTP katmanı ve rol bazlı DTO'lar, `cmd/api`'nin `models.Migrate`, `NewGame`, `RecoverTimers`, `Game.Close()` çağırması, SSE hub, kapsamlı sızıntı entegrasyon testi (servis düzeyinde L1–L4 benzeri kontroller var), repository kapsamı düşük (%22).

**Sonraki:** parça 2 (HTTP uçları, DTO'lar, geçici host PIN, seed), parça 3 (SSE hub, sızıntı/süre/yarış testleri), parça 4 (ekranlar).

## 2026-12-01 — Faz 0 iskelesi kuruldu

**Yapıldı:** `go.work` + `backend/` (Gin, slog, config, `/health`, `/health/ready`, `/api/v1/version`, zarf yardımcıları, middleware, testler), `frontend/` (Vite 8, React 19.3, Tailwind v4, React Router 8, TanStack Query, i18next 27 TR/EN, tokenlar yalnızca `src/index.css`, rota yer tutucuları, Vitest), `docker-compose.yml` (`db`, `test-db`, `api`, `web`), iki Dockerfile, nginx şablonu, `.env.example` dosyaları, `git init` (commit yok).

**Doğrulandı (bu oturumda, komutlar çalıştırıldı):**
- Backend: `go vet`, `go test ./... -race -count=1`, `go build ./...` temiz. API, compose'taki Postgres'e bağlı çalıştırıldı: `/health` 200, `/health/ready` 200, `/api/v1/version` 200, bilinmeyen yol `not_found` 404.
- Frontend: `npm test -- --run` 18/18, `npm run lint`, `npm run build` temiz; dev sunucusu sayfayı sunuyor, backend kapalıyken `/health` proxy'si 502 veriyor (beklenen).
- Docker: `docker compose --profile app build` ile api ve web imajları derlendi; temiz `down` + `up -d --wait` sonrası üç servis sağlıklı. nginx üzerinden `/`, `/health`, `/health/ready`, `/api/v1/version` 200; `/api/v1/dev/reset` 404; CSP, Referrer-Policy, Permissions-Policy, COOP, nosniff başlıkları geliyor.
- `postgres:19-alpine`: `PG_VERSION=19.0`, `PGDATA=/var/lib/postgresql/19/docker`, volume `/var/lib/postgresql` (compose buna göre).
- `.env` Git dışında (`git check-ignore`), yalnızca `.env.example` dosyaları görünüyor.

**Sapmalar ve bulgular:**
- TypeScript 7.0.2 yerine **6.0.3**: `typescript-eslint` 8.74.0 TS 7'yi desteklemiyor (peer `<6.1.0`, ESLint çöküyor). Proje TS 7.0.2 ile de derleniyor, engel yalnızca lint aracı. Takip: typescript-eslint#10940; destek gelince tek satırlık yükseltme.
- İlk `compose up` denemesinde `api` kalkmadı: imaj `APP_ENV=production` ile geliyor ve production'da `JWT_SECRET` zorunlu (doğru davranış). Yerel compose'a `APP_ENV: ${APP_ENV:-development}` eklendi. `api` çökerken oluşan `web`, `api` adını çözemeyip yeniden başlama döngüsüne girmişti; `api` düzelince `--force-recreate` ile toparlandı. Temiz başlangıçta sorun yok.
- `/uploads` klasörü için uid 65532 (api) ve uid 101 (nginx) okuma izni çalışan API ile henüz doğrulanmadı (medya yükleme fazında).
- Playwright kurulmadı (`test:e2e` yalnızca mesaj basıyor). `cmd/seed` boş iskele. `.env` dosyası okunmuyor (ortam değişkenleri süreçten gelir).
- Wordmark'taki "o" damga halkası ve `latin-ext` font preload'u sonraki faza kaldı; arayüz tarayıcıda görsel olarak kontrol edilmedi.
- ROADMAP Faz 0 kabul kutularından "CLAUDE.md Komutlar birebir çalışıyor" işaretsiz: `npm test` etkileşimli terminalde izleme modunda açılır, seed boş.

**Sonraki:** Faz 1 (çalışan dikey dilim). Önerilen sıra: modeller + durum makinesi (opus), sonra HTTP uçları ve seed (sonnet), sonra SSE ve sızıntı/süre/yarış testleri (opus), en son ekranlar.

## 2026-11-30 — Dokümanlar yazıldı ve hizalandı

**Yapılanlar**
- Teknik şartname (`docs/PROJECT_CONTEXT.md`), kodlama kuralları (`docs/CODING_RULES.md`), tasarım (`docs/DESIGN.md`), yol haritası (`ROADMAP.md`) ve dağıtım rehberi (`docs/DEPLOY.md`) yazıldı.
- Çapraz inceleme yapıldı: dokümanlar arası 50 bulgu çıkarıldı; şartname kaynak doğru kabul edilerek diğer dokümanlar ona hizalandı (uç adları, durum adları, hata zarfı, env adları, güvenlik başlıkları, medya sunumu, SSE sözleşmesi).
- DEPLOY.md: `web` konteynerine `/uploads` (salt okunur) ve `location /uploads` başlıkları, env tablosu PC/CODING_RULES adlarına çevrildi, healthcheck `/health` + `/health/ready` + `/api/v1/version`, nginx gerçek SSE yolları ve PC güvenlik başlıkları. ROADMAP.md: fazlar şartnamenin iş paketleriyle tamamlandı (host eylemleri, DisplayKey, grup kodu/QR kartı, yaşam döngüsü, clone, dışa aktarma, admin kullanıcı yönetimi, medya kütüphanesi), kapsam eşikleri eklendi.

**Kararlar**
- **K1 (S02):** Tüm yöneticiler tüm yarışmaları görür ve düzenler (tek kiracı); sahiplik yok.
- **K2 (S05):** İlk cevap kesindir; ikinci gönderim 409 `already_answered`. Cevap değiştirme/geri alma yok.
- **K3:** Prova modu = yarışmayı kopyalamak (`POST /api/v1/competitions/:id/clone`, ad "… (prova)"). `is_rehearsal`, tek tıkla sıfırlama, bot istemci ve özel prova oturumu yok; puan günlüğü değişmezliği korunur.
- **K4:** Ses yalnızca display istemcisinde çalar; play/host ses indirmez.
- Varsayılanlar korundu: tek doğru şık (S03), şık karıştırma yok (S04), sıralama önbelleği yok (S07), alan bazlı hata yok (S10), sızmış şifre listesi yok (S11), sessionStorage Bearer (S13), ses için yalnızca bayt imzası + boyut (S15), dil dışıysa `en` (S16), tek ses dosyası (S17), CSV Europe/Istanbul (S18), çekilen grup geri alınmaz (S19), `ready` diski denetlemez (S20), alt grup yok (S21), seyirci ekranı yok (S22). Soru CSV içe aktarma Faz 2'de (xlsx yok); yarışma JSON içe aktarma ilk sürümde yok (S12).
- İçerik dili modeli (JSONB `LocalizedText`) ve host PIN saklama (bcrypt) kesinleşti. S23: ilk üretim dağıtımından önce baseline sürümlü migration'a geçilir.

**Açık konular**
- S06 (kesinleşmiş etabı yeniden açma): PC varsayılanı (hayır) kalır; üretim öncesi gözden geçirilecek.
- S08/S09 (eşitlik bozucu, ayrı eşitlik turu): PC varsayılanı kalır; Faz 2 eşitlik testlerinden önce teyit edilecek.
- Distroless imajda `cmd/seed` ve `api -healthcheck` bayrağı: PC'de yok; DEPLOY.md Bölüm 14'te açık karar.
- HSTS'in kısa `max-age` ile başlama stratejisi (DEPLOY.md Bölüm 8 ve 14).
- Sunucu (ilkbyte) ayrıntıları, TLS/proxy seçimi, yedek hedefi: DEPLOY.md Bölüm 14.
- Tüm kodlama ve doğrulama işleri Faz 0'da başlamamıştır.

---

## 2026-11-30 — Proje başlatıldı

**Yapılanlar**
- Proje başlatıldı; ilk iş dokümantasyon. Bu dosya ve `docs/BACKLOG.md` oluşturuldu.
- Ayrıntılı kararlar ve kurallar `CLAUDE.md` içinde; teknik şartname `docs/PROJECT_CONTEXT.md` ve tasarım `docs/DESIGN.md` bu adımdan sonra yazıldı.

**Kararlar**
- **Yığın:** Backend Go + Gin + GORM + PostgreSQL 19; frontend React 19 + Vite 8.
- **Gerçek zamanlı:** SSE (hafif olaylar), hub bellek içi, API tek replica.
- **Dağıtım:** ilkbyte VPS üzerinde `sorla.msheker.dev` adresinde.
- **Tasarım:** TV yarışması klişelerinden uzak, özgün görsel kimlik.
- **Çalışma düzeni:** Yalnızca Claude; bağımsız işler paralel alt ajanlarla yürütülür. CovertGift'ten kopyalanan skill, agent ve komutlar kullanılır; dokümantasyon için context7 MCP bağlanır.

**Açık konular**
- Şartname, kodlama kuralları, tasarım, yol haritası ve dağıtım dokümanları aynı gün yazıldı (bkz. üstteki girdi); kod henüz yok.
