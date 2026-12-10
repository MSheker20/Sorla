# Backlog — Hatalar ve Fikirler

Not: Bu liste henüz yapılmamış işleri ve fikirleri toplar. Karar durumları [PROJECT_CONTEXT.md](./PROJECT_CONTEXT.md) "Açık Sorular" (S-tablosu) bölümündedir; ilk sürüm kapsamı [ROADMAP.md](../ROADMAP.md) Faz 1–5'tir. Tamamlananlar silinir veya DEVLOG'a taşınır. Öncelik: **P1** en yüksek, **P3** en düşük.

## Öncelikli işler

### Puan ve oyun kuralları
1. **(P2) Puan kuralı eklentileri:** Eksi puan, hız bonusu ve çift puan joker, puan kuralı eklenti arayüzüne yazılır (ROADMAP Faz 6; puan olayları değişmez log kalır).

### Soru tipleri
2. **(P2) Açık uçlu soru tipi (serbest metin cevabı):** Şık yerine grubun yazdığı serbest metin cevabı alınır. Doğru/yanlışa karar sunucuda otomatik (normalize eşleşme) mi, host elle mi belirlenecek; cevap sızıntısı ve süre kuralları yeni tip için de aranır. Karar verilmedi.
3. **(P2) Görselli sıralama soru tipi:** Şıkları doğru sıraya dizdirilen, görsel içerikli soru tipi eklenir.

### Yarışma akışı
4. **(P2) Joker ve yardım mekanizmaları:** Yarışmacılar için sınırlı sayıda joker hakkı tanımlanır; ilk joker "çift puan joker" (madde 1 ile aynı iş: puan kuralı eklentisi).
5. **(P3) Canlı izleyici ekranı:** Sunum sırasında salonda olmayanların da sonuçları canlı izleyebileceği ekran. **Karar: ilk sürümde yok** (PC S22); ihtiyaç doğarsa yeniden değerlendirilir.
6. **(P3) Prova modu:** Yarışma kopyası ile karşılandı (`POST /api/v1/competitions/:id/clone`, ad "… (prova)"; ROADMAP Faz 2/5; karar K3). Ayrı prova modu, bot istemci ve tek tıkla sıfırlama yapılmayacak; bu madde kapatılabilir.

### Dışa aktarma
7. **(P2) Sonuçları Excel ve PDF olarak dışa aktarma:** CSV (`results.csv`, `answers.csv`, `score-events.csv`) ve JSON dışa aktarma ilk sürümde var (Faz 2); Excel ve PDF biçimleri sonraya kalır.

### Altyapı
8. **(P1) Yedekleme otomasyonu:** Canlı veritabanı ve `/uploads` volume'ü için düzenli, doğrulanmış yedekleme kurulur.
9. **(P2) Sürümlü migration'a geçiş:** Karar verildi (PC S23): ilk üretim dağıtımından önce baseline sürümlü migration'a geçilir; kalan iş araç seçimi ve baseline'ın üretilmesidir (ROADMAP Faz 5).
10. **(P3) SSE hub'ının dışa taşınması:** Birden fazla API replica'sı gerekirse gerçek zamanlı hub, paylaşımlı bir servise taşınır.

### Dil
11. **(P3) Ek diller:** TR ve EN'den sonra yeni dil desteği eklenir; çeviri anahtarları her dil için birlikte tutulur.

### Ek fikirler (kararla ertelenenler)
12. **(P3) Yarışma JSON içe aktarma:** `export.json` ile dışa aktarılan yarışmanın içe aktarılması. Karar: ilk sürümde yok (PC S12); soru CSV içe aktarma Faz 2'dedir, xlsx desteklenmez.
13. **(P3) Çekilen grubu geri alma:** Karar: ilk sürümde yok (PC S19).
14. **(P2) Sayfalı uzun metin:** 600 rune'u aşan şiir/paragraf için metni birden çok sayfaya bölüp host'un sayfa çevirmesi. Karar: ilk sürümde yok; şimdilik metin 600 ile sınırlı (PC S26).

