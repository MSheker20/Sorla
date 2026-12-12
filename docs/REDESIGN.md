# Sorla — Yeniden Tasarım Planı (Kahoot tarzı)

> Durum: **planlama** (2026-12-05). Prototipler onaylanınca `PROJECT_CONTEXT.md`, `DESIGN.md` ve `ROADMAP.md` bu plana göre güncellenir; çelişkide o güne kadar şartname geçerlidir.
> Henüz üretime dağıtım yapılmadığı için şema serbestçe değişebilir (geliştirme DB'si sıfırlanır; veri taşıma yok).

## 1. Neden

Kullanıcı geri bildirimi (2026-12-05):
- Stüdyo görünümü eski ("2000'lerden kalma").
- Host ↔ display geçişi zahmetli (ayrı anahtar/QR üret, ikinci ekranda aç).
- Display'de QR çok büyük; soruya eklenen görsel/logo ekranı kaplıyor.
- Bazı ekranlar arasında klavyeyle geçiş yok.
- Çoklu yönetici/üyelik gereksiz: tek bir ekip kullanacak.
- Yarışma bir kez oynanınca bitiyor; tekrar için kopyalamak gerekiyor. Kahoot gibi istenen: içerik bir kez hazırlanır, istenildiği kadar oynatılır.
- Soru oluşturma ekranında görsel ve ses doğrudan eklenebilmeli (şu an ayrı medya kütüphanesinden seçiliyor).
- Tema özelliği elden geçmeli.

## 2. Kararlar

| # | Konu | Karar |
|---|---|---|
| K1 | Yönetici | **Tek hesap**, e-posta + şifre (JWT kalır). Yönetici ekleme/listeleme ekranları ve uçları kalkar. Hesap `cmd/seed` ile oluşur; şifre stüdyodan değişir. |
| K2 | Tekrar kullanım | **Quiz ile oyun ayrılır.** Quiz = içerik (sorular, tema, varsayılan ayarlar); hiç "bitmez". Her "Oyna" yeni bir **oyun** açar; oturumlar, cevaplar, puanlar ve sonuçlar oyuna aittir. Geçmiş oyunlar quiz sayfasında listelenir. Prova = normal bir oyun (kopyalama gerekmez). |
| K3 | Katılım | **İki mod, oyunu açarken yönetici seçer:** (a) **Açık giriş**: oyuncular ekrandaki QR / oyun PIN'i ile girip grup adını kendileri yazar; önceden grup yok, tek tur. (b) **Hazır gruplar**: gruplar quiz'de tanımlı, giriş kodu/QR kartı ile; isteğe bağlı çok etaplı eleme. |
| K4 | Host / display | Host **bilgisayarda ve telefonda** çalışır (duyarlı arayüz) ve **ikisi aynı anda** bağlı olabilir: aynı oyunu iki kumanda yönetir, her biri diğerinin bağlı olduğunu görür. Çakışmayı mevcut `from_version` iyimser kilidi çözer: ikisi aynı anda "Kilitle" derse ilki uygulanır, ikincisi hata değil "zaten yapıldı" bilgisi alır. Aynı bilgisayarda host "Ekranı aç" der; display ikinci pencerede **anahtar girmeden** açılır (projeksiyona sürüklenir). Telefon, host ekranındaki "Telefonu bağla" QR'ı ile eşleşir. |
| K5 | Oyuncu ekranı | Telefonda **soru metni ve şık metinleri yok**; yalnız A/B/C/D büyük renkli düğmeler (Kahoot gibi). Soru ve şıklar yalnız display'de okunur. Cevap sonrası "B gönderildi", açılınca doğru/yanlış ve puan. |

Varsayım (onay bekliyor): etaplar yalnız "Hazır gruplar" modunda vardır; açık girişte tek tur oynanır.

## 3. Yeni kavram modeli

```
Quiz (içerik)                Oyun (bir oynatma)
├─ sorular + şıklar          ├─ mod: açık | hazır gruplar
├─ medya (görsel/ses)        ├─ oyun PIN'i (açık giriş)
├─ tema                      ├─ gruplar (açıkta girişte oluşur)
├─ varsayılan ayarlar        ├─ etaplar (yalnız hazır gruplar)
└─ hazır gruplar (opsiyonel) ├─ oturumlar → cevaplar → puan olayları
                             └─ sonuçlar (CSV)
```

Korunanlar: durum makinesi, sunucu saati, **cevap sızıntısı yasağı**, değişmez puan log'u, SSE sözleşmesi, ses yalnız display'de.
Değişen ana kural: "oynanmış soru düzenlenemez" → oyun açıldığında sorular **oyuna anlık kopya** olarak dondurulur; quiz serbestçe düzenlenmeye devam eder (Kahoot davranışı).

## 4. Ekran değişiklikleri

| Alan | Bugün | Hedef |
|---|---|---|
| Stüdyo kabuğu | Form ağırlıklı sayfalar | Sol menü (Quizler, Temalar, Hesap); quiz kartları (kapak görseli, soru sayısı, son oynanma), tek tık "Oyna" |
| Soru editörü | Liste + ayrı form, medya ayrı sayfadan | Solda soru şeritleri (sürükle-bırak sırala), sağda tek sütunlu sade editör: soru metni ve şıklar, üstte tek çerçevede ayar düğmeleri (tip, süre, puan, medya, daha fazla, önizle) ve gerçek display önizlemesi. Görsel/ses **sürükle-bırak ile o anda yükle**. (2026-12-12: önce planlanan "sağda ayarlar" paneli kaldırıldı; DESIGN §5.4) |
| Tema | Renk alanları formu | Hazır tema galerisi + birkaç düğme (ana renk, zemin görseli, logo, yazı tipi); önizleme gerçek display görünümüyle |
| Oyun başlatma | Oturum/etap/anahtar adımları | "Oyna" → mod seç (açık / hazır gruplar) → host paneli açılır; "Ekranı aç" ikinci pencere |
| Host | Masaüstü ≥1024 px | Masaüstü + telefon; büyük birincil düğme, klavye kısayolları her durumda görünür |
| Display | QR çok büyük, görsel taşabilir | QR lobide sabit boyutlu köşe kartı; soru görseli sabit kutuda `object-fit: contain` (yüksekliğin ≤ %40'ı) |
| Play | Kod ile katılım; soru ve şık metni telefonda | Açık girişte PIN + grup adı; hazır modda bugünkü gibi. Cevap ekranı yalnız A/B/C/D düğmeleri (renk + şekil, metin yok) |
| Klavye | Bazı geçişler yalnız fareyle | Her ekranda tek kısayol haritası (`?` ile görünür); stüdyo↔host↔display geçişleri klavyeyle |

## 5. Uygulama sırası

| Adım | İş | Model | Not |
|---|---|---|---|
| P0 | **Prototipler** (tıklanabilir HTML): stüdyo quiz listesi, soru editörü, tema, oyun başlatma, host (PC + telefon), display lobi/soru, açık giriş akışı — [tuval](https://claude.ai/artifact/NRehAismbMcLureXfdpE2P) | opus | Bu adım. Onaydan önce kod yok. |
| P1 | Şartname: `PROJECT_CONTEXT.md` (Quiz/Oyun, iki mod, tek yönetici, PIN güvenliği), `DESIGN.md` (yeni stüdyo dili, tema, klavye haritası) | opus | Sızıntı testleri yeni modele taşınır |
| P2 | Backend: Quiz/Oyun ayrımı, soru anlık kopyası, açık giriş (oyun PIN'i + grup adı, hız sınırı), tek yönetici sadeleştirme | opus | Ölü kod siler: AdminsPage, clone/prova akışı, display anahtarı (aynı PC için) |
| P3 | Stüdyo + soru editörü (satır içi medya yükleme) | sonnet | Mevcut `MediaUploader` yeniden kullanılır |
| P4 | Host duyarlı arayüz + "Ekranı aç" + klavye haritası | sonnet | |
| P5 | Tema yenileme + display düzeltmeleri (QR, görsel kutusu) | sonnet | |
| P6 | Uçtan uca doğrulama (e2e iki mod), sonra Faz 5 dağıtım | sonnet/opus | |

## 6. Açık sorular

- Açık girişte grup adı denetimi (küfür filtresi / host'un adı silme yetkisi) ne kadar olmalı? Varsayılan: host lobide grubu çıkarabilir.
- Açık girişte aynı grup adına ikinci cihaz katılabilsin mi? Varsayılan: hayır, ad benzersiz; aynı grubun ek cihazı için hazır grup modu.
- Telefondan host girişi: yönetici şifresiyle mi, oyuna özel host PIN'iyle mi? Varsayılan: stüdyodaki QR'dan tek kullanımlık bağlantı.
- Eski "yarışma" verisi: üretimde veri yok; geliştirme seed'i yeni modele yeniden yazılır.
