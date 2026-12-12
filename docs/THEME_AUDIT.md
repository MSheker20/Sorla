# Temasal bütünlük incelemesi (2026-12-06)

Kapsam: demo (`sorla_demo`, 1440×900 stüdyo/host, 1920×1080 display, 375×812 play), `frontend/src` taraması, `docs/DESIGN.md` ve onaylı P0 prototip tuvali ([QuizEditor, Main, StartGame, Themes, HostDesktop, PlayJoin, DisplayQuestion](https://claude.ai/artifact/NRehAismbMcLureXfdpE2P)).
Bulgu = gözlenen sapma; **Karar** = önce seçilmesi gereken kaynak çatışması. Kod değişikliği bu belgede yok.

## A. Önce karar gerekenler (kaynaklar birbiriyle çelişiyor)

| # | Konu | DESIGN.md | Prototip (P0) | Kod bugün | Öneri |
|---|---|---|---|---|---|
| K-A1 | Stüdyo teması | "studio = sistem tercihi" (§3.1) | Hep açık Kâğıt (`#F4F1EA`) | `useScreenChrome('studio','system')` → koyu modda Mürekkep; kullanıcının ekran görüntüsündeki koyu stüdyo bu | **Karar (2026-12-06): Kâğıt'a sabit.** Uygulandı; DESIGN §3.1 güncellendi |
| K-A2 | Köşe yarıçapı | kart/pul `--r-0` (0), host/stüdyo düğme `--r-1` (2px), play `--r-2` (6px) | kart 12px, düğme/alan 8px, play 12–16px | stüdyo her şey `rounded-2` (6px; `ui.ts` yorumu "8–12px token yok" diyor), host `rounded-1` (2px), menü/çip karışık | **Karar (2026-12-06): prototip 8/12px.** Uygulandı: `--r-1` 8px (kontrol), `--r-2` 12px (kart/panel); stüdyo düğme/alanları `rounded-1`'e geçti; DESIGN §3.4 güncellendi |
| K-A3 | Kontur kalınlığı | ana kontur `--bw-2` 3px | çoğunlukla 2px, vurguda 3px | stüdyo `--bw-2` (3px), host her yerde `--bw-1` (1.5px) | **Karar (2026-12-06): prototip.** Uygulandı: `--bw-2` 2px ana kontur, `--bw-3` 3px vurgu; host `ui.ts` `--bw-1`/`border-line` yerine `--bw-2`/`border-ink`; play giriş alanı ve düğmesi 3px |
| K-A4 | Gölge | `--shadow-stamp` pul/kart; hover `--shadow-lift` yalnız host/stüdyo | birincil düğme ve kartta 3–4px pul gölgesi | stüdyo düğme+kart pul gölgeli; host, play ve menülerde hiç yok | **Karar (2026-12-06): prototip.** Uygulandı: host birincil düğme ve panelleri, stüdyo ⋯ menüsü, play giriş düğmesi (pul) ve alanı (basılı) gölgeli; menü/diyalog zaten gölgeliydi |

## B. Stüdyo

1. **Soru editörü prototipe ve DESIGN §5.4'e uymuyor (en büyük sapma).** Ekranda form yığını var; slayt editörü yok.
   - **2026-12-06 uygulandı (prototip düzeni):** içerik dili sekmesi (eksik dil "· eksik"), büyük soru alanı, görsel/ses kartları (sürükle-bırak ile yükle-seç), tek satır şıklar (renk+şekil+harf pulu, ♪, "✓ Doğru", ✕), sade ayar paneli (pasaj açılır), şeritte `01` + süre/medya satırı, ok tuşları yalnız seçili/üzerine gelinen satırda. **Kalan:** quiz adı yerinde düzenleme, "Önizle", şeritte slayt küçük resmi.
   - Orta alan 16:9 slayt değil; display yerleşimi ve şık kimlikleri (harf + renk + şekil, `components/OptionTile`) kullanılmıyor. Şıklar gri kutularda radyo düğmesi + "Doğru cevap" etiketi + "Çıkar" düğmesi; prototipte koyu harf pulu, satır içi metin, ♪ ve "✓ Doğru" işaret düğmesi var.
   - Her dil alanı alt alta (TR + EN aynı anda, `LocalizedFields`); prototip ve DESIGN'da içerik dili **sekmesi** ("Türkçe | English · eksik").
   - Üst çubuk yok: quiz adı yerinde düzenlenmiyor, kayıt durumu küçük gri "Kaydedildi" metni olarak gövdede, "Önizle" yok; "Oyna/Devam" sekmelerin üstünde.
   - Görsel/ses için sürükle-bırak alanı yok; "Seçilmedi. [Seç]" kutusu var.
   - Soru şeridinde küçük slayt önizlemesi ve ⚠ eksik işareti yok; ↑/↓ okları her kartta görünür.
   - Sağ panel uzun (pasaj ve açıklama her dilde açık); DESIGN "açılır" diyor.
   - **2026-12-12 (kullanıcı kararı, prototipten ayrılır):** sağ panel kaldırıldı; editör tek sütun. Ayarlar tek çerçevede hap düğmelerle (tip, süre, puan, medya, daha fazla) açılan bölmelerde; "Önizle" gerçek display sahnesini gösterir; Çoğalt/Sil dil satırında. 16:9 düzenlenebilir slayt yerine önizleme seçildi. Bkz. DESIGN §5.4.
2. **Kabuk ve marka:** sol menüde Sorla işareti yok, düz mono "Sorla Stüdyo" yazısı var (prototip: halka işareti + Archivo 800). Menüde **Medya** var; DESIGN ve prototipte yalnız Quizler, Temalar, Hesap. Kısayol ipuçları menüde yok (prototip `G Q`, `G T`).
3. **Quiz kütüphanesi:** arama ayrı satırda, "Yeni quiz" sağ üstte tek başına (prototip: ikisi aynı satırda, ikon ve `N` ipucuyla). Kapak yer tutucusu gri `paper-2` + baş harf; DESIGN "tema `primary` düz zemin + baş harf" diyor. Kart sayaçları mono çip değil düz metin.
4. **⋯ menüsü:** artık görünüyor (25850de) ama `<details>`: dışarı tıklayınca kapanmıyor, ok tuşlarıyla gezilmiyor, gölgesi yok. Host'taki `ActionsMenu` (ARIA menü düğmesi) ile aynı bileşene geçmeli. DESIGN'daki "Dışa aktar (JSON)" ve "Sil" öğeleri menüde yok.
5. **Giriş ekranı:** marka yine mono yazı; boş formda "Giriş" düğmesi soluk turuncu (devre dışı opaklığı birincil renkle karışıyor, "bozuk" gibi görünüyor).
6. **Temalar:** galeri temiz ve prototipe yakın; şablon önizlemesi renk örneği, gerçek display bileşeni değil (P5'te bilerek bırakıldı).

## C. Host

1. Görsel dil stüdyodan ayrı bir ürün gibi: ince `--bw-1` çizgi, 2px köşe, pul gölgesi yok, birincil düğme gölgesiz turuncu blok. Prototip HostDesktop koyu zeminde de 2px kontur + 8/12px köşe kullanıyor.
2. Üst çubuk dolu ve tekdüze: sekiz eşit ağırlıklı kutulu düğme (Diğer kumanda, Ekranı aç, Telefonu bağla, Stüdyoya dön, Türkçe, English, Çıkış) + durum çipleri. Birincil eylem ("Soruyu göster") sayfanın içinde kalıyor.
3. "Ekran bağlı değil" çipi sarı kesikli kutu, "Bağlı" düz nokta: iki durum çipi iki farklı stil.
4. Lobi metni "Cevabı aç, atla ve iptal için kısayol yoktur" diyor; `?` haritası ve DESIGN §5.5 bu tuşları listeliyor (bkz. ROADMAP "Faz 4.5 artığı").
5. `features/host/ui.ts` ve `features/studio/ui.ts` iki ayrı düğme/alan/panel sistemi tanımlıyor (yarıçap, kontur, gölge, hover farklı). Tek `components/ui.ts` (ya da düğme/alan bileşenleri) ile ekran yoğunluğu yalnız boyut değişkeni olmalı.

## D. Display (1920×1080, açık giriş lobisi)

**2026-12-06 uygulandı:** lobi prototip DisplayLobby düzeninde (solda adres/PIN/QR, sağda grup paneli; 8'den çok grupta iki sütun); tek etaplı oyunda etap satırları ve üst şeritteki "Etap 1/1" gizli; lobide ikinci büyük logo yok; e2e 1080p/4K'da lobi alt bilgisinin ekranda kaldığını ölçer. Display'de de kontur ve gölge prototipte: `--bw-2` 0.1875rem, `--bw-3` 0.28125rem (1280'de 2/3px ×1.5); şıklar `--r-2` köşeli, `--bw-3` konturlu ve pul gölgeli (kesik köşe `d-clip` kalktı, gölgeyi kesiyordu); soru kutusu, görsel çerçevesi, puan tablosu satırları ve podyum blokları gölgeli. Kalan: D4 mono/Archivo karışımı ve D5 sabit boyutların `--d-*` token'larına geçişi.

1. Lobi 1080p'de dikey taşıyor: grup listesi ve "1 / 1 grup bağlandı" alt kenarda kesiliyor. e2e yalnız QR kartı oranını ölçüyor, sayfa taşmasını ölçmüyor.
2. Yerleşim sola yığılı, sağ yarı boş; "Katılmak için" başlığı yalnız kalıyor, PIN ve QR farklı hizalarda. Prototip DisplayLobby'de PIN ve QR tek pul kartında.
3. Açık girişte etap dili anlamsız: "ETAP 1/1", "TOPLAM 1 ETAP", "Final etabı". Açık giriş tek etaptır; bu satırlar gizlenmeli.
4. Başlıkta mono ("Sorla Demo", "ETAP 1") ile Archivo karışık; DESIGN'da mono yalnız sayı/kod içindir.
5. Kodda ölçek token'ı yerine sabit boyutlar: `text-[2.5rem]`, `text-[6rem]`, `text-[9rem]`, `text-[4rem]`, `text-[3rem]` (`QuestionStage`, `TimerRing`, `StageIntro`, `StartOverlay`). `--d-*` token'ları var ama kullanılmıyor. Kontur yazımı da karışık (`border-[length:var(--bw-2)]` / `border-(length:--bw-2)`).

## E. Play (375×812)

1. Giriş ekranı sade ama marka yok (Sorla işareti/adı yok), düğme ve PIN alanında pul gölgesi yok (prototip PlayJoin: 3px kontur, 12px köşe, 3/5px pul gölgesi).
2. Devre dışı "Devam" stüdyodaki gibi soluk turuncu (B5 ile aynı sorun).

## F. Ortak bileşenler

- Açılır içerik için dört ayrı desen: `<details>` (QuizzesPage, ThemeEditor, AbortConfirm, ShortcutHelp), `components/Dialog`, host `ActionsMenu`, studio `ConfirmInline`. Menü = `ActionsMenu` deseni, onay = `Dialog`, açılır bölüm = `<details>` olarak sabitlenmeli.
- Durum çipleri (AÇIK OYUN, Ekran bağlı değil, Bağlı, kumanda sayısı) için tek `Chip` bileşeni yok.
- Devre dışı düğme stili: `opacity-50` birincil turuncuyu "soluk/bozuk" gösteriyor; DESIGN'da devre dışı için ayrı görünüm tanımlı değil.

## Önerilen sıra

1. A kararları (K-A1…K-A4) → `index.css` token'ları ve DESIGN §3.1/3.4/3.5 güncellenir.
2. Ortak `components/ui` (düğme, alan, panel, çip, menü) → studio ve host `ui.ts` buna bağlanır; host bu adımla stüdyoya yaklaşır.
3. ~~Soru editörünün prototipe göre yeniden düzeni~~ — 2026-12-12 yerine tek sütunlu sade editör + display önizlemesi yapıldı (B.1).
4. Display lobi yerleşimi ve açık giriş etap metinleri; `--d-*` token'larına geçiş; 1080p/4K tam sayfa taşma e2e kontrolü.
5. Kabuk/marka (Sorla işareti, menü öğeleri), kütüphane üst satırı, kapak yer tutucusu, ⋯ menüsünün `ActionsMenu`'ye geçişi.

**Bakılmayan:** display soru/cevap/puan tablosu ekranları (oyun ilerletilmedi), host telefon düzeni, Mürekkep'te stüdyo, gerçek projeksiyon.
