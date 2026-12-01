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
