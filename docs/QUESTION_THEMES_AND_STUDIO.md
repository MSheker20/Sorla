# Soru bazında tema, stüdyo görünümü ve Cyberpunk sesleri

Durum: 1. ve 2. iş bitti ve tek PR ile gönderildi. 3. iş ertelendi (kullanıcı kararı 2026-12-22), BACKLOG 28.

## 1. Soru bazında tema

İstek: 25 soruluk quizde her 5 soruda bir tema değişsin; hangi soruda hangi temanın olacağını yönetici seçsin.

### Davranış

| # | Karar |
|---|---|
| Q1 | Her sorunun isteğe bağlı bir teması vardır. Boşsa quiz'in teması geçerlidir; var olan quizler değişmez. |
| Q2 | Tema soruya bağlıdır: soru taşınınca ya da çoğaltılınca teması onunla gider. |
| Q3 | Tema soru ekrana gelince değişir. Cevap, puan tablosu ve ardından gelen ara slayt o sorunun temasında kalır. Lobi, etap sonucu ve final quiz'in temasındadır. |
| Q4 | Renk, yazı, hareket, şık şekilleri ve sesler birlikte değişir. Telefon da değişir, çünkü şık rengi ve şekli ekranla aynı olmalıdır. |
| Q5 | Yarışmada soru temaları yok sayılır, yarışmanın teması geçerlidir (PC §3.3 Y4 ile aynı kural). |
| Q6 | Seçim oyun açılırken kopyalanır; sonradan yapılan seçim açık oyunu değiştirmez. |

### Seçme ekranı

- Soru editörünün ayar satırına **Tema** düğmesi gelir. Bölmede temanın küçük hâli, "Temayı değiştir" (var olan galeri penceresi) ve "Quiz'in temasına dön" bulunur.
- Seçim bu soruya yazılır; altındaki **ilk soru / son soru** alanıyla bir aralığa da uygulanır (bu sorudan sona kadar dolu gelir). 25 soru için beş seçim yeter.
- Soldaki soru şeridinde kendi teması olan sorularda tema adı ve rengi görünür.
- Editördeki önizleme sorunun kendi temasıyla çizilir.

### Teknik

- Migration `0018`: `questions.theme_id` ve `game_questions.theme_id` (NULL; FK `themes`, `ON DELETE SET NULL`).
- Yazma tek uçtan: `PATCH /quizzes/:id/questions` `{items: [{id, theme_id|null}]}` (süre ve puan da aynı uçtan), tek transaction, sahiplik denetimli. Tema, sorunun otomatik kayıt gövdesine **girmez**; açık formdaki eski değer toplu seçimi ezemez.
- Etkin tema sunucuda `Directory` içinde seçilir (oturumun geçerli sorusu → oyunun teması). Ekran ve telefon aynı `theme` alanını okur, yanıt biçimi değişmez. Host paneli tema çizmediği için oyunun temasını almaya devam eder.
- Tema kullanım sayısı, silme koruması ve "tema değişti" olayı soruları da kapsar. Çoğaltma ve quiz yedeği (isteğe bağlı alan) temayı taşır.
- `useThemeStyle` yeni stil inene kadar kısa süre Sorla görünümüne düşüyor; soru arasında bu titreme olarak görünür. Stil paketleri (toplam 31 KB CSS) ekranda önceden yüklenir ve inmiş paket beklemeden uygulanır.

**Bitti ölçütü:** `go test ./... -race`; üç temalı bir quizle e2e: sıra, telefon ve ekran aynı temada, geçişte Sorla görünümü görünmez, sızıntı testi yeşil.

## 2. Stüdyo görünümü

İnceleme `docs/screenshots` görüntüleri (2026.12.5) ve koddan yapıldı; güncel sürüm canlı açılmadı.

| Bulgu | Öneri |
|---|---|
| Menü beş kelime için 240 px kaplıyor, simge yok, logo satırındaki BETA kenara dayanıyor | 64 px simge şeridine küçülür; tercih cihazda hatırlanır. DESIGN §5.4'te yazılı ama yapılmamış |
| Editörde üç sütun sıkışık: şıkların ✕ düğmesi 1440 px'de alt satıra düşüyor | Editörde menü ilk açılışta küçük gelir; şık satırı tek satıra sığar |
| Arama kutusu, kart, ⋯ ve ana düğme aynı kalın siyah çizgide; göz neye bakacağını bilmiyor | Kalın çizgi ve damga gölgesi yalnız ana eylemde ve seçili öğede kalır; gerisi ince çizgi |
| Kapaksız quiz kartının yarısından çoğu boş harf | Kapak alanı quiz'in temasından çizilir, kart kısalır, geniş ekranda dört sütun |
| Çıkış, sürüm, imza ve kısayol menünün altında dağınık | Tek hesap satırında toplanır |

**Sonuç (2026-12-22):** onaylanan yön `docs/prototypes/studio-redesign.html`: nötr zemin, ince kontur, köşe ışığı, turuncu ana düğme, açık/koyu/cihaza göre görünüm. Yukarıdaki tablo ilk incelemedir; uygulanan hâli DESIGN §5.4 anlatır. Host, giriş ve katılım aynı görünüme 2026-12-23'te geçti; oyun sahneleri temada kalır.

Ertelenenler BACKLOG'dadır; istatistik panosu istenmedi.

## 3. Cyberpunk sesleri yeniden

- 13 yuvanın tamamı yeniden üretilir ve dinleme sayfasında yuva yuva seçilir.
- Yön: Cyberpunk 2077'nin **havasından esin**: bozuk (distorted) bas, endüstriyel vuruş, kısa dijital kesiklik, neon synth. Oyundan ses, melodi ya da örnek alınmaz; istemlerde oyunun adı geçmez.
- Bugünkü paket "yuvarlak synth notaları + elektronik davul"; fark karakterde olmalı, gürlük hedefi (DESIGN §7.5) aynı kalır.
- `seed sound-packs` var olan temaya dokunmaz. Cyberpunk teması olan veritabanında dosyaların yenilenmesi için ayrı adım gerekir; üretime çıkıp çıkmadığı işe başlarken denetlenir.
- Kalınan yer (2026-12-22): hiç ses üretilmedi, ElevenLabs üretimi o gün hata veriyordu. Yuva başına iki yön yazıldı, 26 istem ElevenLabs akışı `Q56WFMbMxEpTYrc71jL6` içinde hazır: **A Sokak** (kirli bas, metal, endüstriyel) ve **B Ağ** (glitch, bozuk veri, elektrik). Var olan temayı yenileyen `seed sound-packs` adımı testiyle birlikte yerel `feat/cyberpunk-sesleri` dalında, gönderilmedi.