### Güvenlik incelemesinden ertelenenler (2026-12-01; düzeltme yapılmadı)
15. **(P2) Admin hesap kilidi e-posta bazlı DoS:** E-posta başına 5 ardışık hata → 15 dk kilit (PC §9.5, karar); e-postayı bilen biri admini kilitleyebilir. Alternatif: (e-posta + IP) sayacı + e-posta geneli çok daha yüksek eşik ya da kademeli gecikme (host PIN'deki iki katmanlı modele benzer, PC §9.3).
16. **(P2) Bellek içi kilit kalıcı değil + ölü sütunlar:** Admin giriş kilidi ve `/play/join` engeli süreç belleğindedir; API yeniden başlatınca sıfırlanır. `users.failed_login_count` / `users.locked_until` sütunları kullanılmıyor (ölü); ya kalıcı kilit bu sütunlara taşınır ya da sütunlar kaldırılır (sürümlü migration'la).
17. **(P3) Eşzamanlı deneme penceresi (kilit rezervasyonu):** Bellek içi kilitte `Blocked` kontrolü ile `Failure` kaydı arasında paralel istekler eşiği birkaç deneme aşabilir (bcrypt süresi boyunca). Deneme başlarken "rezervasyon" sayılıp sonuçla düzeltilebilir. (Host PIN kilidi yarışma satırı kilidiyle serileştiği için etkilenmez.)
18. **(P3) unarchive / başlık PATCH `updated_at`'i ilerletir → `closedGrace` uzar:** Bitmiş yarışmanın 24 saatlik katılım/display süresi `updated_at`'e bağlı; arşivden çıkarma ya da başlık düzeltmesi süreyi yeniden başlatır. Ayrı bir `finished_at` alanı önerilir.
19. **(P2) RevocationHook kapsamı eksik:** PIN değişimi/kaldırılması (host oturumları iptal), `DeleteTeam` ve `DeleteCompetition` SSE `revoked` olayı yayınlamıyor; açık akışlar bir sonraki isteğe kadar düşmüyor.
20. **(P3) ChangePassword:** Yanlış `current_password` hesap kilidi sayacına girmiyor (yalnızca admin başına hız sınırı var); ayrıca bcrypt karşılaştırması ile yeni parola doğrulamasının sırası gözden geçirilmeli (önce ucuz doğrulama, sonra bcrypt).
21. **(Bilgi) bcrypt 72 bayt sınırı:** Parola 72 baytla sınırlı (`weak_password` mesajı bunu söylüyor); bilinçli karar, değişiklik gerekmiyor.
22. **(P3) Clone kaynağı `FOR UPDATE` yerine `FOR SHARE` ile kilitlenebilir:** Kopyalama yalnızca okur; kaynak yarışmadaki eşzamanlı düzenlemeleri gereksiz yere bekletiyor.
23. **(P3) CSV akışı yavaş istemcide DB bağlantısı tutuyor:** `answers.csv`/`score-events.csv` satır satır akarken sorgu açık kalır; sunucuda `WriteTimeout` yok (SSE yüzünden). Uç başına yazma süresi sınırı (`http.ResponseController.SetWriteDeadline`) ya da önce geçici tampona alma düşünülmeli.
24. **(P3) `show_question` otomatik seçimde silinmiş soru 404:** Otomatik sıradaki soru seçimi ile soru silme yarışırsa host 404 alabiliyor; silinen soruyu atlayıp sonrakini seçmek gerekir.
25. **(P3) csvsafe görünmez/tam genişlik baş karakterleri:** U+FF1D (tam genişlik `=`), NBSP ve benzeri görünmez/eşdeğer karakterlerle başlayan hücreler bazı elektronik tablolarda formül sayılabilir mi araştırılmalı; gerekiyorsa `Cell` tetikleyici kümesi Unicode normalizasyonuyla genişletilir.

### Öncelikli yeni özellikler (2026-12-10)
28. **(P1) Video medyası (YouTube gömme):** Sorla'da şu an görsel ve ses var; soruya YouTube videosu gömülebilmeli. Display'de oynatma, play'e video/medya gitmez (sızıntı kuralı), gömme için CSP ve gizlilik (`youtube-nocookie`), süre/otomatik oynatma kararları açık.
29. **(P1) Sorular arası ara slayt (resim/video):** Yarışma sırasında iki soru arasına (ör. 3. sorudan 4.'ye geçmeden) host'un gösterdiği resim ya da video eklenebilmeli. Quiz'de sıralı öğe olarak tanımlanır, oyuna dondurulur; durum makinesi ve display olayı gerekir (PC §4); puanlamaya girmez.

### Tema (Faz 3b'den ertelenenler, 2026-12-01)
26. **(P3) Tema silmede toplu ayırma:** Kullanımdaki tema 409 `theme_in_use` verir (karar: sessiz `SET NULL` yok); stüdyoda "kullanan yarışmalar" listesi ve toplu ayırma için `GET /themes/:id/competitions` gibi bir uç gerekebilir (şimdilik yalnız `usage_count`).
27. **(P3) Tema varlık dosyasının gerçek içerik kontrolü:** `font_regular`/`font_bold` için medya türü `font` olması yeterli sayılır; glif kapsamı (Türkçe kesit) yalnızca stüdyo istemcisinde uyarıdır (DESIGN §3.2).

- **P3 (Faz 3 sonrası):** beraberlikte display podyumu: eşit puanlı gruplar tek geniş basamakta gösterilmeli (şu an üç grup dar, ad satırı sıkışık); `HostState` içine `is_last` (host final ekranını ayırt etsin); medya yükleme ilerleme çubuğu (XHR); `GET /media/:id` (editörde seçili medya önizlemesi); DESIGN K7/K8/K10–K12 kontrast önerileri.
- **P3:** display "host bağlı değil" çipi soru arası ekranındaki "Sıradaki: Soru N / M" satırıyla çakışıyor (yalnız host bağlı değilken); çipi sağ alta almak ya da satırı yukarı taşımak yeterli.

- **P2 (2026-12-10, ekran görüntüsünden):** display "cevabı aç" ekranında şık satırları bozuk: (1) doğru şıkta grup çipi ("1 +10") etiketin hemen altına yapışık, satır dikey sıkışık; alt kenarda açık renkli ince şerit/gölge taşması; (2) yanlış şık satırı eğik/yamuk (dönmüş çizgili şerit), diğer satırla hizasız ve sağ kenarı taşıyor; (3) altta sahipsiz kısa siyah çizgi (artık öğe). Soru görseli altta ("soru üstte, görsel altta" yerleşimi, PR #11) olan soruda görüldü; yerleşimin satır yüksekliklerini/transform'unu bozup bozmadığına bakılmalı.
