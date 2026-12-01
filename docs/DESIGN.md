# Sorla — Görsel Kimlik ve Tasarım Dokümanı

Sürüm 1.1 · 2026-11-30 · Kapsam: display, host, play, studio · Diller: TR, EN

Bu belge görsel kimliğin tek kaynağıdır. Frontend yalnızca buradaki tokenları ve bileşenleri kullanır; bileşende sabit renk, sabit piksel yazı boyu veya sabit süre yazılmaz. Durum adları `docs/PROJECT_CONTEXT.md` §4.1'deki durum makinesiyle birebirdir (`lobby`, `question_shown`, `answering`, `paused`, `locked`, `revealed`, `scoreboard`, `stage_results`, `finished`, `aborted`); yeni sunucu durumu tanımlanmaz. Bu belgedeki "görünüm adları" (ör. `closing`, `stage`, `offline`) sunucu durumu değil, istemci türetmesidir ve bölüm 5.0 tablosunda PC durumlarına bağlanır. Veri sözleşmesi (alan adları, hata kodları, sınırlar) PC'dedir; çelişkide PC kazanır. Yalnızca şunlar DS otoritesindedir ve PC bunlara uyar: grup şekil/dolgu/renk kimlikleri (bölüm 3.1.4), ses yuvaları (bölüm 7.1), yerleşik yazı tipi anahtarları ve tema → CSS token eşlemesi (bölüm 3.2, 4.2).

Renk değerleri ve kontrast oranları bu belge yazılırken OKLCH'den sRGB'ye çevrilip WCAG 2.x göreli parlaklık formülüyle hesaplandı; yazı tipi kapsamı `@fontsource` 5.3.0 paketlerindeki `unicode-range` bildirimlerinden doğrulandı (bölüm 3.2).

---

## 1. Konsept ve gerekçe

### 1.1 Seçilen metafor: **Pul ve damga** (posta pulu albümü, postane damgası)

Sorla'nın dünyasında her şey bir posta nesnesidir:

| Oyundaki şey | Görsel karşılığı |
|---|---|
| Grup | Bir **pul**: delikli (perfore) kenarlı, kendi rengi, kendi şekli, numarası |
| Yarışma/etap | Bir **albüm sayfası**; grupların pulları sayfaya yapıştırılır |
| Şık (A, B, C, D) | Bir **etiket**: sol kenarında harf pulu olan, köşesi kesik kâğıt şerit |
| Cevap vermek | Pulu şıkka **damgalamak** (kısa, ağır bir "tok") |
| Doğru/yanlış açılışı | Posta **iptal damgası**: dairesel mühür + dalgalı iptal çizgileri |
| Süre | **Damga halkası**; azalan dairesel mühür çizgisi |
| Etap geçişi | Yeni bir **albüm sayfasının** çevrilmesi, iptal çizgili zemin |
| Puan tablosu | **Pul albümü** sıralaması |

Matbaa/dizgi dili de pula eşlik eder: yazı karakterleri dizgi baskısı gibi düz, geniş ve ağır; küçük bilgi etiketleri daktilo/damga mono yazısıyla; gölgeler yumuşak değil, baskı kayması gibi sert ofsettir.

### 1.2 Neden bu metafor (diğerlerine karşı)

- **Yarış pisti/oyun tahtası:** 3–20 grubu "piyon" yapmak yarışmayı oyuna çevirir ama her grupta ayırt edici bir nesne vermez; tahta yerleşimi de ekran oranına bağımlıdır. Elendi.
- **Harita:** etap/grup ilişkisi doğal değil, okuması yoğun. Elendi.
- **Dergi/matbaa tipografisi tek başına:** özgün ama grup kimliği için taşıyıcı nesne yok. Pul metaforunun tipografi katmanı olarak korundu.
- **Pul/etiket sistemi (seçilen):** 
  1. Grup kimliği için doğal ve ölçeklenebilir nesne: pul = renk + şekil + numara. 20 pul bir albüm sayfasına sığar, 3 pul da.
  2. Renk körlüğü dostu: pulun kimliği rengin dışında şekil ve numaradır (bölüm 3.1.4).
  3. Uzaktan okunur: iri düz formlar, sert kontur, sert gölge; spot ışığı/bulanıklık gerekmez.
  4. Hareket ve ses metaforu ile birebir örtüşür: "damga" tek, ağır, anlaşılır bir olay (görsel: 280 ms oturma; ses: kısa alçak "tok").
  5. Okul bağlamına uygun: ödev/karne/damga/etiket dünyası; TV yarışması dünyasından (spot, lacivert-altın, altıgen) bilerek uzak.
  6. Yönetici teması bozmaz: zemin "kâğıt" olduğundan marka rengi yalnızca iki yerde (vurgu ve logo levhası) devreye girer; her kâğıt tonu çalışır.

### 1.3 Ruhu tek cümlede
"Sıcak kâğıt üstünde, mürekkeple basılmış, delikli kenarlı büyük, düz ve okunaklı şeyler; her cevap bir damga."

### 1.4 Dayanak olarak uygulanan skill ilkeleri
- `frontend-design-direction`: amaç/kitle/ton/akılda kalan tek ayrıntı (bölüm 2 ve 1.1), durum tablosu (bölüm 5, her ekran için yükleme/boş/hata/kısmi/başarı/yetki), CSS değişkenleriyle tutarlılık, metin sığma doğrulaması (bölüm 8.6). Tonu "kurumsal SaaS" değil, "canlı etkinlikte kullanılan araç + bir fikri olan baskı dili" seçtik.
- `design-taste-frontend`: sade ve düz metin, tek sistem, eşit sol/sağ kenar (`.wrap` benzeri tek içerik kolonu), görselin altına açıklama yazılmaması, her etkileşimde görünür hover/press yanıtı, kenar boşluklarının eşitliği, yapay "AI gradyanı" yerine düz zemin. Bu skill pazarlama sitesine yönelik olduğundan uygulama ekranlarına şu uyarlamayla alındı: "tek bölüm = tek ekran" kuralı display'de "tek durum = tek ekran" olarak geçerlidir; hero girişi etap/soru girişidir.
- `design-system`: üç katmanlı token (ham → anlamsal → bileşen), tokenların `src/index.css`'te toplanması, 10 boyutlu denetimde kullanılacak "tutarlılık" ölçütleri (bölüm 11 kaçınılacaklar).
- `frontend-a11y` / `accessibility`: WCAG 2.2 AA temel; hedef boyut, odak görünürlüğü, `aria-live` politikası, klavye modeli (bölüm 8).

---

## 2. Tasarım ilkeleri

1. **Uzaktan okunur önce.** Display'de en küçük yazı 40 px (1920 genişlik tabanında, bölüm 8.5). Küçük bilgi büyük bilgiyi hiçbir zaman gölgelemez.
2. **Her durum tek bakışta bellidir.** Aynı anda ekranda tek ana mesaj: soru, süre, sonuç. İkincil bilgi şeritte.
3. **Renk asla tek başına anlam taşımaz.** Grup = renk + şekil + numara; doğru/yanlış = renk + simge + desen + metin; süre = halka + sayı + (son 5 sn) tik işaretleri.
4. **Düz, sert, baskı.** Bulanık gölge, parıltı, gradyan, cam efekti yok. Gölge = sert ofset. Yüzeyler düz.
5. **Tek hareket cümlesi: damga.** Bir şey ya damgalanır (iner, oturur) ya da kâğıt gibi kayar. Başka efekt türü eklenmez.
6. **Sürpriz gizlidir.** Doğru cevap görsel olarak da cevap açılana dek ima edilmez: şıkların doğru/yanlış stil sınıfları DOM'a ancak durum `revealed` olarak çekilince girer (`CLAUDE.md` anti-spoiler kuralı; tasarım karşılığı).
7. **Tema = token.** Yönetici yalnızca altı renk anahtarını (`background`, `surface`, `text`, `primary`, `on_primary`, `accent`), yazı tipi anahtarını ve tema varlıklarını değiştirir; kontrast eşikleri sağlanmazsa sunucu kaydı 400 `theme_contrast_too_low` ile reddeder (otomatik düzeltme yok; bölüm 4.3).
8. **Metin uzunluğu sorun değildir.** Türkçe genelde İngilizceden %25–40 uzundur; yerleşimler kutuya göre sığdırır, kutu metne göre büyümez (bölüm 8.6).
9. **Sunucu saati gerçektir.** Geri sayım bir son-an (deadline) zaman damgasından çizilir; tasarım "yaklaşık" olduğunu asla saklamaz: senkron kayması görünürse süre halkası "?" yerine kalan süreyi sunucuya göre düzeltir (animasyonsuz, sıçrayarak).
10. **Her ekranın bir dili var:** display = ilan afişi, host = kumanda masası, play = kupon/cevap kartı, studio = dizgi masası. Aynı token, farklı yoğunluk.

---

## 3. Token sistemi

Tüm tokenlar `frontend/src/index.css` içinde yaşar (`:root`, `[data-theme]`, `[data-screen]`). Tailwind v4 `@theme` bloğu aynı değişkenlere eşlenir. Üç katman: **ham (`--ref-*`)** → **anlamsal (`--c-*`, `--t-*`, `--s-*`…)** → **bileşen (`--btn-*` vb.)**. Bileşenler yalnızca anlamsal ve bileşen tokenı kullanır.

### 3.1 Renk

İki tema: **Kâğıt** (açık; `data-theme="paper"`) ve **Mürekkep** (koyu; `data-theme="ink"`). Varsayılanlar: display = Kâğıt (aydınlık sınıfta projeksiyon ışığı koyu zemini yıkar; mürekkep-kâğıt kontrastı en güvenlisi), host = Mürekkep (loş salonda göz yormaz), play = sistem tercihi, studio = sistem tercihi. Özel temada tek palet vardır; `data-theme` seçimi bölüm 4.2'dedir.

Tüm değerler OKLCH + hesaplanan sRGB karşılığıdır (sRGB'ye gamut kırpmasıyla dönüştürüldü).

#### 3.1.1 Çekirdek (yönetici DEĞİŞTİREMEZ: yapı ve anlamsal renkler)

| Token | Kâğıt | Mürekkep | Kullanım |
|---|---|---|---|
| `--c-paper` | `oklch(0.955 0.018 85)` `#F6EFE3` | `oklch(0.19 0.012 70)` `#17130E` | sayfa zemini |
| `--c-paper-2` | `oklch(0.92 0.022 85)` `#EBE4D4` | `oklch(0.25 0.014 70)` `#26211A` | yüzey (kart, etiket, pul zemini) |
| `--c-ink` | `oklch(0.20 0.012 70)` `#1A1510` | `oklch(0.94 0.015 85)` `#F0EBE0` | ana metin, kontur |
| `--c-ink-muted` | `oklch(0.45 0.02 75)` `#5C5449` | `oklch(0.76 0.02 80)` `#B8B0A3` | ikincil metin |
| `--c-line` | `oklch(0.78 0.02 85)` `#BDB7A9` | `oklch(0.38 0.015 70)` `#48413A` | ince çizgi, perforasyon |
| `--c-ok` | `oklch(0.50 0.13 155)` `#007742` | `oklch(0.80 0.15 155)` `#61DA92` | doğru |
| `--c-bad` | `oklch(0.44 0.17 25)` `#9B0F1B` | `oklch(0.68 0.17 25)` `#EF6661` | yanlış |
| `--c-warn` | `oklch(0.52 0.12 80)` `#896100` | `oklch(0.80 0.15 85)` `#EAB532` | son 5 saniye, uyarı |
| `--c-focus` | `oklch(0.50 0.15 250)` `#0065B0` | `oklch(0.78 0.12 240)` `#69C1FC` | odak halkası |

Hesaplanan kontrastlar (WCAG):

| Çift | Kâğıt | Mürekkep |
|---|---|---|
| ink / paper | 15.86 : 1 | 15.55 : 1 |
| ink-muted / paper | 6.52 : 1 | 8.61 : 1 |
| ok / paper | 4.94 : 1 | 9.79 : 1 |
| bad / paper | 7.42 : 1 | 5.94 : 1 |
| warn / paper | 4.87 : 1 | 9.82 : 1 |
| focus / paper | 5.27 : 1 | 9.36 : 1 |

Doğru ve yanlış renkleri aynı parlaklık bandında olduğundan ayrımı **renk taşımaz**: doğru = dolu zemin + onay işareti (✓) + kalın kontur + "DOĞRU" damgası; yanlış = çapraz çizgi deseni + (✕) + ince kesikli kontur + soluk metin. (Bölüm 5.1.5)

#### 3.1.2 Marka (yönetici DEĞİŞTİREBİLİR: tema anahtarları `primary`, `on_primary`, `accent`)

| Token | Tema anahtarı | Kâğıt varsayılan | Mürekkep varsayılan |
|---|---|---|---|
| `--c-accent` | `primary` | `oklch(0.55 0.19 38)` `#C33C00` ("mühür turuncusu") | `oklch(0.72 0.17 45)` `#F97C3D` |
| `--c-on-accent` | `on_primary` | `#F6EFE3` (Kâğıt `paper`) | `#17130E` (Mürekkep `paper`) |
| `--c-accent-2` | `accent` | `#C33C00` (varsayılanda `primary` ile aynı) | `#F97C3D` (aynı) |

`--c-accent / paper` = 4.63 : 1 (Kâğıt), 7.02 : 1 (Mürekkep). `primary` (`--c-accent`): birincil buton dolgusu, odaklanmış seçim işareti, damga halkasının dolu kısmı. `accent` (`--c-accent-2`): etap numarası, logo levhası kenarı, "yeni belirdi" konturu (bölüm 6). İkisi de metin gövdesi ve zemin değildir. Altı tema anahtarının tümü zorunludur (PC §3.4); yerleşik temalar yukarıdaki varsayılanları kullanır.

Varsayılan vurgu bilerek lacivert/altın/mor değildir; "mühür turuncusu" kâğıt zeminle sıcak uyumlu ve projeksiyonda kırmızıya göre daha az yıkanır.

#### 3.1.3 Zemin tonu (studio hazır şablonları; kayıtta yalnızca hex)

Tema `background` ve `surface` değerlerini hex olarak saklar (PC §3.4); "ton" kavramı yalnızca studio kolaylığıdır. Hazır bir ton seçilince studio OKLCH'den hex üretip iki alanı doldurur (`background` L 0.955, `surface` L 0.92; Mürekkep karşılığı aynı hue ile L 0.19 / 0.25) ve ton adı saklanmaz. Hazır tonlar: Krem (85°, c 0.018, varsayılan), Beyaz-gri (95°, c 0.004), Nane (165°, c 0.02), Gök (230°, c 0.02), Pembe (15°, c 0.02), Gri-kâğıt (70°, c 0.008). Özel hex serbesttir; kontrast kuralları bölüm 4.3'tedir.

#### 3.1.4 Grup renkleri ve şekilleri: 20'ye ölçeklenen üretim kuralı

Bir grubun kimliği üç bağımsız ipucudur: **şekil**, **numara**, **renk**. Renk üçüncü ve yedek ipucudur; her ekranda şekil ve numara da gösterilir (öncelik: numara > şekil > renk; grup adı hepsinin yanındadır).

**Şekil kümesi (10 temel şekil × 2 dolgu = 20 kimlik):**

| i (0 tabanlı) | Şekil | Anahtar (`Team.shape`) | Ad (TR / EN) |
|---|---|---|---|
| 0 | ● | `circle` | daire / circle |
| 1 | ■ | `square` | kare / square |
| 2 | ▲ | `triangle` | üçgen / triangle |
| 3 | ◆ | `diamond` | elmas / diamond |
| 4 | ✚ | `plus` | artı / plus |
| 5 | ★ | `star` | yıldız / star |
| 6 | ▼ | `triangle_down` | ters üçgen / down triangle |
| 7 | ✖ | `cross` | çarpı / cross |
| 8 | ⬟ | `pentagon` | beşgen / pentagon |
| 9 | ◗ | `half_disc` | yarım daire / half disc |

Dolgu anahtarı (`Team.fill`): `solid` (dolu) | `ring` (halka).

- **Kimlik üçlüsü** = renk anahtarı `Team.color` (`team-1` … `team-20`) + şekil `Team.shape` (yukarıdaki 10 anahtar) + dolgu `Team.fill`. Bu anahtar kümeleri DS otoritesidir; PC'nin CHECK listeleri bunlara göre tutulur. Serbest hex yoktur.
- **Varsayılan eşleme** (studio yeni gruba sıradaki boş kimliği verir; i = 0 tabanlı kimlik sırası): renk `team-(i+1)`, şekil = `i mod 10`, dolgu = `i < 10 ? solid : ring`. Studio kimlik seçicisi renk ve şekil+dolguyu ayrı ayrı seçtirebilir; aynı yarışmada çift tekrar kuralı PC §3.6'dadır.
- **Grup numarası** renk veya şekil sırasından değil `StageTeam.position` değerinden gelir (etap içi sıra, 1…20); aynı grup başka etapta başka numara alabilir. Şekil + renk kimliği etaplar arası sabittir.
- `ring` = aynı şeklin içi pul zemini rengiyle oyulmuş hali; kontur kalınlığı şeklin %22'si.
- Şekiller 24×24 viewBox üstünde tasarlanır, SVG `<symbol>` olarak tek sprite'ta tutulur (`#shape-0 … #shape-9`).
- Şekil sembolleri yönetici tarafından değiştirilemez (tutarlılık ve erişilebilirlik güvencesi).

**Renk üretimi (OKLCH):**

```
hueAralığı = 335° → 285° (saat yönünde; 285°–335° mor/lavanta bandı atlanır, 310°'lik dilim)
x(i)       = (i × 0.6180339887 × 310) mod 310          // altın oran: her ön ek (3, 5, 8, 12 grup) eşit dağılır
h(i)       = (x(i) + 335) mod 360
L_açık(i)  = i çift ? 0.58 : 0.46     // i 0 tabanlı; çift/tek ardışık gruplar parlaklıkla da ayrılır
L_koyu(i)  = i çift ? 0.78 : 0.66
C          = 0.15 (gamut dışında kalırsa C düşürülür)
```

Neden: altın oran adımı, kaç grup olursa olsun komşu hue'ların birbirinden uzak durmasını sağlar; parlaklık dönüşümlü olduğundan benzer hue'lu iki grup (ör. 4. ve 9.) parlaklıkla da ayrışır; mor bandı atlamak kâğıt zeminle uyumsuz ve marka vurgusuyla karışan tonlardan kaçınır. Tüm değerler 3:1 (WCAG 1.4.11 grafik nesne) eşiğini hem `paper` hem `paper-2` üstünde geçer (en düşük 3.22 : 1).

Önceden hesaplanmış 20 grup (açık = Kâğıt teması, koyu = Mürekkep teması):

| # (`team-N`) | h | Açık `oklch(L C h)` | Açık hex | Koyu hex | Şekil (dolgu) |
|---|---|---|---|---|---|
| 1 | 335 | 0.58 0.15 335 | `#AE539D` | `#F190DD` | ● |
| 2 | 167 | 0.46 0.15 167 | `#02684C` | `#00AC80` | ■ |
| 3 | 48 | 0.58 0.15 48 | `#BE5913` | `#FF9A63` | ▲ |
| 4 | 240 | 0.46 0.15 240 | `#035E8C` | `#039CE4` | ◆ |
| 5 | 121 | 0.58 0.15 121 | `#6E8600` | `#A9C64D` | ✚ |
| 6 | 3 | 0.46 0.15 3 | `#962750` | `#DB6689` | ★ |
| 7 | 195 | 0.58 0.15 195 | `#068C8C` | `#0DD1D1` | ▼ |
| 8 | 76 | 0.46 0.15 76 | `#764F01` | `#C28403` | ✖ |
| 9 | 268 | 0.58 0.15 268 | `#5473D2` | `#99B5FE` | ⬟ |
| 10 | 149 | 0.46 0.15 149 | `#026B2C` | `#40AB5D` | ◗ |
| 11 | 31 | 0.58 0.15 31 | `#C3513F` | `#FE9785` | ● halka |
| 12 | 222 | 0.46 0.15 222 | `#05627A` | `#03A2C8` | ■ halka |
| 13 | 104 | 0.58 0.15 104 | `#877D02` | `#C8BB32` | ▲ halka |
| 14 | 346 | 0.46 0.15 346 | `#8E2B6A` | `#D168A6` | ◆ halka |
| 15 | 177 | 0.58 0.15 177 | `#088E79` | `#04D5B6` | ✚ halka |
| 16 | 59 | 0.46 0.15 59 | `#834602` | `#D47717` | ★ halka |
| 17 | 250 | 0.58 0.15 250 | `#217DCF` | `#7DBDFF` | ▼ halka |
| 18 | 132 | 0.46 0.15 132 | `#3B6600` | `#6EA439` | ✖ halka |
| 19 | 14 | 0.58 0.15 14 | `#C24D5F` | `#FF939F` | ⬟ halka |
| 20 | 205 | 0.46 0.15 205 | `#02646D` | `#06A5B3` | ◗ halka |

Yazılım üretim kuralını kullanır (tablo çıktı örneğidir, kaynak değildir): `Team.color = team-N` anahtarı `groupTokens(N − 1, tema)` saf fonksiyonuna gider ve CSS'te `data-g="N-1"` olarak yazılır. Eşleme: `--g-h` ← tablodaki h; `--g-l` ← çift/tek parite için `--g-l-even` / `--g-l-odd`; `--g-c` = 0.15; `--g-color` = `oklch(var(--g-l) var(--g-c) var(--g-h))`; `--g-on` aşağıdaki kural. Açık/koyu set seçimi: tema `background` göreli parlaklığı ≥ 0.4 ise Kâğıt değerleri, değilse Mürekkep değerleri (bölüm 4.2). Grup renkleri temadan gelmez (PC §3.6); 3 : 1 garantisi yerleşik zeminlerde geçerlidir, özel `background`/`surface` için studio uyarır (K7, bölüm 4.3). Birim testi: ilk 20 çıktının bu tabloyla eşleştiğini ve yerleşik zeminlerde her renk için kontrast ≥ 3 olduğunu doğrular.

`--g-on` (pul içindeki numara/metin rengi): `paper` ve `ink` arasından daha yüksek kontrastlı olan; yazı pulun içinde her zaman en az 4.5 : 1 verir (yoksa pulun içi `paper-2` ve renk yalnızca çerçeve olur).

**Serbest grup rengi yoktur.** PC `Team.color` yalnızca `team-1…team-20` anahtarlarını kabul eder. Yönetici renk yerine **kimlik** seçer (renk anahtarı + şekil + dolgu); 3 : 1 ve renk körlüğü güvencesini palet verir, ayrıca ΔE denetimi gerekmez.

**Renk körlüğü doğrulaması:** Playwright görsel testinde 20 grubun pulları protanopi, deuteranopi, tritanopi ve gri tonlama filtresiyle çizilir; her pulun şekli/numarası ayırt edilebilir olmalı (şekil+numara testi, renk testi değil).

**Pul (grup rozeti) geometrisi:**
- Kare, `aspect-ratio: 1`; kenar boyunca delikler: delik yarıçapı `--perf-r: 0.1875em` (= boyuta bağlı), aralık `--perf-pitch: 0.625em`; CSS maskesiyle:
  ```css
  .stamp{
    --perf-r: .1875em; --perf-pitch: .625em;
    background: var(--g-color);
    color: var(--g-on);
    -webkit-mask:
      radial-gradient(circle at 50% 0,   #0000 var(--perf-r), #000 calc(var(--perf-r) + .5px)) top    / var(--perf-pitch) 51% repeat-x,
      radial-gradient(circle at 50% 100%,#0000 var(--perf-r), #000 calc(var(--perf-r) + .5px)) bottom / var(--perf-pitch) 51% repeat-x,
      radial-gradient(circle at 0 50%,   #0000 var(--perf-r), #000 calc(var(--perf-r) + .5px)) left   / 51% var(--perf-pitch) repeat-y,
      radial-gradient(circle at 100% 50%,#0000 var(--perf-r), #000 calc(var(--perf-r) + .5px)) right  / 51% var(--perf-pitch) repeat-y;
    -webkit-mask-composite: source-in; mask-composite: intersect;
  }
  ```
  (Üretimde `mask-*` ön eksiz kullanılır; `-webkit-` yalnızca eski WebKit için.)
- İç: şekil sembolü (pulun %46'sı) + numara (sağ alt köşe, mono, `--t-stamp-no`). Gölge: `--shadow-stamp`.

### 3.2 Tipografi

Yazı tipleri (ikisi de **SIL OFL 1.1**, kendi sunucumuzdan sunulur; okul ağı Google Fonts'a erişemeyebilir):

| Rol | Yazı tipi | Paket | Eksen / ağırlık |
|---|---|---|---|
| Ana (başlık, gövde, düğme) | **Archivo** (değişken) | `@fontsource-variable/archivo` 5.3.0, `wdth.css` içe aktarımı | `wght` 100–900, `wdth` 62–125 |
| Damga/etiket/sayaç (mono) | **IBM Plex Mono** | `@fontsource/ibm-plex-mono` 5.3.0, ağırlıklar 400 ve 600 | 400, 600 |

**Türkçe karakter doğrulaması:** Her iki paketin `latin` ve `latin-ext` alt kümeleri yüklenir. İndirilen paketlerdeki CSS'te `latin-ext` `unicode-range` değeri `U+0100-02BA…` ile başlar; bu aralık **Ğ ğ (U+011E/011F), İ (U+0130), Ş ş (U+015E/015F)** karakterlerini kapsar; **ı (U+0131), Ç ç, Ö ö, Ü ü** `latin` alt kümesinin aralığındadır (`U+0000-00FF, U+0131, …`). Yani her iki alt küme birlikte yüklendiğinde 29 harflik Türkçe alfabe (büyük/küçük) tam kapsanır. **Uygulama zorunlulukları:**
- `font-display: swap` değil **`block` 100 ms** (afişte yazı tipi değişimi sıçraması istemiyoruz) ve `latin-ext` mutlaka önyüklenir (`<link rel="preload">`), alt küme düşerse İ/Ş görünmez olur.
- `<html lang>` doğru yazılır (`tr`/`en`); CSS `text-transform: uppercase` Türkçede `i → İ` dönüşümünü ancak `lang="tr"` ile yapar. JS'te büyütme `toLocaleUpperCase(locale)` ile.
- Test: Playwright metin `"ĞÜŞİÖÇ ğüşıöç İ ı I i"` kesitini render edip yedek (fallback) yazı tipine düşmediğini `document.fonts.check` ile doğrular.

Neden Archivo: genişlik ekseni (`wdth`) Türkçe uzun metni **harfi küçültmeden daraltmaya** izin verir (bölüm 8.6); geniş + ağır ayarında dizgi/afiş duygusu; mono ile birlikte "baskı + daktilo" ikilisi.

**Yerleşik yazı tipi anahtarları (`Theme.font_family`; PC §3.4 bu listeyi DS'den alır):**

| Anahtar | Anlamı | Notlar |
|---|---|---|
| `system` (PC varsayılanı) | Sorla yerleşik ikilisi: Archivo Variable + IBM Plex Mono | `@fontsource` ile kendi sunucumuzdan; Türkçe kapsamı doğrulanmış; `wdth` ekseni var |
| `system_ui` | Platform yazı tipi yığını (`system-ui, sans-serif`); mono rolü yine IBM Plex Mono | Türkçe kapsamı işletim sistemine bağlı; `wdth` ekseni yok |
| `custom` | Yönetici yüklemesi: `font_regular` (zorunlu), `font_bold` | her dosya ≤ 2 MiB (PC §9.6); `wdth` ekseni yok; mono rolü Plex Mono kalır |

- Rol eşlemesi: `--f-sans` ← seçilen aile; `--f-mono` her zaman IBM Plex Mono. `custom`'da `font_regular` normal, `font_bold` kalın ağırlıkta tanımlanır; yalnız normal varsa kalın metin de onunla çizilir.
- `wdth` olmayan ailelerde `FitText` yalnız boyut kademelerini kullanır; **3.75 rem tabanı** değişmez.
- `custom` yazı tipi için studio `"ĞÜŞİÖÇ ğüşıöç İ ı"` kesit testini çizer; eksik glifte kayıt engellenmez, yedek yazı tipine düşme uyarısı verilir.

**Yazı rolleri:**

| Token | Aile | Ağırlık | `wdth` | Satır yüksekliği | Kullanım |
|---|---|---|---|---|---|
| `--f-display` | Archivo | 800 | 118 | 1.02 | büyük başlık, soru, etap adı |
| `--f-text` | Archivo | 500 | 100 | 1.35 | gövde, şık metni |
| `--f-text-strong` | Archivo | 700 | 100 | 1.25 | etiket, buton |
| `--f-cond` | Archivo | 600 | 78 | 1.15 | sığdırma (uzun soru/şık) |
| `--f-mono` | IBM Plex Mono | 600 | — | 1.2 | sayaç, numara, kısayol, damga yazısı; `font-variant-numeric: tabular-nums` |

Varyasyon ayarları CSS'te: `font-variation-settings: "wdth" 118` yerine `font-stretch: 118%`.

**Ölçek: iki bağımsız kök**

1. **Uygulama ekranları (host, play, studio):** `html { font-size: 100% }` (16 px); aralık ölçeği (oran 1.2, yuvarlatılmış):

| Token | rem | px | Kullanım |
|---|---|---|---|
| `--t-xs` | 0.75 | 12 | yalnız studio ve host yoğun veri (en az) |
| `--t-sm` | 0.875 | 14 | ikincil, host tablo |
| `--t-md` | 1 | 16 | gövde (play için 17 → `--t-md-play` 1.0625) |
| `--t-lg` | 1.25 | 20 | alt başlık, play şık metni |
| `--t-xl` | 1.5 | 24 | bölüm başlığı |
| `--t-2xl` | 2 | 32 | ekran başlığı |
| `--t-3xl` | 2.75 | 44 | play sayaç/sonuç |

2. **Display (projeksiyon):** kök `html[data-screen="display"] { font-size: calc(100vw / 120); }` → 1920 px genişlikte **16 px**, 1280'de 10.67 px, 3840'ta 32 px (her çözünürlükte oran aynı). Aşağıdaki değerler 1920×1080 tabanındadır:

| Token | rem | px @1920 | Kullanım | Alt sınır (asla küçülmez) |
|---|---|---|---|---|
| `--d-hero` | 14 | 224 | geri sayım sayısı, "DOĞRU" | 12 rem |
| `--d-title` | 7 | 112 | etap adı, final | 6 rem |
| `--d-question` | 5.5 → 3.75 | 88 → 60 | soru metni (uzunluğa göre kademe) | 3.75 rem |
| `--d-option` | 3.75 | 60 | şık metni | 3.5 rem (yalnız 90+ karakterde) |
| `--d-score` | 3.75 | 60 | puan, grup adı (tablo) | 3.5 rem |
| `--d-meta` | 2.5 | 40 | ikincil: etiket, kalan grup, ipuçları | 2.5 rem (**mutlak taban**) |

Bu tabloda "mutlak taban" 40 px'tir; display'de 40 px altında hiçbir yazı yoktur (bölüm 8.5).

Genel tipografi kuralları: gövdede `text-wrap: pretty`, başlıklarda `text-wrap: balance`; satır uzunluğu play'de en çok 38 ch, studio'da en çok 72 ch; `hyphens: manual` (Türkçe otomatik tireleme güvenilmez), uzun sözcük `overflow-wrap: anywhere` ile kırılır; sayılar her yerde `tabular-nums`.

### 3.3 Boşluk

4 px tabanlı. Uygulama ekranları için:

`--s-0: 0 · --s-1: 4px · --s-2: 8px · --s-3: 12px · --s-4: 16px · --s-5: 24px · --s-6: 32px · --s-7: 48px · --s-8: 64px · --s-9: 96px`

Display'de aynı adlar `rem` ile tanımlanır (kök 1920'de 16 px olduğundan sayılar aynıdır, ölçek viewport'la büyür). Display **güvenli alan**: yatay `--safe-x: 5rem` (80 px, %4.2), dikey `--safe-y: 3.5rem` (56 px). Projeksiyonun kenarları kesilebilir; kritik içerik bu çerçevenin dışına çıkmaz.

### 3.4 Yarıçap

Pul metaforu köşeli bir dünyadır:

| Token | Değer | Kullanım |
|---|---|---|
| `--r-0` | 0 | pul, etiket, kart, display her şey |
| `--r-1` | 2px | giriş alanı, host/studio buton |
| `--r-2` | 6px | play ana düğmeler (başparmak dostu yumuşak köşe) |
| `--r-pill` | 999px | yalnız durum çipi |

Etiketin kesik köşesi: `clip-path: polygon(0 0, calc(100% - 1.25rem) 0, 100% 1.25rem, 100% 100%, 0 100%)` (sağ üst kesik). Yönetici yarıçapı değiştiremez.

### 3.5 Gölge ve kontur

Yumuşak gölge yok. Sert ofset ("baskı kayması"):

| Token | Değer | Kullanım |
|---|---|---|
| `--shadow-stamp` | `0.25rem 0.25rem 0 0 var(--c-ink)` | pul, etiket, kart (display: 0.375rem) |
| `--shadow-press` | `0.0625rem 0.0625rem 0 0 var(--c-ink)` | basılı düğme |
| `--shadow-lift` | `0.375rem 0.375rem 0 0 var(--c-ink)` | hover (yalnız host/studio) |
| `--bw-1` | 1.5px (display 0.125rem) | ince kontur |
| `--bw-2` | 3px (display 0.25rem) | ana kontur, pul çerçevesi |
| `--bw-3` | 6px (display 0.5rem) | seçili/doğru şık, odak çifti |

### 3.6 Hareket

| Token | Değer | Kullanım |
|---|---|---|
| `--dur-instant` | 80ms | basma geri bildirimi |
| `--dur-fast` | 140ms | hover, odak, çip |
| `--dur-base` | 220ms | beliren/kaybolan öğe, panel |
| `--dur-stamp` | 280ms | damga oturması |
| `--dur-slow` | 420ms | durum geçişi (soru girişi, kaydırma) |
| `--dur-board` | 700ms | puan tablosu sıra değişimi |
| `--dur-stage` | 1100ms | etap geçişi sayfa çevirme |
| `--dur-final` | 2400ms | final damga serisi (toplam) |
| `--ease-out` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | giriş, genel |
| `--ease-in-out` | `cubic-bezier(0.6, 0, 0.2, 1)` | konum değişimi |
| `--ease-thud` | `cubic-bezier(0.5, 0, 0.15, 1)` | damga (hızlı iner, oturur) |
| `--ease-linear` | `linear` | yalnız süre halkası |

Hız sınırı: aynı anda en çok 3 öğe hareket eder; bölüm 6.

### 3.7 Katman (z), düzen ve diğer tokenlar

`--z-base: 0; --z-sticky: 10; --z-overlay: 100; --z-toast: 200; --z-lock: 300` (bağlantı koptu katmanı). Display ızgarası: 12 sütun, aralık `--s-5` (24 px). Play: tek sütun, kenar boşluğu 16 px (`env(safe-area-inset-*)` eklenir). Host: iki bölge (sol 8 sütun akış, sağ 4 sütun grup durumu). Kırılımlar: `--bp-play: 480px`, `--bp-host: 1024px`, `--bp-studio: 1280px`.

### 3.8 CSS değişken iskeleti (`src/index.css`)

```css
@layer tokens {
  :root, [data-theme="paper"] {
    color-scheme: light;
    --ref-paper-h: 85; --ref-paper-c: 0.018;
    --c-paper:   oklch(0.955 var(--ref-paper-c) var(--ref-paper-h));
    --c-paper-2: oklch(0.92  calc(var(--ref-paper-c) + 0.004) var(--ref-paper-h));
    --c-ink:     oklch(0.20 0.012 70);
    --c-ink-muted: oklch(0.45 0.02 75);
    --c-line:    oklch(0.78 0.02 85);
    --c-accent:  oklch(0.55 0.19 38);   /* tema: primary */
    --c-on-accent: oklch(0.955 0.018 85); /* tema: on_primary */
    --c-accent-2: var(--c-accent);       /* tema: accent */
    --c-ok: oklch(0.50 0.13 155); --c-bad: oklch(0.44 0.17 25);
    --c-warn: oklch(0.52 0.12 80); --c-focus: oklch(0.50 0.15 250);
    --g-l-even: 0.58; --g-l-odd: 0.46; --g-c: 0.15;
  }
  [data-theme="ink"] {
    color-scheme: dark;
    --c-paper:   oklch(0.19 var(--ref-paper-c) var(--ref-paper-h));
    --c-paper-2: oklch(0.25 calc(var(--ref-paper-c) + 0.002) var(--ref-paper-h));
    --c-ink: oklch(0.94 0.015 85); --c-ink-muted: oklch(0.76 0.02 80);
    --c-line: oklch(0.38 0.015 70);
    --c-accent: oklch(0.72 0.17 45); --c-on-accent: oklch(0.19 0.012 70); --c-accent-2: var(--c-accent);
    --c-ok: oklch(0.80 0.15 155); --c-bad: oklch(0.68 0.17 25);
    --c-warn: oklch(0.80 0.15 85); --c-focus: oklch(0.78 0.12 240);
    --g-l-even: 0.78; --g-l-odd: 0.66;
  }
  /* grup i: <el data-g="i"> ; --g-h sunucudan/üreticiden gelir */
  [data-g] { --g-color: oklch(var(--g-l) var(--g-c) var(--g-h)); }
  [data-g][data-g-parity="even"] { --g-l: var(--g-l-even); }
  [data-g][data-g-parity="odd"]  { --g-l: var(--g-l-odd); }

  :root {
    --f-sans: "Archivo Variable", "Archivo", system-ui, sans-serif;
    --f-mono: "IBM Plex Mono", ui-monospace, monospace;
    --s-1: 4px; --s-2: 8px; --s-3: 12px; --s-4: 16px; --s-5: 24px; --s-6: 32px; --s-7: 48px; --s-8: 64px; --s-9: 96px;
    --r-0: 0; --r-1: 2px; --r-2: 6px; --r-pill: 999px;
    --bw-1: 1.5px; --bw-2: 3px; --bw-3: 6px;
    --shadow-stamp: 4px 4px 0 0 var(--c-ink);
    --shadow-press: 1px 1px 0 0 var(--c-ink);
    --shadow-lift:  6px 6px 0 0 var(--c-ink);
    --dur-instant: 80ms; --dur-fast: 140ms; --dur-base: 220ms; --dur-stamp: 280ms;
    --dur-slow: 420ms; --dur-board: 700ms; --dur-stage: 1100ms; --dur-final: 2400ms;
    --ease-out: cubic-bezier(.2,.8,.2,1); --ease-in-out: cubic-bezier(.6,0,.2,1);
    --ease-thud: cubic-bezier(.5,0,.15,1); --ease-linear: linear;
  }
  html[data-screen="display"] {
    font-size: calc(100vw / 120);
    --s-1: .25rem; --s-2: .5rem; --s-3: .75rem; --s-4: 1rem; --s-5: 1.5rem; --s-6: 2rem; --s-7: 3rem; --s-8: 4rem; --s-9: 6rem;
    --bw-1: .125rem; --bw-2: .25rem; --bw-3: .5rem;
    --shadow-stamp: .375rem .375rem 0 0 var(--c-ink);
    --safe-x: 5rem; --safe-y: 3.5rem;
  }
}
@media (prefers-reduced-motion: reduce) {
  :root { --dur-stamp: 0ms; --dur-slow: 0ms; --dur-board: 0ms; --dur-stage: 0ms; --dur-final: 0ms; }
}
```

Tailwind v4 eşlemesi (`@theme inline { --color-paper: var(--c-paper); --color-ink: var(--c-ink); --color-accent: var(--c-accent); … --font-sans: var(--f-sans); --radius-1: var(--r-1); … }`). Bileşende `bg-[#…]` yasaktır.

---

## 4. Tema sistemi

### 4.1 Yönetici ne değiştirebilir, ne değiştiremez

Tema, yarışmalardan bağımsız ve yeniden kullanılabilir bir `Theme` kaydıdır (PC §3.4); yarışma `theme_id` ile bir tema seçer, NULL ise yerleşik Sorla teması (bu belge) geçerlidir. "Değiştirebilir" sütunu PC'deki alanlarla sınırlıdır.

| Değiştirebilir (whitelist) | Aralık / seçenek | Etki |
|---|---|---|
| Altı renk: `background`, `surface`, `text`, `primary`, `on_primary`, `accent` | `#RRGGBB`; kontrast eşikleri bölüm 4.3 | zemin, yüzey, metin, düğme, vurgu |
| Yazı tipi anahtarı (`font_family`) | `system`, `system_ui`, `custom` (+ `font_regular`, `font_bold`) | ana yazı ailesi (bölüm 3.2) |
| Logo (`logo`) | PNG/JPEG/WebP ≤ 5 MiB; tek logo; SVG reddedilir (415) | logo levhası (bölüm 9.4) |
| Arka plan görseli (`background_image`) | görsel ≤ 5 MiB | yalnız display lobi/etap girişi ve final zemini (bölüm 5.1.1) |
| Ses yuvaları (`sound_<yuva>`, 13 yuva) | MP3/OGG/WAV/M4A ≤ 10 MiB | bölüm 7 |
| Grup kimliği (grup başına renk anahtarı + şekil + dolgu) | `team-1…team-20`, 10 şekil, `solid`/`ring` | pul; serbest renk yok (bölüm 3.1.4) |

**İleride (PC'de karşılığı yok; ilk sürümde YOK):** display varsayılan temasını Kâğıt/Mürekkep seçme (yerleşik temada display Kâğıt'tır; özel temada tek palet vardır), "büyük" görünüm yoğunluğu (+%12), beklenen grup sayısı, görüntü genişliği / en uzak izleyici mesafesi alanları, Sorla wordmark'ını gizleme, etap/soru başına ek süre ayarı (host `add_time` vardır, PC §4.3) ve logo varyantları (açık/koyu/tek renkli).

| Sabit (değiştirilemez) | Neden |
|---|---|
| Yazı rolleri, ağırlık ölçeği ve mono yazı tipi (IBM Plex Mono) | ölçü garantisi (ana aile `font_family` ile seçilir) |
| Şekil seti ve numaralandırma | renk körlüğü güvencesi |
| Doğru/yanlış/uyarı renkleri ve simgeleri | anlam tutarlılığı |
| Yarıçap, gölge, kontur kalınlığı | görsel dil |
| Hareket süreleri/eğrileri | okunurluk |
| Boşluk, ızgara, güvenli alan | taşma güvencesi |
| Odak halkası rengi ve kalınlığı | erişilebilirlik |
| Yerleşim ve bileşen yapısı | frontend sözleşmesi |

### 4.2 Veri modeli ve token eşlemesi

Tema belgesi PC §3.4'teki `Theme` ve `ThemeAsset` kayıtlarıdır: `colors` (altı hex), `font_family`, varlıklar. **Sunucu yalnızca doğrular** (bölüm 4.3); türetme ve token yazımı istemcidedir ve aynı CSS kuralıyla her ekranda aynı sonucu verir. İstemci durum yanıtındaki `theme` nesnesini (`{colors, font_family, assets: {<kind>: url}}`) alır ve aşağıdaki değişkenleri `<style id="theme-overrides">` içinde `:root` altında yazar.

| Tema anahtarı | CSS değişkeni | Rol |
|---|---|---|
| `background` | `--c-paper` | sayfa zemini |
| `surface` | `--c-paper-2` | kart, etiket, pul zemini |
| `text` | `--c-ink` | ana metin, kontur, sert gölge |
| `primary` | `--c-accent` | birincil düğme, süre halkasının dolu kısmı, seçim işareti |
| `on_primary` | `--c-on-accent` | birincil düğme yazısı |
| `accent` | `--c-accent-2` | etap numarası, logo levhası kenarı, "yeni belirdi" konturu |

- **Türetmeler (istemci, CSS):** özel temada `--c-ink-muted: color-mix(in oklab, var(--c-ink) 70%, var(--c-paper))` ve `--c-line: color-mix(in oklab, var(--c-ink) 25%, var(--c-paper))`. Yerleşik temalar bölüm 3.1.1 değerlerini aynen kullanır.
- **Sabit anlamsal renkler:** `--c-ok/--c-bad/--c-warn/--c-focus` temadan gelmez. `data-theme` (`paper`/`ink`) tema `background` göreli parlaklığı ≥ 0.4 ise `paper`, değilse `ink` olur; bu seçim sabit anlamsal renklerin ve grup paletinin hangi setini kullanacağını belirler.
- **Kapsam:** özel tema yalnız **display ve play**'e uygulanır. Host ve studio kromu yerleşik temada kalır (host Mürekkep, studio sistem tercihi); `HostState.theme` yalnızca host önizleme bölgesi içindir.
- Yazı tipi, logo, arka plan görseli ve ses varlıkları `theme.assets` URL'leriyle gelir (bölüm 3.2, 7, 9.4).

### 4.3 Kontrast kuralları

**Sunucuda zorunlu (PC §3.4):** `Theme` kaydında üç eşik: **S1** `text` / `background` ≥ 4.5 : 1; **S2** `text` / `surface` ≥ 4.5 : 1; **S3** `on_primary` / `primary` ≥ 4.5 : 1 (WCAG 2.x göreli parlaklık). Sağlanmazsa 400 `theme_contrast_too_low`; **sunucu otomatik düzeltme yapmaz**. Studio aynı hesabı canlı gösterir ve geçmeyen alanda "öneri düzelt" düğmesi sunar: OKLCH'de hue ve kroma sabit, **L 0.01 adımla** hedef sağlanana dek kaydırılır (en çok 40 adım); sağlanamazsa "öneri yok" der. Öneri yalnızca bir değer doldurur; yönetici önce/sonra değerlerini görüp onaylayarak kaydeder.

**Studio önerileri (uyarı; kaydı engellemez):**

| # | Kural | Eşik | Studio davranışı |
|---|---|---|---|
| K1 | `primary` metin olarak (`primary` / `background`, `primary` / `surface`) | ≥ 4.5 : 1 | uyar; "öneri düzelt" `primary` L'sini kaydırır |
| K2 | `on_primary` / `primary` | ≥ 4.5 : 1 | S3 ile aynı (sunucu zorunlu) |
| K3 | `primary` ve `accent` grafik olarak (halka, kontur) / `background` | ≥ 3 : 1 | uyar |
| K4 | `text` / `background` ≥ 7 : 1 (S1'in sıkı hali) ve türetilmiş `--c-ink-muted` / `background` ≥ 4.5 : 1 | belirtilen | uyar |
| K5 | Projeksiyon kuralı: `background` L (OKLCH) | ≥ 0.92 veya ≤ 0.22 | uyar (orta parlaklık projeksiyonda yıkanır) |
| K6 | Projeksiyon kroması: `background` kroması ≤ 0.04, `primary` kroması ≤ 0.20 | belirtilen | uyar |
| K7 | Her `--g-color` / `background` ve `surface` | ≥ 3 : 1 | yerleşik zeminde garantili (en düşük 3.22 : 1); özel zeminde uyar |
| K8 | `--g-on` / `--g-color` (pul içi yazı) | ≥ 4.5 : 1 | sağlanmazsa istemci pulun içini `surface` yapar, renk yalnız çerçeve olur; studio bilgi verir |
| K9 | (kaldırıldı: serbest grup rengi yoktur) | — | — |
| K10 | `ok`, `bad`, `warn` / `background` (sabit renkler, yalnız zemin değişince) | ≥ 4.5 : 1 | uyar |
| K11 | Logo levhası: levha rengi ile logonun ortalama parlaklığı arasında ΔL_OK | ≥ 0.50 | istemci levhayı `background`/`text` arasından seçer; yetmezse `surface` (varyant yok) |
| K12 | `--c-focus` / `background` ve `primary` | ≥ 3 : 1 | bilgi amaçlı (çift halka korur, bölüm 8.2) |

Hesap: WCAG 2.x göreli parlaklık (S1–S3, K1–K4, K7, K8, K10, K12); algısal ayrım için OKLab uzaklığı (K11). Birim testleri: sunucu doğrulayıcısı için 500 rastgele hex üçlüsü (kabul edilen kayıt S1–S3'ü ihlal etmez); `autoFix` önerisi uygulanınca S1–S3 geçer ya da "öneri yok" döner. Studio'da "Kontrast raporu" paneli S1–S3'ü (geçti/hata) ve K önerilerini (geçti/uyarı) **önce ve sonra** değerleriyle gösterir.

---

## 5. Ekran ekran yerleşimler

### 5.0 Durum sözlüğü: PC durumu → ekran görünümü

Sunucu durumları `PROJECT_CONTEXT.md` §4.1'dedir ve tek kaynaktır. Tablo her durumun üç ekrandaki görünümünü ve bu belgedeki bölümünü verir. "Görünüm adı" sunucu durumu değildir; istemci PC durumundan ve `deadline_at` / `remaining_ms` / `host_connected` alanlarından türetir. Ses yalnız display'dedir (bölüm 7).

| PC durumu | Display | Host | Play | Bölüm |
|---|---|---|---|---|
| (açık oturum yok) | "Yarışma henüz başlamadı" boş lobi | etap seçimi + "Oturum aç" (`create_session`) | kod girişi, ya da kimlik şeridi + "Soru bekleniyor" | 5.1.9, 5.2, 5.3 |
| `lobby` | etap girişi + lobi (adres, katılan pullar) | grup bağlantı durumları, "İlk soruyu göster" | "Soru bekleniyor" | 5.1.1 |
| `question_shown` | soru + şıklar, halka dolu, "HAZIR" | önizleme (perdeli doğru şık), "Süreyi başlat" | soru + şıklar devre dışı, "Süre başlamadı" | 5.1.2 |
| `answering` | halka azalır; `remaining_ms ≤ 5000` = **görünüm `closing`** | sayaç, canlı cevap listesi | şıklar etkin | 5.1.2, 5.1.3 |
| `paused` | halka donar, "DURAKLATILDI" | "Sürdür" | şıklar devre dışı, "Duraklatıldı" | 5.1.3 |
| `locked` | "SÜRE DOLDU / KİLİTLENDİ" | "Cevabı aç (basılı tut)" | kilitli, kendi cevabın işaretli | 5.1.4 |
| `revealed` | doğru/yanlış damgaları, seçen gruplar | puan olayları, düzeltme | sonuç şeridi (+puan) | 5.1.5 |
| `scoreboard` | puan tablosu | "Sonraki soru" / "Etabı bitir" | sıran ve puanın | 5.1.6 |
| `stage_results` | etap sıralaması; eşitlikte "karar bekleniyor" | "Etabı kesinleştir" + eşitlik paneli | "Etap bitti, sonuç bekleniyor" | 5.1.7 |
| `finished` | etap kapanışı (ilerleyenler); son etapsa final | sonraki etap için oturum aç | etap sonucu + sıran | 5.1.8 |
| `aborted` | "Oturum sonlandırıldı" | "Yeni oturum aç" | "Oturum sonlandırıldı" | 5.1.9 |

**İstemci türetmeleri (yeni sunucu durumu değildir):**
- `closing` = `answering` ve `remaining_ms ≤ 5000`.
- **Etap girişi/logo ekranı** = yeni etabın oturumu `lobby`'ye girerken display'in lobi görünümü ve geçiş animasyonu (bölüm 5.1.1, 5.1.8). **Yarışma finali** = `finished` durumu ve etabın son etap olması (bölüm 5.1.8).
- `offline` = istemcinin kendi gerçek zamanlı akışının kopması (bölüm 5.1.9).
- `host_connected: false` göstergesi = display ve play yanıtındaki alan (bölüm 5.1.9, 5.3).
- `players_disabled` = play yanıtında soru içeriği yerine gelen alan (bölüm 5.3).

Bölüm 5.1–5.3'te geçen "ekran adları" (bekleme, soru, kilitli…) yukarıdaki durumların tasarım karşılığıdır.

### 5.1 DISPLAY (projeksiyon, 16:9; 1920×1080 tabanlı)

Genel kural: tek ana mesaj, 80 px yatay ve 56 px dikey güvenli alan, kenar ızgarası 12 sütun. Zemin düz `paper`; arka plan deseni yalnız "iptal çizgileri" ve yalnız lobi/etap girişi ve final ekranında (bölüm 5.1.1, 5.1.8). Üst şerit sabit: sol = yarışma logosu levhası (yükseklik 4.5 rem), orta = "Etap 2 · Soru 7/12" mono 2.5 rem, sağ = grup cevap ilerlemesi (soru ekranında).

#### 5.1.1 Etap girişi ve lobi (`lobby`)

Lobi aynı zamanda etabın giriş ekranıdır. **Tek bir "yarışma kodu" yoktur:** her grubun kendi 8 karakterli kodu vardır (`ABCD-EFGH`; basılı karttan veya karttaki QR'dan gelir, bölüm 5.4 "Grup kartı"). Display gerçek kodları göstermez (PC §5.1); yalnızca katılım adresini ve kodun biçimini anlatır. Host ekranında da kod gösterilmez.

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [LOGO LEVHASI]                                                           │
│  ETAP 1                  (mono 6rem, accent-2)                           │
│  Eleme Turu              (etap adı, --d-title)                           │
│                                                                          │
│   KATILMAK İÇİN                      ┌────────────┐   KARTINDAKİ KOD     │
│   sorla.msheker.dev/play             │  [ QR ]    │   ABCD-EFGH          │
│   (mono 5rem)                        │  /play     │   (biçim örneği)     │
│                                      └────────────┘                      │
│  ┌─┐┌─┐┌─┐┌─┐┌┄┐┌┄┐┌┄┐┌┄┐   ← etabın grupları: bağlananın pulu damgalı,    │
│  │●││■││▲││◆││ ││ ││ ││ │     henüz bağlanmayan kesikli taslak            │
│  └─┘└─┘└─┘└─┘└┄┘└┄┘└┄┘└┄┘                                                 │
│   4 / 8 grup bağlandı                                                    │
└──────────────────────────────────────────────────────────────────────────┘
```

- **Adres** `sorla.msheker.dev/play` mono 5 rem. **QR** yalnızca bu adresi taşır (kod içermez; grup başına QR basılı kartta bulunur), en az 20 rem kare, sessiz alan 2 modül. "ABCD-EFGH" statik bir biçim örneğidir (gerçek kod değil; "ÖRNEK" mono 2.5 rem etiketiyle).
- **Pullar:** etabın `StageTeam` listesindeki her grup için bir yuva (sıra `StageTeam.position`). Bağlanan grubun pulu yuvaya **damgalanır** (280 ms, bölüm 6) ve `join` sesi çalar (bölüm 7). Henüz bağlanmayan grup kesikli (`--c-line`, 0.125 rem) perfore taslak olarak görünür (adı yazılmaz). Sayaç "N / M grup bağlandı" (M = etabın aktif grup sayısı).
- Logo levhası bölüm 9.4; logo yoksa yarışma adı levhada yazılır. Etap numarası `--c-accent-2`.
- **Zemin:** düz `paper`. Temada `background_image` varsa yalnızca lobi ve final ekranında zemin olarak girer, üstüne düz `paper` örtü (%85 opaklık, gradyan yok) biner; soru, süre, puan ekranlarında görsel kullanılmaz. Etap girişinde üst ve alt güvenli-alan bandında dalgalı iptal çizgileri bulunur (5 çizgi, 0.25 rem, `--c-line`, gerçek SVG deseni).
- Ağ sorunu varsa: `offline` katmanı (bölüm 5.1.9).

#### 5.1.2 Soru (`question_shown`, `answering`)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [LOGO]              ETAP 2 · SORU 7 / 12                  ⬤ 14 / 20 yanıt│
│                                                                          │
│  ┌────────────────────────────────────────────────────┐    ╭───────╮     │
│  │ Osmanlı'da ilk matbaa hangi şehirde kuruldu ve     │    │  27   │     │
│  │ ilk basılan kitap hangisiydi?                      │    │ ◜◝   │     │
│  │                                                    │    ╰───────╯     │
│  └────────────────────────────────────────────────────┘    damga halkası │
│                                                                          │
│  ┌─┐                              ┌─┐                                   │
│  │A│ İstanbul, Vankulu Lügati     │B│ Edirne, Kuran-ı Kerim              │
│  └─┘                              └─┘                                   │
│  ┌─┐                              ┌─┐                                   │
│  │C│ İzmir, Ahmediye              │D│ Bursa, Tarih-i Hind-i Garbi        │
│  └─┘                              └─┘                                   │
│  ──── ▣▣▣▣▣▣▣▣▣▣▣▣▣▣▢▢▢▢▢▢ ───  (cevap veren gruplar: dolu/boş pul yuvası)│
└──────────────────────────────────────────────────────────────────────────┘
```

Alanlar (1920×1080):
- **Soru bloğu:** x 80→1440, y 168→488 (en çok 320 px yükseklik); metin `--d-question`, `font-stretch` otomatik 118 → 100 → 78 (bölüm 8.6). Soru görseli varsa soru bloğunun sağına 480×320'lik "çerçeveli fotoğraf pulu" olarak girer; altyazı eklenmez.
- **Süre halkası:** sağ üst, 320×320 (20 rem). Dairesel çizgi kalınlığı 1.5 rem. Ortada sayaç `--d-hero` değil, 9 rem mono; 100 sn üstü süreler `m:ss` biçimindedir (6 rem).
- **Şıklar:** 2×2 ızgara, her biri 840×200; etiket = `clip-path` ile kesik köşeli şerit; sol 200 px harf pulu (A–D (en çok F), `--d-option`, mono 600), sağ metin alanı. Şık sayısı 2 → tek sütun iki satır; 3 → 2+1 (üçüncüsü tam genişlik), 4 → 2×2; 5–6 → 2×3.
- **Cevap ilerlemesi şeridi:** alt, 20 yuvaya kadar; grup başına tek yuva (pul küçültülmüş 3 rem), cevap veren grubun pulu yuvaya oturur. **Hangi şıkkı seçtiği gösterilmez.** Yuva sayısı > 12 ise iki satır. Sağ üstte aynı bilgi sayı olarak ("14 / 20 yanıt").
- Soru metni/şık yazı tipi sığmazsa kademeli küçülme (bölüm 8.6) ve studio uyarısı vardır; gösterim sırasında yatay veya dikey taşma olmaz.
- `question_shown`: halka dolu, `ink` rengi; üstte "HAZIR" damga çipi (mono 2.5 rem); cevap ilerlemesi şeridi boş (cevap kabul edilmiyor). `answering`: halka `--c-accent` ile azalır (sunucu `deadline_at` / `remaining_ms` değerinden hesaplanan kalan oran, `linear`); `add_time` süreyi uzatınca halka yeni orana animasyonsuz sıçrar (ilke 9). Sorunun sesi (varsa) display'de `question_shown`'a girişte bir kez çalar (bölüm 7).

Soru girişi: önceki ekran sola 24 px kayarak 220 ms'de solar, yeni soru bloğu yukarıdan 16 px'den iner (`--dur-slow`, `--ease-out`); şıklar 60 ms arayla sırayla damgalanır (en çok 4 × 60 ms = 240 ms ek). `prefers-reduced-motion`: anında.

#### 5.1.3 Süre doluyor (görünüm `closing`) ve duraklatma (`paused`)

**Süre doluyor:** `answering` durumunda `remaining_ms ≤ 5000` iken istemci türetmesidir (sunucu durumu değildir).

- Halka rengi `--c-warn`, çizgi kalınlaşır (1.5 → 2.25 rem), halka çevresinde 5 **tik işareti** belirir (her saniye biri söner): renkten bağımsız ipucu.
- Sayaç her saniye bir "damga vuruşu" yapar (`scale 1.12 → 1`, 160 ms, `--ease-thud`); her saniye tik sesi (bölüm 7).
- Soru ve şık bloğu değişmez (dikkat dağıtma yok). Köşede yazı: "SON 5" mono 2.5 rem (TR) / "LAST 5" (EN), görsel olarak yalnız 5 sn.
- Flaş yok: arka plan sabit. Saniyede 1 vuruş; saniyede 3'ten fazla parlaklık değişimi hiçbir yerde olmaz.

**Duraklatıldı (`paused`):**

- Soru ve şık bloğu değişmez; halka **donar** (azalmaz), rengi `--c-ink-muted` olur ve ortasında sayacın yerine sabit kalan süre ile iki dikey çubuk (duraklat simgesi) görünür. Tik işareti ve tik sesi yoktur; `closing` içinde duraklatılırsa `warn` rengi korunur ama ses çalmaz.
- Üstte "DURAKLATILDI" çipi (mono 2.5 rem, `--c-warn` kenarlık). Çip **eğik değildir**: eğim yalnız damga öğelerindedir. Halka + simge + metin: renkten bağımsız.
- Şıklar normal görünür, "kilitli" izlenimi verilmez (kilit simgesi yok); cevap ilerlemesi şeridi olduğu gibi kalır (yalnız `host` cevap yazabilir, PC §4.1).
- `resume` ile halka dondurulduğu orandan sıçramasız sürer.

#### 5.1.4 Kilitli (`locked`)

```
│  ┌──────────────┐                                      ╭───────╮          │
│  │ SÜRE DOLDU   │  (damga, -4°, accent kontur)         │  0    │          │
│  └──────────────┘                                      ╰───────╯          │
│  Şıklar: kilit simgeli, solgun yüzey (--c-paper-2), yazı --c-ink-muted     │
│  ──── ▣▣▣▣▣▣▣▣▣▣▣▣▣▣▣▣▣▣▣▢ ───  19 / 20 yanıt                            │
```

- "SÜRE DOLDU" damgası (host `close` ile erken kilitlediyse, yani kilitlenirken `remaining_ms > 0` ise "KİLİTLENDİ") 112 px'lik yazı, 4° eğik, 280 ms oturur. **Eğim yalnız damga öğelerinde kullanılır (−4°)**, başka hiçbir yerde.
- Şıklar tıklanamaz görünür: kilit simgesi harf pulunun yanında; hover/odak yok (display etkileşimsiz).
- Boş (cevapsız) gruplar için yuva kesikli kalır; adı yazılmaz (grup adı listesi gerekmez, çünkü host panelinde var).

#### 5.1.5 Cevap açıldı (`revealed`)

```
│  ┌─────────────────────────────┐   ┌─────────────────────────────┐        │
│  │▌A  İstanbul, Vankulu Lügati │ ✓ │ B  Edirne, Kuran-ı Kerim ╱╱╱│ ✕      │
│  │   [DOĞRU] kalın kontur      │   │ çapraz desen, soluk         │        │
│  └─────────────────────────────┘   └─────────────────────────────┘        │
│   Her şıkkın altında/yanında o şıkkı seçen grupların küçük pulları:        │
│   A: [●][■][▲]…   B: [◆][✚]   C: [★]   D: —                                │
```

- Doğru şık: dolgu `--c-ok` (açık: `#007742`), kontur `--bw-3` `--c-ink`, sol harf pulu yerine ✓ simgeli pul, şık üstüne **"DOĞRU" iptal damgası** (daire içinde yazı, dalgalı iptal çizgisi) iner (280 ms, `--ease-thud`). Yazı: `--c-paper` / `--c-ok` ≥ 4.5 : 1 (açık 4.94, koyu 9.79).
- Yanlış şıklar: 45° çapraz çizgi deseni (`repeating-linear-gradient`, 0.125 rem çizgi, 0.5 rem aralık, `--c-line`), ✕ simgesi, yazı `--c-ink-muted`. Desen ve simge tek başına yeter; renk yardımcıdır.
- Seçen gruplar: şıkkın altındaki satırda, **şeklin ve numaranın okunduğu** küçük pullar (3.5 rem). Kalabalıksa (>10 pul/şık) pullar üst üste binmez; satır kırılır, gerekirse "+4" çipi yerine 2. satır. Her pulun yanında yazılı ad yok; ad puan tablosunda.
- Bu durum görsel olarak yalnız durum `revealed` olarak çekilince render edilir (anti-spoiler); öncesinde DOM'da doğru/yanlış sınıfı ya da `data-correct` yoktur.
- Doğru cevap açıklaması (varsa) şık ızgarasının altında tek satır, `--d-meta`, en çok 2 satır.
- Puan artışları: doğru cevap veren pulların yanında "+10" mono çipi (500 ms sonra belirir, `--dur-base`).
- `rekey` sonrası aynı ekran yeni anahtara göre yeniden çizilir (damga animasyonu tekrarlanmaz, anında). `void_question` sonrası soru sayfası "SORU İPTAL EDİLDİ" damgalı, içeriksiz bir sayfaya döner (PC §5.1: iptal edilen sorunun içeriği display'e gitmez); puanlar geri alınmıştır.

#### 5.1.6 Puan tablosu (`scoreboard`)

20 gruba kadar: iki sütunlu albüm sayfası.

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [LOGO]       PUAN DURUMU · ETAP 2 · SORU 7 SONRASI                       │
│ ┌──────────────────────────────┐   ┌──────────────────────────────┐      │
│ │ 1  [●]  Mavi Kartallar   120 │   │ 11 [●h] Şimşekler         60 │      │
│ │ 2  [■]  Yeşil Vadi       110 │   │ 12 [■h] Kedi Okulu        60 │      │
│ │ 3  [▲]  Turuncu Sular     90 │   │ …                            │      │
│ │ …                    (10 satır, her biri 92 px)                 │      │
│ └──────────────────────────────┘   └──────────────────────────────┘      │
│  ↑ sıra değişimi: satır pul gibi yukarı kayar, fark çipi "▲2"            │
└──────────────────────────────────────────────────────────────────────────┘
```

- Satır yüksekliği (20 grup, 2 sütun × 10 satır): 92 px; ad `--d-score` (60 px) tek satır, taşarsa 1 satıra `text-overflow: ellipsis` (en çok 22 karakter; bunun üstü studio'da uyarı); puan sağa yaslı mono, 4 hane payı. 10 gruba kadar tek sütun, satır 120 px; 11–20 iki sütun.
- Sıra: numara (mono, 40 px altında yok: `--d-meta`), pul (şekil+renk+numara), ad, puan. İlk üçün numarası **kalın kontur çerçeveli** (madalya rengi yok, altın yok): çerçeve `--bw-3` `--c-ink`.
- Sıra değişimi: satırlar FLIP ile yeni yerine 700 ms kayar (`--dur-board`, `--ease-in-out`), fark çipi ("▲2" / "▼1") 1.2 s görünür kalır; çip simge+sayı, yalnız renk değil.
- Geçiş çizgisi ("ilk X grup geçer") puan tablosunda yoktur; yalnızca `stage_results` ve `finished` ekranlarındadır (bölüm 5.1.7, 5.1.8).
- Puan taşıma kapalıysa tabloda "bu etapta sıfırdan" mono etiketi.

#### 5.1.7 Etap sonucu (`stage_results`)

Sıralama hesaplanmış, etap henüz kesinleşmemiştir.

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [LOGO]            ETAP 2 · SONUÇ                                         │
│  1  [●]  Mavi Kartallar    120                                           │
│  2  [■]  Yeşil Vadi        110                                           │
│  3  [▲]  Turuncu Sular      90                                           │
│ ┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆ GEÇER ┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆┆   (kesikli çizgi)       │
│ ┌ - - - - - - - - - - - - - - - - - - - - - - - - - ┐                    │
│ ┆ 4  [◆]  Kırmızı Şahin     80                       ┆  = EŞİTLİK ·      │
│ ┆ 4  [✚]  Gri Kediler       80                       ┆  KARAR BEKLENİYOR │
│ └ - - - - - - - - - - - - - - - - - - - - - - - - - ┘  1 yer / 2 grup    │
└──────────────────────────────────────────────────────────────────────────┘
```

- Satır düzeni, sıra değişimi ve fark çipi bölüm 5.1.6'dadır; başlık "ETAP SONUCU", altında ilerleme kuralı satırı ("İlk X grup geçer · Puanlar taşınır/taşınmaz", `--d-meta`).
- **Geçiş çizgisi:** sıralamada X'ten sonra kesikli perforasyon çizgisi + "GEÇER" etiketi; çizginin üstü `surface` zemin. `board` sesi, tablo kayması 700 ms.
- **Eşitlik (kesme noktasında):** yanıt `tie: {rank, team_ids, slots}` taşır. Eşit grupların pulları ortak bir **kesikli çerçeve** içinde ve aynı sıra numarasıyla görünür; yanında "EŞİTLİK · KARAR BEKLENİYOR" çipi (`--c-warn` kenarlık, "=" simgesi) ve "`slots` yer / N grup" satırı. Geçiş çizgisi eşit bloğun **üstüne** çekilir; hangi grubun geçeceği gösterilmez. İpucu renkten bağımsızdır: kesikli çerçeve + simge + metin.
- Host eşitliği iki yoldan çözer (PC §6.6): `finalize` ile elle karar (ekran `finished`'a geçer) ya da `reopen_stage` ile eşitlik sorusu (ekran `scoreboard`'a döner).
- Eşitlik kesme noktasında değilse (ör. 5. ve 6. eşit, K = 3) çip yoktur; eşit sıra numaraları (2, 2, 4) yine aynı numara olarak yazılır.

#### 5.1.8 Etap kapanışı, etap geçişi ve final (`finished`)

Üç görünüm vardır; hiçbiri yeni sunucu durumu değildir (istemci türetmesi, bölüm 5.0):

1. **Etap kapanışı** (`finished`, sonraki etap var): sıralama bölüm 5.1.7 düzeninde kesinleşmiş halde, eşitlik çipi olmadan. Geçen X pul "yeni albüm sayfasına" damgalanır (60 ms arayla; X ≤ 20 → en çok 1.2 s). Host sonraki etabın oturumunu açana dek ekranda kalır (otomatik geçiş yok). Ses: `stage`.
2. **Etap girişi** (yeni etabın oturumu `lobby`'ye girince): lobi ekranı (bölüm 5.1.1) yaprak çevirme ile gelir; eski içerik yukarı 100% kayar ve yeni sayfa aşağıdan girer, 1100 ms (`--dur-stage`). Ses: `stage`.
3. **Yarışma finali** (`finished` ve etap son etap): podyum.

```
┌──────────────────────────────────────────────────────────────────────────┐
│                          F İ N A L                                       │
│                                                                          │
│            ┌────┐                                                         │
│   ┌────┐   │ 1  │   ┌────┐         podyum: üç basamak, her basamak        │
│   │ 2  │   │ [●]│   │ 3  │         yüksekliği puan farkıyla orantısız,      │
│   │ [■]│   │Mavi│   │ [▲]│         sabit 3 yükseklik (360/260/200 px)       │
│   │Yeşil   │Kartal  │Turuncu                                              │
│   └────┘   └────┘   └────┘                                                │
│   Altta: 4–20. sıralar tek satır pul şeridi (pul + ad + puan)             │
└──────────────────────────────────────────────────────────────────────────┘
```

- Sıra 3 → 2 → 1 olarak her birinin pulu **damgalanır** (800 ms ara, toplam `--dur-final` 2400 ms içinde); 1.'nin damgası "1" yazılı büyük daire iptal damgasıdır, 360 px. Ses: `final`.
- Basamak yükseklikleri sabit (puan ölçeğine göre değil), böylece uzaktan sıra okunur. Basamak üstünde pul 12 rem, ad `--d-score`.
- Konfeti, havai fişek, ışık efekti yok. Final ekranı hareketi yalnızca damga serisi ve iptal çizgilerinin yavaş (24 s döngü, 4 px) yatay kayması; azaltılmış harekette durağan.
- Beraberlik: aynı basamağa iki pul yan yana; ikisi de damga alır.
- **Açık (DS-A2):** istemcinin etabın "son etap" olduğunu display yanıtındaki hangi alandan çıkaracağı PC'de tanımlı değildir; alan adı PC display DTO'sunda kesinleşince bağlanır.

#### 5.1.9 Hata, bağlantı ve iptal (`aborted`)

- **Bağlantı koptu (display'in kendi akışı):** son durum **solarak** (opaklık 0.55) kalır, tepede tam genişlik bant: `--c-warn` zemin, mono 3 rem, "BAĞLANTI KOPTU · YENİDEN DENENİYOR" + sayaç ("deneme 3"). Bant yükseklikten 7 rem yer kaplar, içerik altına itilmez (katman); `offline` sesi bir kez çalar. Doğru cevap hiçbir koşulda bu katmanda gösterilmez. Bağlantı gelince sunucudan tam durum çekilir (olaylar yalnız `changed` taşır), bant 220 ms'de kapanır.
- **Host bağlantısı yok (`host_connected: false`):** PC'ye göre host akışı 0'a düştükten 15 sn sonra alan `false` olur. Display küçük, içeriği örtmeyen bir gösterge çizer: alt orta, `surface` zeminli çip, `--c-warn` kenarlık, mono 2.5 rem, "Sunucu bağlantısı bekleniyor" + duraklat benzeri bekleme simgesi (dönen animasyon yok). Ses yok. Süre ve durum **değişmez** (süre sunucuda işler); alan `true` olunca gösterge anında kalkar. Bu, display'in kendi bağlantı kopmasından ayrı bir göstergedir.
- **Oturum iptal edildi (`aborted`, son durum):** tam ekran `paper`; ortada 8 rem daire içinde "✕" iptal damgası (−4° eğik) ve altında "OTURUM SONLANDIRILDI" (`--d-title`), `--d-meta` satırında "Yarışma devam etmek için host'u bekliyor". Puan/sıralama gösterilmez (iptal edilen oturumun puanı hiçbir sıralamaya katılmaz, PC §4.3). Ses yok. Host yeni oturum açınca display lobiye döner.
- **Sunucu hatası (sunum duruyor):** tam ekran `paper`, ortada 8 rem "!" pulu + iki satır açıklama: ne oldu, host'a ne yapılacak ("Yönetici ekranını kontrol edin"). Teknik ayrıntı gösterilmez (iç hata istemciye gitmez; kural `CLAUDE.md`).
- **Yükleniyor:** pul iskeleti: aynı yerleşim, yazı yerine `paper-2` blokları; kayan/parlayan iskelet yok (durağan). 3 s'den uzun sürerse bandı göster.
- **Boş:** açık oturum yok ("Yarışma henüz başlamadı") = lobi yerleşimi, pul yuvaları boş.
- **Yetki:** display anahtarı geçersiz ya da iptal edilmişse (`revoked` olayı dahil) tam ekran: "Bu ekran için oturum bulunamadı" + yönetici için "studio'dan yeni display bağlantısı oluşturun" yönergesi.
- **Kısmi:** soru görseli yüklenmediyse görsel alanı kesikli çerçeveli pul + "görsel yüklenemedi" mono; soru ve şıklar etkilenmez.

### 5.2 HOST (sunucu/yönetmen masası; masaüstü, klavye öncelikli; ≥ 1024 px)

Adres `/host/:competitionId`; giriş host PIN'i ile (aşağıda). Mürekkep teması (yerleşik) sabit. **Host'ta ses yoktur** (ses yalnız display'de, bölüm 7). Yoğunluk yüksek; 44 px hedef tabanı. Yazı `--t-sm`..`--t-xl`.

```
┌ Üst çubuk ───────────────────────────────────────────────────────────────────────┐
│ Sorla · Okullar Arası Bilgi Yarışması   Etap 2 ▸ Soru 7/12   [TR|EN]   ● Bağlı    │
├ Sol (8 sütun): AKIŞ ─────────────────────────┬ Sağ (4 sütun): GRUPLAR ────────────┤
│ ┌ Şu anki soru (önizleme; doğru şık PERDELİ) ─┐│ [●] Mavi Kartallar ✓ B   120       │
│ │ Osmanlı'da ilk matbaa…                      ││ [■] Yeşil Vadi     ✓ A   110       │
│ │ A) İstanbul…  ▨B) ▨▨▨▨  C) …  D) …          ││ [▲] Turuncu        …      90       │
│ └─────────────────────────────────────────────┘│ …(20'ye dek, satır 36 px;          │
│ ┌ Durum: Süre akıyor ── 00:27 ── ━━━━━━░░░░ ──┐│  20 satır = 720)                   │
│ │ [Kilitle L]  [Duraklat P] [Süre ekle +] [Cevabı aç R]  [Eylemler ▾]             ││ Cevap sayısı: 14 / 20             │
│ └─────────────────────────────────────────────┘│                                    │
│ Cevap modu: Gruplar (bu soru için sabit)  ·  Oyuncu girişi: ◉ Açık ○ Kapalı  ·  Ek süre 40/300 sn │
├ Alt şerit ───────────────────────────────────────────────────────────────────────┤
│ Kısayollar: Boşluk=birincil · T N L R S P O X E F G · + süre ekle · M puan · Z geri al · ?=liste │
└──────────────────────────────────────────────────────────────────────────────────┘
```

**Ana kural:** her an **tek bir birincil eylem** vardır (büyük, `--c-accent` dolgulu, sağda); durum makinesinin önerilen sonraki geçişidir (tablo aşağıda). Diğer geçerli eylemler ikincil (çerçeveli); geçersiz olanlar `disabled` ve nedeni `title`/yazıda ("Önce süre başlamalı"). `Boşluk` daima birincil eylemi tetikler. **Yalnızca "Cevabı aç" (`reveal`) basılı 0.6 sn tutma ister** (tutma halkası düğme üstünde dolar): görüntüye gidip geri alınamayan tek eylemdir ve anti-spoiler açısından kritiktir. `end_stage` geri alınabildiği (`reopen_stage` var) için tutma istemez; `finalize` PC'ye göre kesinleştirir (S06: kesinleşmiş etabı yeniden açma ilk sürümde yok) ve onay diyalogu ister.

**Cevap modu ve oyuncu girişi:** etkin cevap modu soru gösterilince dondurulur (PC §4.6); host onu soru sırasında değiştiremez, üst satırda salt okunur çip olarak görür. Host yalnızca **oyuncu girişini** `set_players_enabled` ile açıp kapatabilir (`lobby`, `revealed`, `scoreboard` durumlarında; etkisi sonraki gösterilen sorudan başlar). Süre azaltma yoktur; süre yalnızca `add_time` ile uzar (5–120 sn; soru başına toplam ek süre ≤ 300 sn, kalan sayaç "Ek süre 40/300 sn" gösterilir; aşılırsa `time_extension_limit`).

**Doğru şık perdesi:** önizlemede ve cevap listesinde doğru şık varsayılan olarak **perdelidir** (PC §5.1; bulanık yok, ilke 4: `surface` zemin + 45° desen); dokununca açılır, durum değişince yeniden perdelenir. Host ekranını projeksiyona yansıtmak kullanıcı sorumluluğudur.

**Birincil / ikincil eylemler (PC durumuna göre):**

| PC durumu | Birincil | İkincil / menü |
|---|---|---|
| (oturum yok) | "Oturum aç" (`create_session`, etap seçilir) | — |
| `lobby` | "İlk soruyu göster" (`show_question`, N) | oyuncu girişi, dil, `abort` |
| `question_shown` | "Süreyi başlat" (`start_timer`, T) | `skip` (X), dil, `abort` |
| `answering` | "Kilitle" (`close`, L) | `pause` (P), `add_time` (+), `reveal` (R, tut), `skip`, cevap girişi/override |
| `paused` | "Sürdür" (`resume`, P) | `add_time`, `close` (L), `reveal`, `skip`, cevap girişi |
| `locked` | "Cevabı aç" (`reveal`, R tut) | `reopen` (O, 5–120 sn; yalnız cevap açılmadıysa), `skip`, cevap girişi/override |
| `revealed` | "Puan tablosu" (`show_scoreboard`, S) | "Sonraki soru" (N), "Etabı bitir" (E), Düzelt (rekey, void, puan), oyuncu girişi, dil |
| `scoreboard` | "Sonraki soru" (`show_question`, N) | "Etabı bitir" (E), Düzelt, oyuncu girişi, dil |
| `stage_results` | "Etabı kesinleştir" (`finalize`, F) | "Etabı yeniden aç" (`reopen_stage`, G), eşitlik paneli, Düzelt, dil |
| `finished` | sonraki etap için "Oturum aç" (`create_session`); son etapsa "Yarışma bitti" | — |
| `aborted` | "Yeni oturum aç" (`create_session`) | — |

**Her PC eylemi için UI yeri (PC §4.3, §8.9):**

| Eylem | UI yeri | Kısayol | Onay / not |
|---|---|---|---|
| `create_session` | oturum yokken etap listesi, "Oturum aç" | — | koşullar sağlanmazsa `not_enough_teams`, `session_open` vb. satır içi hata |
| `show_question` | ControlBar; "Soru seç" açılırı `question_id` verir (yedek/eşitlik sorusu) | N | `no_questions_left` hatası |
| `start_timer` | ControlBar | T | — |
| `pause` / `resume` | ControlBar (tek düğme, duruma göre) | P | `too_late_to_pause` |
| `add_time` | "Süre ekle" açılırı: hızlı +10/+30/+60 ve 5–120 serbest alan | + | kalan ek süre gösterilir |
| `close` | ControlBar | L | — |
| `system_deadline` | host eylemi değil; olay günlüğünde "Süre doldu (otomatik)" | — | — |
| `reopen` | `locked` ikincil "Süreyi yeniden aç" (5–120 sn) | O | yalnız cevap açılmadıysa |
| `reveal` | ControlBar | R (basılı) | 0.6 sn tutma |
| `show_scoreboard` | ControlBar | S | — |
| `skip` | ikincil "Soruyu atla" | X | onay diyalogu: "Cevaplar geçersiz sayılır, doğru cevap gösterilmez" |
| `void_question` | Düzelt paneli → açılmış sorular → "Soruyu iptal et" | — | neden zorunlu diyalog |
| `rekey` | Düzelt paneli → "Cevap anahtarını değiştir" | — | yeni şık + neden |
| `set_locale` | üst çubuk TR\|EN anahtarı (`content_locales` içinden) | D | `answering`/`paused`/`locked` iken devre dışı ("Cevap sürerken dil değişmez": `not_allowed_during_answering`) |
| `set_players_enabled` | "Oyuncu girişi" anahtarı | — | yalnız `lobby`/`revealed`/`scoreboard` |
| `end_stage` | ControlBar; **E** kısayolu bu eyleme bağlıdır | E | tutma yok (`reopen_stage` ile geri alınır); `no_scored_questions` hatası |
| `reopen_stage` | `stage_results` ikincil "Etabı yeniden aç" | G | tutma yok |
| `finalize` | `stage_results` birincil | F | onay diyalogu; eşitlik varsa tam `slots` seçimi şarttır (`tie_unresolved`) |
| `tie_resolution` | `stage_results` eşitlik paneli: eşit grupların işaret kutuları, tam `slots` adet seçilince "Kesinleştir" açılır; ya da "Eşitlik sorusu" (= `reopen_stage` + `show_question`) | — | PC §6.6 |
| `abort` | Eylemler ▾ → "Oturumu iptal et" | — | diyalogta kullanıcı `ABORT` yazar (gövde `confirm: "ABORT"`) |
| Cevap yazma (mod `host`/`both`) | grup satırında şık seçici (A–F radyo) | `1–9,0` grup, sonra `A–F` | mod `players` ise devre dışı: "Cevabı grup girer" (`answer_mode_forbids_host`) |
| Cevap değiştirme / silme (override, delete) | grup satırında "Değiştir" / "Sil" | Delete | yalnız `revealed` öncesi; neden zorunlu (`already_revealed`) |
| Manuel puan | Düzelt paneli "Puan ekle/çıkar": grup, `delta` (−10000…10000, ≠ 0), neden (1–200) | M | `stage_finalized` |
| Puan olayını geri alma (reverse) | puan olayları listesi satırı "Geri al (ters kayıt)", neden zorunlu; satır silinmez, yeni olay eklenir | Z (son olay) | `already_reversed`, `cannot_reverse_reversal` |

**Klavye kısayolları:** `Boşluk` birincil · `T` süreyi başlat · `P` duraklat/sürdür · `+` süre ekle · `L` kilitle · `O` süreyi yeniden aç · `R` cevabı aç (basılı tut) · `S` puan tablosu · `N` sonraki soru · `X` soruyu atla · `E` **etabı bitir (`end_stage`)** · `G` etabı yeniden aç (`reopen_stage`) · `F` etabı kesinleştir (`finalize`) · `D` içerik dili · `M` manuel puan · `Z` son puan olayını geri al · `1–9,0` ilgili sıradaki grubu seç, `A–F` şıkkı işaretle (host-cevap modunda) · `Delete` seçili grubun cevabını sil · `?` kısayol listesi · `Esc` diyaloğu kapat. Kısayollar giriş alanı odakta iken devre dışıdır; her kısayol düğme üstünde mono çip olarak görünür; ekran okuyucuya `aria-keyshortcuts` verilir. Kısayolu olmayan eylemler (`void_question`, `rekey`, `abort`) Eylemler menüsündedir.

**Durumlar (host):**
- **Oturum yok / etap seçimi:** `GET /host/competition` ile etap listesi (durum, soru sayısı); koşul sağlayan etap için "Oturum aç".
- **Lobi:** sağ listede gruplar ve bağlantı durumları (`connected_devices`); **katılım kodu gösterilmez** (kodlar yalnız admin/studio'dadır). Birincil "İlk soruyu göster".
- **Soru hazır:** önizleme (perdeli doğru şık). Süre ayarı yoktur; yalnız birincil "Süreyi başlat".
- **Süre akıyor:** sayaç (mono 3xl) + ilerleme çubuğu; cevap veren gruplar sağ listede ✓ ve seçtikleri şık **canlı** görünür (host görebilir; display/play göremez). Host-cevap modunda grup satırında şık seçici.
- **Süre doluyor:** sayaç `warn` + "5 sn" metni; birincil değişmez.
- **Duraklatıldı:** sayaç donar, "DURAKLATILDI" çipi; birincil "Sürdür".
- **Kilitli:** birincil "Cevabı aç (R, basılı tut)"; geç cevap yazımı (host) açık.
- **Cevap açıldı:** puan olayları listesi (grup başına +puan), Düzelt paneli (anahtar değiştir, soruyu iptal et, manuel puan, ters kayıt). Birincil "Puan tablosu (S)".
- **Etap sonucu:** sıralama + eşitlik paneli (varsa) + "Etabı kesinleştir (F)" / "Etabı yeniden aç (G)".
- **Hata/bağlantı:** üst çubukta `● Bağlı` → `▲ Yeniden bağlanıyor…` / `✕ Bağlantı yok`; **eylem düğmeleri bağlantı yokken devre dışı** (nedeniyle birlikte). Sunucu reddederse hata kodu `errors.<kod>` anahtarıyla çevrilip satır içi gösterilir: 409 `invalid_transition` → "Bu adım şu an geçerli değil", 409 `version_conflict` → "Durum başka bir cihazdan değişti" (durum yeniden çekilir, eylem otomatik tekrarlanmaz), `applied: false` yanıtı sessizce güncel durumu gösterir. Aynı `request_id` ile yeniden gönderim güvenlidir (PC §4.4).
- **Yükleme:** iskelet satırlar; **boş:** "Bu etapta soru yok" + studio bağlantısı.
- **Yetki (PIN):** PIN diyalogu `OtpInput`, **6–8 hane**, `inputmode="numeric"`, maskeli; uzunluk sabit değildir, "Giriş" düğmesi ve `Enter` ile gönderilir. **5 hatalı denemede 15 dakika kilit** (423): "Çok fazla hatalı deneme. Kalan süre 14:32" (geri sayım yerel görsel; karar sunucudadır). `host_pin_not_set` (409): "Bu yarışma için host PIN'i belirlenmemiş; studio'dan belirleyin."
- Hepsi için "son olay" günlüğü (altta, salt okunur, son 5 olay) host'a ne olduğunu gösterir (`last_transition`, otomatik kapanış dahil).

### 5.3 PLAY (grubun telefon/tablet cevap ekranı; dikey, 360×640'tan itibaren)

Adres `/play#c=<kod>` (kod fragment'ta; sunucuya gitmez). Düz, büyük hedefli. **Hangi şıkkın doğru olduğu cevap açılana dek gösterilmez; hata durumlarında bile.** `data-theme` sistem tercihi (özel tema varsa tema). **Play'de ses yoktur** (K4); yalnızca isteğe bağlı titreşim.

```
┌───────────────────────┐
│[●]Mavi Kartallar  120 │  ← kimlik şeridi (pul 2.5rem, ad, puan) sabit üstte
│━━━━━━━━━━━━░░░░  0:21 │  ← süre çubuğu (6px) + mono sayaç
├───────────────────────┤
│ Soru 7 / 12           │
│ Osmanlı'da ilk matbaa │
│ hangi şehirde kuruldu?│  (--t-lg, 3–6 satır, kaydırılabilir bölge)
├───────────────────────┤
│┌───┐                  │
││ A │ İstanbul         │  72–96 px yüksek şıklar, tam genişlik, 12px aralık
│└───┘                  │
│┌───┐                  │
││ B │ Edirne           │
│└───┘                  │
│┌───┐                  │
││ C │ İzmir            │
│└───┘                  │
│┌───┐                  │
││ D │ Bursa            │
│└───┘                  │
└───────────────────────┘
```

- **Hedefler:** şık yüksekliği min 72 px (en çok 4 şıkta ~96 px; çok uzun şık metni 2–3 satıra büyür, kaydırma şık listesinde olur, kimlik şeridi ve süre sabit kalır). Ekran 640 px'ten kısaysa soru bölgesi katlanır ("Soruyu göster/gizle"). Kimlik şeridindeki numara `StageTeam.position`'dır.
- **Etkileşim:** dokun = **damga** (dolu pul harf yerine grubun pulu şıkkın solunda belirir, `--dur-stamp`, titreşim 20 ms `navigator.vibrate`). Kazara dokunmaya karşı ikinci onay **yoktur** (süre baskısı). **Geri alma ve değiştirme yoktur:** ilk kabul edilen cevap kesindir (PC §4.7; ikinci gönderim 409 `already_answered`); şık gönderilir gönderilmez grup için kilitlenir.
- **Durumlar:**
  - **Katılım (kod girişi):** 8 karakterli tek alan (`ABCD-EFGH`; tire görüntüde otomatik eklenir, girişte tire/boşluk yok sayılır, harfler büyütülür; `autocapitalize="characters"`, `autocomplete="off"`, `autocorrect="off"`). Kartın QR'ı `/play#c=<kod>` bağlantısıyla açar: alan dolu gelir ve katılım otomatik denenir. Hata satır içi ve `errors.<kod>` ile çevrilir ("Kod bulunamadı"; çok denemede 429 "Çok fazla deneme, biraz bekleyin"); geçersiz kod → QR'ı yeniden taramak için yönerge. Belirteç yalnızca bu cihazda tutulur; kaybolursa kod yeniden girilir.
  - **`lobby`, `scoreboard`:** "Soru bekleniyor" + durağan damga halkası; `scoreboard`'da sıran ve puanın kartı ("3. / 12", puan).
  - **`question_shown`:** şıklar görünür fakat devre dışı (`aria-disabled`, kilit simgesi yok), üstte "Süre başlamadı" çipi.
  - **`answering`:** şıklar etkin. Süre çubuğu soldan sağa azalır. Son 5 sn: çubuk `warn`, sayaç 1.2× büyür ve her saniye damga vuruşu; titreşim yok (rahatsız etmesin).
  - **`paused`:** şıklar devre dışı, "Duraklatıldı" çipi (eğik değil); süre çubuğu ve sayaç donar. Süre sürünce şıklar yeniden etkinleşir (cevap daha önce verilmişse kilitli kalır).
  - **Cevap gönderildi:** seçilen şık `--bw-3` kontur + grubun pulu; diğerleri `paper-2`; alt bantta "Cevabın alındı ve kilitlendi" (**"Değiştir" yok**). Gönderim sırasında satır içi "gönderiliyor…"; ağ hatasında **aynı `request_id` ile otomatik tekrar** (en çok 3, 1 sn arayla; PC §4.4 idempotent). Reddedilirse hata kodu çevrilir: 409 `answer_window_closed` → "Süre dolmuştu, cevap sayılmadı"; 409 `game_paused` → "Süre duraklatıldı"; 409 `question_not_current` → durum yenilenir; 409 `already_answered` → "Grubun cevabı başka cihazdan alındı" ve yanıttaki kendi `option_id`'n işaretlenir; 409 `answer_mode_forbids_players` → "Bu soruyu host giriyor"; 403 `team_not_in_stage` → "Grubun bu etapta yarışmıyor".
  - **Mod `host` (oyuncu girişi açık ama etkin mod host):** soru ve şıklar görünür, şıklar devre dışı, çip "Cevabı host giriyor".
  - **`players_disabled` (host oyuncu girişini kapattı):** yanıtta soru içeriği yoktur (`{"players_disabled": true}`). Ekran: kimlik şeridi + ortada tek kart "Cevap girişi kapalı. Cevapları host alıyor." + altında sıran ve puanın kartı. Soru metni, şık ve süre çubuğu çizilmez.
  - **`locked`:** şıklar kilit simgeli; alt bant "Süre doldu. Sonuç bekleniyor"; kendi cevabın işaretli kalır.
  - **`revealed`:** doğru şık ✓ ve "DOĞRU" damgası; kendi şıkkın yanlışsa ✕ + desen; üstte sonuç şeridi: "+10 puan" veya "Bu soruda puan yok". Renk + simge + metin.
  - **`stage_results`:** "Etap bitti. Sonuç bekleniyor" + sıran (kesinleşmedi notu). **`finished`:** etap sonucu kartı: sıran ve puan. **`aborted`:** "Oturum sonlandırıldı" (puan gösterilmez).
  - **Host bağlantısı yok (`host_connected: false`):** üstte ince, bloklamayan şerit "Host bağlantısı bekleniyor" (`--c-paper-2`, `--c-warn` kenarlık). Şıklar ve süre **etkilenmez** (süre sunucuda işler); alan `true` olunca şerit kalkar.
  - **Bağlantı koptu (cihazın kendi akışı):** üstte sabit bant (`--c-warn` zemin, `--c-ink` yazı ≥ 4.5), şıklar devre dışı; bağlantı gelince bant kapanır ve durum sunucudan yeniden çekilir. Cevap gönderimi sırasında kopmuşsa kesin durum sunucudan sorgulanır ve gösterilir; pencere dışıysa reddedilir ve açıkça söylenir.
  - **Cihaz iptal edildi (`revoked` olayı: grup kodu yenilendi ya da cihaz kaldırıldı):** "Bu cihazın oturumu sonlandırıldı. Yeni kodu girin." + katılım ekranı.
- Yatay (landscape) telefonlarda: 2 sütunlu şıklar; kimlik şeridi tek satıra sıkışır.
- Tablet (≥ 768): içerik 600 px ortada kolon; şık yazısı `--t-xl`.

### 5.4 STUDIO (yönetici düzenleyici; masaüstü ≥ 1280, kullanılabilir 1024'e dek)

Dizgi masası: sol gezinme (240 px), orta içerik, sağ "özellikler/önizleme" paneli (360 px). Yoğun, sakin, `--t-sm`/`--t-md`.

```
┌ üst: Sorla Studio · [yarışma adı ▾] · TR | EN · [Önizle] [Yayınla] ────┐
├ Gezinme ──────┬ Orta ─────────────────────────────┬ Sağ ──────────────┤
│ Yarışmalar    │ Soru listesi (sürükle-sırala)     │ Canlı önizleme    │
│  Etaplar      │ ┌─ 7 ─ Osmanlı'da ilk matbaa… ──┐ │ [display|play]    │
│  Sorular      │ │ A İstanbul ★  B Edirne  …     │ │ ┌─────────────┐   │
│  Tema         │ └───────────────────────────────┘ │ │ 16:9 küçük  │   │
│  Logolar      │ + Soru ekle                       │ └─────────────┘   │
│  Sesler       │ Soru formu: metin TR | EN, şıklar,│ Sığma uyarıları   │
│  Gruplar      │ doğru şık, süre, puan, ses, görsel│ Kontrast raporu   │
│  Ayarlar      │                                   │                   │
└───────────────┴───────────────────────────────────┴───────────────────┘
```

Ana ekranlar:
- **Soru düzenleyici:** TR/EN sekmeleri (`content_locales` içinden; eksik çeviri sekmede ● ile işaretli, `default_locale` zorunlu, `ready` doğrulamasında hata olur); soru metni (karakter sayacı: 120 üstü sarı "uzun", 220 üstü turuncu "çok uzun", 280 üstü kırmızı "display'de sığmayabilir"; **PC sert sınırı soru 280, şık 140** (§3.1; eski 500/200 değeri geçersizdir, uyarı kademeleri 120/220 olarak kalır)); şıklar listesi (2–6), tek doğru şık radyosu, soruya ve her şıka en çok **bir** ses dosyası ve görsel; **görüntüleme sığması önizlemesi**: display ve play için gerçek bileşenler, TR ve EN yan yana.
- **Tema:** kayıtlı temalar listesi (yeniden kullanılabilir), tema düzenleyici: altı renk (hex + seçici), yazı tipi anahtarı, varlıklar (logo, arka plan görseli, yazı tipi dosyaları, 13 ses yuvası); kontrast raporu (S1–S3 zorunlu, K1–K12 öneriler, "öneri düzelt"; bölüm 4.3); yarışmaya tema atama (`theme_id`); "projeksiyon önizleme" düğmesi gerçek display bileşenini 1280×720 ve 1920×1080 oranında gösterir. Bir tema `live` yarışmaya bağlıyken de düzenlenebilir (logo düzeltmek gerçek ihtiyaçtır; PC §3.4).
- **Gruplar:** kimlik seçici (20 kimlik: renk anahtarı + şekil + dolgu, serbest renk yok), ad (TR/EN), logo, grup kodu ve **kod yenileme** (`rotate-code`; "Bu grubun cihazları çıkarılır" uyarısı), cihaz listesi/iptali, grup kartı çıktısı (aşağıda).
- **Grup kartı (yazdırma):** A6 yatay, düz beyaz zemin, tek yüz: solda büyük pul (şekil + renk + `StageTeam.position` numarası, 3 cm), grup adı (Archivo 800), altında kod `ABCD-EFGH` (IBM Plex Mono 600, en az 24 pt), sağda `/play#c=<kod>` QR'ı (en az 3 cm, sessiz alan 2 modül) ve alt satırda "sorla.msheker.dev/play". Kartta yalnızca bu grubun kodu bulunur; yazıcıda renk kaybolsa da şekil + numara okunur.
- **Display anahtarı:** "Display bağlantısı oluştur / iptal et" kartı (`/display#k=<anahtar>`, bağlantıyı kopyala); iptal edilen anahtardaki display "oturum bulunamadı" ekranına düşer (bölüm 5.1.9). **Host PIN:** 6–8 hane belirleme alanı (PIN geri okunmaz).
- **Logo:** tek yükleme (PNG/JPEG/WebP ≤ 5 MiB; SVG ve varyant yok), levha önizlemesi, otomatik levha seçimi (K11) sonucu.
- **Sesler:** 13 yuvalık tablo (bölüm 7.1): ad, durum (varsayılan/yüklü), ▶ dinle, yükle, sıfırla; yükleme doğrulama mesajı satır içi (biçim/boyut).
- **Yaşam döngüsü:** "Hazırla" (`ready`; başarısızsa 422 `competition_not_ready` ve ayrıntılı `readiness` listesi satır satır gösterilir), "Taslağa al", "Bitir", "Arşivle"; **"Kopyala"** (`clone`, ad "… (prova)": prova modu = yarışma kopyası); kalıcı silme: yarışma başlığını yazdırma onayı (`confirm_title`).
- **Durumlar:** yükleme (iskelet), boş (örnek "İlk yarışmanı oluştur" tek eylemli boş durum), hata (alan altı hata, form düzeyi özet `aria-live="assertive"`; hata kodları `errors.<kod>`), kısmi (yüklenemeyen görsel ✕ kesikli çerçeve), başarı (toast: 4 sn, "Kaydedildi"), yetki (oturum bitti: "Oturumunuz sona erdi, tekrar giriş yapın" + giriş formu; yapılan değişiklik yerelde kalır).
- Kayıt modeli: açık "Kaydet" (kaydedilmemiş değişiklikte çıkış uyarısı); silme = en az yıkıcı seçenek (arşiv).

---

## 6. Hareket dili

**İlke:** tek hareket cümlesi "damga": hızlı iner, ağır oturur, kısa süre sonra durur. Bunun dışındaki hareket kâğıt gibi kayma (kenardan kenara) ve halkanın azalmasıdır.

| Olay | Hareket | Süre / eğri |
|---|---|---|
| Pul/şık damgalanır | `scale 1.25 → 0.96 → 1`, opaklık 0 → 1 (ilk %30'da), 0.5° bir gölge ofseti basılır (`translate 2px → 0`) | 280 ms, `--ease-thud` |
| Cevap damgası (DOĞRU/SÜRE DOLDU) | aynı + `rotate(-4°)` sabit | 280 ms |
| Soru girişi | eski: `translateX(-24px)` + opaklık → 0; yeni: `translateY(-16px → 0)` + opaklık | 220 + 420 ms, `--ease-out` |
| Şık sırası | 4 şık, 60 ms kademeli | en çok +240 ms |
| Süre halkası | `stroke-dashoffset`, sunucu deadline'ından hesaplanan değer, `requestAnimationFrame` ile | `linear`, sürekli |
| Son 5 sn sayaç vuruşu | `scale 1.12 → 1` | 160 ms, saniyede 1 |
| Puan tablosu sıra değişimi | FLIP, yalnız `transform` | 700 ms, `--ease-in-out` |
| Puan artış çipi | yukarı 8 px + opaklık | 220 ms, 500 ms gecikmeli |
| Etap geçişi | yaprak çevirme: dikey 100% kayma | 1100 ms |
| Final damga serisi | 3 → 2 → 1, 800 ms ara | toplam 2400 ms |
| Hover (host/studio) | gölge ofseti 4 → 6 px, `translate(-2px,-2px)` | 140 ms |
| Basma | gölge 4 → 1 px, `translate(3px,3px)` | 80 ms |
| Odak | halka belirir (animasyonsuz görünür, geçiş yok) | 0 |
| Toast | yukarı 8 px + opaklık | 220 ms |

**Animasyonlanmayanlar:** sayfa arka planı, logo, metin içeriği, soru metni, şık metni (yalnız kapsayıcı), liste kaydırması, form alanları, hata iletileri (anında belirir), display'de bekleme. Gradyan/parıltı/blur/parallax hiçbir yerde yok.

**Kurallar:** yalnız `transform`, `opacity` (ve halka için `stroke-dashoffset`) animasyonlanır (düzen kaydırmaz). Aynı anda en çok 3 hareketli öğe grubu. Hiçbir şey saniyede 3'ten fazla parlaklık değiştirmez (WCAG 2.3.1). Ağır ekran (display) 60 fps hedefler; 20 pul kayması 16 ms bütçesinde (yalnız transform).

**Azaltılmış hareket:** iki kaynak birleşir: `@media (prefers-reduced-motion: reduce)` ve uygulama ayarı `data-motion="reduced"` (play ve host'ta istemci yerel ayarı; display'de yalnız `prefers-reduced-motion`, host'tan uzaktan ayar yoktur).
- Tüm `--dur-stamp/slow/board/stage/final` → 0 ms (öğe anında son haline gelir).
- Damga etkisi yerine **opaklık 0→1, 80 ms** değil, anında; ancak "yeni belirdi" ipucu için öğenin çevresinde 600 ms süreyle `--bw-3` kontur kalır, sonra normal konturuna döner (animasyonsuz, kısa süreli durum sınıfı).
- Süre halkası: sürekli akmaz; her **1 saniyede bir** adımlı güncellenir (sayaç sayısı zaten güncel); son 5 sn'de renk + tik işaretleri aynıdır.
- Final/etap: yaprak çevirme yerine anında kesme; iptal çizgileri sabit.
- Puan tablosu sıralaması anında yeniden dizilir, fark çipi gösterilir.

---

## 7. Ses dili

**Karakter:** mekanik, kuru, kısa, sıcak; posta/matbaa ve daktilo kökenli. Melodik jingle yok (TV yarışması klişesi); tonlar sade aralıklarla (beşli, tam ses). **Ses yalnızca display istemcisinde çalar.** Play ve host ses indirmez ve çalmaz; `PlayState` / `HostState`'te ses URL'si yoktur. Play'de yalnızca titreşim vardır (bölüm 5.3). Ses ayarı yönetici tarafında yalnızca tema yuvalarıdır (bölüm 7.4).

### 7.1 Varsayılan paket "Damga" (Web Audio ile sentezlenir; dosya gerekmez)

13 yuva vardır. Yuva anahtarı `ThemeAsset.kind` ile `sound_` + yuva anahtarı olarak eşlenir (anahtardaki `-` kind'da `_` olur, ör. `sound_tick_end`; PC CHECK listesi bu 13 değeri taşır, yazım PC sahibiyle teyit edilecek).

| Olay | Anahtar | Tetik (display) | Tasarım | Süre |
|---|---|---|---|---|
| Pul yapıştı (grup katıldı) | `join` | `lobby`'de bir grup bağlandı | kısa kâğıt tıkırtısı: 3 kHz bant geçiren gürültü 15 ms + 220 Hz kare dalga "tok" 40 ms | 70 ms |
| Soru açıldı | `question` | `question_shown`'a giriş | iki tık: 880 Hz sinüs 30 ms, 40 ms ara, 1175 Hz (D6) sinüs 30 ms | 140 ms |
| Süre başladı | `start` | `answering`'e giriş (`start_timer`, `resume`) | tek, alçak damga: 110 Hz sinüs 90 ms, hızlı düşüş (−12 dB/40 ms) + 15 ms gürültü | 120 ms |
| Geri sayım tiki (son 5 sn) | `tick` | `closing` görünümünde her saniye | mekanik saat tıkı: 1800 Hz 18 ms üçgen, hızlı sönüm | 25 ms |
| Son tik (0) | `tick-end` | süre sıfıra ulaştı | tikten daha uzun, 1200 Hz 120 ms | 140 ms |
| Kilit (süre doldu) | `lock` | `locked`'a giriş | iki alçak vuruş 140 Hz, 80 ms ara | 260 ms |
| Cevap damgası (grup cevap verdi) | `answer` | cevap ilerlemesi şeridine pul oturdu (250 ms içindeki artışlar tek sese birleşir) | sessiz tok 160 Hz 50 ms | 60 ms |
| Doğru | `correct` | `revealed`'a giriş ve en az bir grup doğru bildi | yükselen beşli: 523 Hz (C5) 90 ms → 784 Hz (G5) 160 ms, kısa yankısız | 280 ms |
| Yanlış | `wrong` | `revealed`'a giriş ve hiçbir grup doğru bilmedi | tek alçak "thud" 110 Hz 180 ms + hafif 100 Hz'e kayma; **kötü/alaycı ton yok**, buzzer yok | 220 ms |
| Puan tablosu | `board` | `scoreboard` ve `stage_results`'a giriş | 5 hızlı daktilo tıkı (50 ms aralık) | 260 ms |
| Etap geçişi | `stage` | etap kapanışı ve etap girişi (yaprak çevirme) | 400 ms yüksek geçiren gürültü süpürmesi (800→3000 Hz) + damga tokunu bitişte | 700 ms |
| Final | `final` | yarışma finali podyumu | üç damga (3., 2., 1.) 523, 659, 784 Hz tok vuruş; 1.'de 784 Hz'in ortasında 4 sn'lik sönüm; gerçek müzik yok | 3.8 s |
| Bağlantı koptu | `offline` | display'in kendi akışı koptu, bant belirdi (bir kez) | iki düşük bip 440 → 330 Hz | 300 ms |

`paused`, `aborted` ve `host_connected: false` için ses yoktur.

### 7.2 Mix kuralları

- Aşağıdaki seviye hedefleri **yalnız varsayılan paketin** tasarım hedefidir; yönetici yüklemesine uygulanmaz (bölüm 7.4). Tepe −3 dBFS, kısa efektler −18 LUFS kısa süreli civarı, `final` ve `stage` entegre −16 LUFS; tüm paket birbirine ±2 LU.
- Tüm sesler tek `AudioContext` + ana kazanç düğümü. **Ses düzeyi cihazın/projektörün sistem sesiyle ayarlanır**; uygulama içinde ses kaydırıcısı ya da host'tan uzaktan ses kontrolü yoktur (PC'de karşılığı yok).
- Ses **tek başına bilgi taşımaz**: her ses olayının görsel karşılığı vardır (bölüm 5).
- **Display "Başlat" katmanı:** display ilk açıldığında (ve sayfa yenilenince) tam ekran, sade bir katman gelir: ortada "BAŞLAT" damga düğmesi (mono 3 rem; tıklama, dokunma, `Enter` ya da `Boşluk`). Tıklama tarayıcının otomatik oynatma kuralı için `AudioContext`'i açar ve mümkünse tam ekrana geçer; katman kapanır ve canlı durum görünür. Katman geçilmeden display görsel olarak çalışır ama ses çalmaz. Sunum sırasında katman geri gelmez.
- Aynı anda en çok 2 ses; yeni olay eskisini 30 ms'de keser (tik hariç).
- Yinelenen oynatma yok: olay durum `version` değeriyle kopya denetimi yapar; yeniden bağlanınca kaçırılan geçişler için ses geriye dönük çalınmaz, yalnızca mevcut duruma yeni geçişlerde çalınır.

### 7.3 Azaltılmış hareket ve ses
`prefers-reduced-motion` sesi kapatmaz; sesin ayrı bir ayarı yoktur (sistem sesi). Ancak azaltılmış hareket seçildiğinde `final` ve `stage` seslerinin süreleri kısaltılır (final 1.6 s, stage 300 ms).

### 7.4 Yönetici ses yükleme

- Yuvalar: bölüm 7.1'deki 13 yuva (`ThemeAsset`, tema başına yuva başına en çok bir dosya) + soru/şık sesleri (S17: soru başına ve şık başına en çok bir ses dosyası). Soru sesi `question_shown`'a girişte display'de bir kez çalar; şık seslerinin tetikleyicisi PC'de tanımlı değildir (açık, DS-A3).
- Desteklenen biçimler: **MP3, OGG, WAV, M4A**; en çok **10 MiB**. Sunucu doğrulaması bayt imzası + boyut + rastgele dosya adı (PC §9.6); tek uç `POST /api/v1/media`.
- **Süre, tepe ve LUFS denetimi yoktur** (S15): çok uzun, sessiz ya da yüksek dosyanın sorumluluğu yöneticidedir; studio "▶ dinle" ile kontrol etmeyi önerir.
- Her yuvada ▶ dinle, "Varsayılana dön". Boş yuva varsayılan sesi çalar; yüklenmemiş = hata değildir.
- Yüklenen ses güvenli oynatılır: yalnız display "Başlat" katmanı sonrası, ana kazanç düğümünden.

---

## 8. Erişilebilirlik

Hedef: WCAG 2.2 AA; display ve play için bazı ölçütlerde AAA (kontrast, hedef boyut).

### 8.1 Kontrast
- Metin: gövde ≥ 4.5 : 1; display ana metni ≥ 7 : 1 (`ink` / `paper` 15.9 : 1); büyük metin ≥ 3 : 1 asgari ama pratik 7 : 1 hedeflenir.
- Grafik nesne ve arayüz bileşeni sınırı ≥ 3 : 1 (pul, halka, odak halkası, giriş alanı konturu).
- Doğru/yanlış, grup, süre: renk + simge + desen + metin (bölüm 3.1.1, 5.1.5).
- Otomatik kontrol (bölüm 4.3) tema değişimini hem sunucuda hem CI'da test eder.

### 8.2 Odak
- Tüm etkileşimli öğelerde görünür odak: `outline: var(--bw-2) solid var(--c-focus); outline-offset: 3px;` ve **çift halka**: `box-shadow: 0 0 0 calc(var(--bw-2) + 3px + 2px) var(--c-paper)` dışa beyaz/koyu ikinci halka (zemin ne olursa olsun, ≥ 3 : 1; bölüm 4.3 K12). `outline: none` yasak; `:focus-visible` kullanılır.
- Odak sırası görsel sırayla aynıdır; modal açıkken odak içinde tutulur ve kapanınca tetikleyiciye döner; `Esc` ile kapanır.
- Skip link her sayfada ilk odak (host/studio).
- Play'de şıklar `role="radiogroup"` içinde `role="radio"` (ok tuşları + boşluk); gönderim sonrası odak durum bandına taşınır.

### 8.3 Dokunma/tıklama hedefleri
- Play: şıklar ≥ 72 px yükseklik, tam genişlik, aralık ≥ 12 px; diğer düğmeler ≥ 48×48.
- Host: ≥ 44×44 (hedef 2.5.8 AA 24 px; biz 44 alıyoruz); kısayol çipi ayrıca düğmenin parçasıdır.
- Studio: ≥ 40×40 (yoğun veri tablosunda satır 40, simge düğmeleri 40×40).
- Hedefler arası ≥ 8 px.

### 8.4 Ekran okuyucu ve canlı bölgeler
- Süre her saniye anons edilmez: `aria-live="polite"` yalnız 30, 10, 5 ve 0 sn'de ("5 saniye kaldı"); sayaç görsel öğesi `aria-hidden` (değer `aria-label` ile verilir ama "live" değildir).
- Durum değişimleri (süre başladı, kilitlendi, cevap açıldı) `role="status"` bölgesinde tek cümle: "Soru 7: süre başladı, 30 saniye." Doğru cevap açıldığında "Doğru cevap: B, Edirne." (yalnız açılış sonrası).
- Hatalar: alan altı `aria-describedby`, form özeti `role="alert"`. Bağlantı koptu: `role="alert"` bir kez.
- Display ekranı projeksiyon içindir ama aynı DOM erişilebilirdir (başlık hiyerarşisi: `h1` etap, `h2` soru; şıklar liste).
- Grup pulu: `role="img"` + `aria-label` = "Grup 3: Turuncu Sular, üçgen"; şekil adı yerelleştirilir (bölüm 3.1.4 tablosu).

### 8.5 Projeksiyon okunabilirliği: varsayımlar ve minimum punto

Varsayım: sınıf/salon projeksiyonu, görüntü genişliği **2.4 m** (1920 piksel için piksel ≈ 1.25 mm), **en uzak izleyici 10 m**, ortam ışığı yüksek (perdeler açık olabilir), projektör kontrastı düşük (etkin ~100:1).

- Görsel açı: ana okunacak metinde büyük harf yüksekliği ≥ 0.30° → 10 m'de ≈ 52 mm ≈ 42 px; Archivo büyük harf yüksekliği ≈ 0.70 em → **≥ 60 px yazı boyutu** (`--d-question` alt sınırı, şık, puan). 
- İkincil bilgi (etiket, "yanıt sayısı", etap adı satırı) ≥ 0.20° → 35 mm ≈ 28 px büyük harf → **≥ 40 px** (`--d-meta`, mutlak taban).
- Süre ve sonuç ("DOĞRU", sayaç): ≥ 192 px (12 rem) hedef; bunlar uzak köşeden bile okunur.
- Ince çizgi: ≥ 4 px (0.25 rem); ince (≤ 2 px) çizgi ve açık gri metin projeksiyonda kaybolur, kullanılmaz.
- Çözünürlük bağımsızlığı: kök yazı `100vw / 120` olduğundan 1280×720'de değerler orantılı küçülür (60 px → 40 px). 1280 genişlikten düşük projeksiyonlar için "büyük" yoğunluk ayarı, "Görüntü genişliği" / "En uzak izleyici" alanları ve asgari punto önerisi **ileride** (PC'de karşılığı yok; ilk sürümde yok).
- Güvenli alan: kenardan %4.2 yatay, %5.2 dikey; kritik bilgi dışarıda olmaz.
- Işık: display'de büyük tam beyaz alan yoktur (`paper` krem, L 0.955) gözü yormaz; Mürekkep temasında saf siyah yok (L 0.19).
- Foto duyarlılık: hiçbir parlaklık/renk değişimi saniyede 3 kez ve üstü olmaz; ekranın %25'inden büyük alan hızla değişmez.

### 8.6 Metin uzunluğuna dayanıklılık (TR/EN)
- Tasarım kapasitesi: İngilizce metne göre **+40%** genişleme, kırpmasız.
- Soru cümlesi kademesi (display, 1920 tabanı): ≤ 70 karakter `5.5 rem` → ≤ 120: `4.75 rem` → ≤ 180: `4 rem` (`wdth` 118→100) → ≤ 220: `3.75 rem` (`wdth` 78 yoğun) → 221–280: `3.75 rem` taban, soru bloğu tam genişlik (görsel varsa alt satıra iner). **PC sınırı 280'dir (soru cümlesi), yani sığma garantisiyle aynıdır; hiçbir koşulda 3.75 rem altına düşülmez.**
- **Metin/pasaj düzeni (`passage` doluysa; şiir, paragraf, alıntı; PC sınırı 600 rune, §3.8):** display soru ekranı iki sütuna bölünür: sol %55 **metin paneli** (kâğıt kart, `white-space: pre-line`, satır sonları korunur), sağ %45 şıklar tek sütun alt alta. Soru cümlesi üstte tam genişlikte, bu düzende en çok `3.75 rem`. Panel yazı kademesi: ≤ 200 karakter `3.25 rem` → ≤ 400: `2.75 rem` → 401–600: `2.5 rem` taban (40 px, ikincil metin mutlak tabanı); **600 karakter sığma garantisinin üst sınırıdır**, taşma yoktur. Görsel varsa panelin üstünde küçük kart olarak durur ve panel yükseklik kazanmak için o kadar kısalır; 400 karakteri aşan metinde görsel ve metin birlikte yoksa uyarı (studio) çıkar. Şiirde satırlar kırılmaz, uzun satır 2'ye sarılır ve girintiyle devam eder. Play (telefon): metin soru cümlesinin altında açık kart (varsayılan açık, "Metni gizle" ile katlanır); şıklar kartın altında. Host: tam metin her zaman görünür. Studio: `passage` alanında karakter sayacı (600) ve "satır sonları korunur" notu, display önizlemesi.
- Şık: ≤ 40 karakter 2 sütun; 41–90 karakter tek satıra 2–3 satır wrap (yükseklik büyür, satır 3'ü geçmez); > 90 karakter `3.5 rem` + `wdth 78`; PC sınırı **140**'tır (şık), yani sığma garantisiyle aynıdır. Metin/pasaj düzeninde şıklar sağ sütunda olduğu için `3 rem` tabanı geçerlidir.
- Düğmeler `min-width` ile, `width` ile değil; 2 satıra sarmaya izin verilir, `white-space: nowrap` yalnız sayaç/numarada.
- Play şık metni: 4 satıra dek büyür; kimlik şeridinde grup adı `text-overflow: ellipsis` (en çok 24 karakter) ama tam ad `title`/`aria-label`'de.
- Pseudo-yerelleştirme testi: i18n test bayrağı tüm metne %40 uzunluk ekler (`İİİ` içeren), Playwright ile 4 ekranda taşma ve kesilme denetimi.
- Sıralama/büyük küçük harf: TR yerel (`localeCompare('tr')`); mono sayaçta yerel ondalık yok (tamsayı).

### 8.7 Diğer
- Zoom: play ve studio %200'e dek düzen bozulmadan; metin yeniden boyutlandırılabilir (rem).
- Renk körlüğü: bölüm 3.1.4 testleri; "yüksek kontrast" ayarı (host/play): kontur `--bw-2`→`--bw-3`, desenli yanlış şık yoğunluğu ×2.
- Dil: `lang` değişince `html[lang]` güncellenir; metinler ICU çoğul/biçim kullanır.
- Zaman sınırı: yarışma süresi sunucu kuralıdır; erişilebilirlik için host `add_time` (5–120 sn, soru başına toplam ≤ 300 sn) ile süre uzatabilir. Soru/etap başına önceden tanımlı "ek süre" ayarı ileride (PC'de karşılığı yok).

---

## 9. Logo ve marka

### 9.1 Wordmark fikri

**Sorla** (baş harf büyük, kalan küçük). Archivo `wght 850`, `wdth 125`; harfler arası `letter-spacing: -0.01em`. "o" harfi **postane damgası halkasıdır**: tam daire halka (dış çap = x-yüksekliğin 1.05 katı, kalınlık = gövde kalınlığı) ve halkanın içinden geçen **iki dalgalı iptal çizgisi**, kelimenin sağına doğru (a harfinin ötesine) 0.8 × cap yükseklik uzar. Böylece kelimenin kendisi "sorulan bir şeyin damgalanması"nı taşır; soru işareti klişesi, soru balonu, ampul, beyin yok.

İşaret (yalnız simge, avatar/favicon): perfore kenarlı kare pul içinde halka-"o" ve dalgalı çizgiler; "S" yok.

Rozet SVG iskeleti (çizgiler `currentColor`; 64×64):
```svg
<svg viewBox="0 0 64 64" role="img" aria-label="Sorla">
  <circle cx="32" cy="32" r="22" fill="none" stroke="currentColor" stroke-width="8"/>
  <path d="M0 26 q6-6 12 0 t12 0 t12 0 t12 0 t12 0 M0 38 q6-6 12 0 t12 0 t12 0 t12 0 t12 0"
        fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="butt"/>
</svg>
```
(İptal çizgileri halkanın önüne `paper` renkli 2 px "oyma" kenarıyla biner; implementasyonda `mask` kullanılır.)

### 9.2 Renk ve kullanım kuralları
- Renkler: yalnız `--c-ink` veya `--c-paper` (zemine göre), ya da `--c-accent` düz zeminde. Vurgu rengi halka ("o") için tek başına kullanılabilir (kelimenin geri kalanı `ink`); halka/paper kontrastı K3.
- Boşluk: logonun çevresinde en az "o" halkasının yarıçapı kadar (≈ 0.5 × x-yüksekliği) boş alan.
- Asgari boyut: yazı olarak 96 px genişlik (ekranda), simge olarak 24×24; küçüklerde iptal çizgileri atılır ve yalnız halka kalır ("küçük sürüm").
- Fotoğraf veya desen üstünde doğrudan kullanılmaz; her zaman düz `paper` veya `ink` zemin ya da "logo levhası" üstünde.
- Yasak: eğme/döndürme (yalnız damga durumunda −4°), gölge ve gradyan, sıkıştırma/uzatma, konturlama, `Sorla`'yı büyük harfle yazma ("SORLA" yazılmaz), yazı tipini değiştirme, başka renkli halka, mor/lacivert-altın kombinasyonları.
- Dil: wordmark çevrilmez.

### 9.3 Sorla markası mı, yarışma markası mı
- **Yarışma/okul logosu** (yöneticinin): display üst şeridinde ve etap/final ekranında ana marka; Sorla wordmark küçük ve sessiz (alt köşe, 24 px yükseklik, `ink-muted`) "Sorla ile" bağlamında (kapatma ayarı ileride, PC'de yok).
- Host/studio/play uygulama krom'unda Sorla işareti kullanılır.

### 9.4 Yönetici logo yüklemesi
- **Tek logo** (`logo` tema varlığı), varyant yok. PNG, JPEG veya WebP; ≤ **5 MiB**; tercihen ≥ 512 px genişlik. **SVG kabul edilmez** (415; PC §9.6). Sunucu doğrulaması bayt imzası + boyut + rastgele dosya adı.
- Levha: istemci logonun ortalama parlaklığına göre levhayı `background`/`text` arasından seçer (K11); saydam PNG'de ya da ayrım yetersizse levha `surface` renginde kalır. Açık/koyu/tek renkli varyant yoktur.
- Oran: yatay logo en çok 6:1, dikey/kare logo yüksekliğe sığdırılır; **kenar boşluğu** logonun %10'u; çarpıtma yok.
- Yedek: logo yüklenmediyse yarışma adı Archivo 800 `wdth 118` ile levhada gösterilir.

---

## 10. Bileşen envanteri

Frontend'in `src/components` altında kuracağı bileşenler. Hepsi yalnızca token kullanır; her biri `data-screen` bağlamına duyarlıdır (display ölçüleri `rem` ile otomatik).

**Temel (primitives)**
1. `Button` (varyant: primary/secondary/ghost/danger; boyut: sm/md/lg/play; `kbd` kısayol çipi; basılı-tut `holdToConfirm`)
2. `IconButton` · 3. `Link` · 4. `Chip` (durum, mono; varyant: neutral/warn/ok/bad)
5. `Card` (düz yüzey + `shadow-stamp`) · 6. `Panel` · 7. `Divider` (çizgi, perfore çizgi, iptal çizgisi)
8. `Field` (etiket + giriş + hata + yardım), `TextInput`, `TextArea`, `NumberInput`, `Select`, `Toggle`, `Radio`/`RadioGroup`, `Slider`, `OtpInput` (kod/PIN)
9. `Dialog`/`Modal` (odak tuzağı), `Toast`, `Tooltip`, `Tabs`, `Menu`
10. `Banner` (bilgi/uyarı/hata, `role` doğru) · 11. `Skeleton` (durağan) · 12. `EmptyState`
13. `Icon` (sprite; ✓ ✕ kilit saat, bağlantı, ses) · 14. `VisuallyHidden` · 15. `LiveRegion`

**Marka ve kimlik**
16. `SorlaWordmark` · 17. `SorlaMark` · 18. `LogoPlate` (otomatik levha, K11) · 19. `CancellationLines` (iptal çizgisi deseni)
20. `ShapeSprite` + `Shape` (10 şekil, dolu/halka)
21. `Stamp` (grup pulu: şekil + numara + renk, boyut sm/md/lg/xl; perforasyon) · 22. `StampSlot` (boş yuva)
23. `GroupTag` (pul + ad, taşma kuralı) · 24. `AnswerProgressStrip` (cevap veren gruplar yuvaları)

**Oyun**
25. `TimerRing` (display) · 26. `TimerBar` (play) · 27. `TimerReadout` (host) — hepsi tek `useServerCountdown(deadline)` hook'u kullanır
28. `QuestionBlock` (metin, kademe, görsel) · 29. `FitText` (uzunluğa göre `font-size/wdth` kademesi, ölçüm ile; yalnız belirtilen kademeler)
30. `OptionTag` (etiket şerit; durumlar: idle, selected, locked, correct, wrong, disabled) · 31. `OptionGrid` (2–6 şık düzeni)
32. `RevealMark` (✓/✕, desen) · 33. `VerdictStamp` (DOĞRU, SÜRE DOLDU, KİLİTLENDİ)
34. `PickedByRow` (şıkkı seçen pullar) · 35. `ScoreDelta` (+10 çipi, ▲2 sıra farkı)
36. `ScoreboardList` (FLIP, tek/iki sütun, geçiş çizgisi) · 37. `Podium`
38. `StageCard` (etap girişi/kapanışı; istemci türetmesi) · 39. `LobbyJoinCard` (adres + kod biçimi örneği + `/play` QR'ı; gerçek kod yok) · 40. `QRCode` (sessiz alan ve yeterli büyüklük)

**Host**
41. `ControlBar` (birincil + ikincil eylem, devre dışı nedeni) · 42. `ShortcutHint` + `ShortcutHelp` (`?` paneli) · 43. `HoldButton`
44. `GroupStatusList` (20 satır, ✓, seçim görünürlüğü yalnız host) · 45. `ManualAnswerPicker` (host-cevap modu)
46. `EventLog` · 47. `ConnectionIndicator` · 48. `PinDialog` (6–8 hane, 423 kilit mesajı) · 49. `PlayersToggle` (`set_players_enabled`; etkin cevap modu salt okunur çip)

**Play**
50. `JoinForm` (grup kodu) · 51. `IdentityBar` (pul + ad + puan) · 52. `PlayOption` (72 px, damga) · 53. `SubmitStatusBar` · 54. `ResultSheet` · 55. `ConnectionBanner`

**Studio**
56. `StudioShell` (gezinme + paneller) · 57. `QuestionEditor` (TR/EN sekmeli, karakter sayacı) · 58. `OptionEditor` (2–6, doğru şık)
59. `FitPreview` (gerçek bileşenlerle display/play, TR/EN yan yana) · 60. `ThemeEditor` · 61. `ContrastReport` (S1–S3 zorunlu + K1–K12 öneriler) · 62. `GroupIdentityPicker` (renk anahtarı + şekil + dolgu)
63. `LogoUploader` · 64. `SoundSlotTable` + `AudioPreview` · 65. `FileDropzone` (tür/boyut doğrulama mesajları)

**PC hizalaması için eklenenler**
71. `PausedBadge` (display/play "DURAKLATILDI") · 72. `TieNotice` (display eşitlik) + `TieResolutionPanel` (host) · 73. `HostLinkNotice` (`host_connected:false`) · 74. `AbortedView` · 75. `PlayersDisabledView` (play) · 76. `StartOverlay` (display "Başlat" katmanı)
77. `HostActionMenu` + `ReasonDialog` (skip, void, rekey, override/delete, reverse) · 78. `ScoreAdjustDialog` (manuel puan) · 79. `GroupCodeCard` (yazdırma kartı) · 80. `DisplayKeyCard` (display bağlantısı oluştur/iptal)

**Altyapı (görünmez)**
66. `ThemeProvider` (`data-theme`, `data-screen`, tema → token eşlemesi, istemci türetmeleri) · 67. `MotionProvider` (`data-motion`, azaltılmış hareket) · 68. `AudioProvider` (Web Audio, yalnız display, `version` ile kopya önleme) · 69. `groupTokens()` üretici (bölüm 3.1.4), `contrast()` ve `autoFix()` yardımcıları (bölüm 4.3; `autoFix` yalnız studio önerisi) · 70. `useServerClock` (sunucu zaman damgası farkı)

---

## 11. Kaçınılacaklar

**TV yarışması klişeleri:** lacivert-altın palet; altın/parlak sarı vurgu; altıgen şıklar; spot ışığı ve ışın huzmeleri; bokeh/parıltı/lens flare; dramatik "gerilim" müziği ve "tan-tan" jingle'ları; yaklaşan kamera/üç boyutlu dönen sahne; yıldız patlaması; konfeti ve havai fişek.

**Genel "AI/SaaS" görünüm:** mor/lavanta-mavi gradyanlar, mesh gradyan, "blob" şekiller, cam efekti/blur kartlar, parıltılı kenar çizgisi, yumuşak yaygın gölge, aşırı yuvarlak büyük kartlar, kart içinde kart, ikon ağırlıklı özellik ızgarası, emoji süsleme, jenerik "hero + 3 sütun".

**Erişilebilirlik ve içerik hataları:** yalnız renkle anlam; kırmızı/yeşil tek ayırıcı; 40 px altı display yazısı; ince (≤ 2 px) çizgi ve açık gri metin projeksiyonda; `outline: none`; sayaçta her saniye ekran okuyucu anonsu; yanıp sönen/saniyede 3+ parlaklık değişimi; yalnız ses ile bildirim.

**Sistem hataları:** bileşende sabit renk/piksel/ms; yarıçap ve gölge karışımı (yumuşak + sert); damgadan başka eğim; yönetici renginin doğrulamasız uygulanması; tarayıcıya güvenip `text-transform: uppercase` ile Türkçe `i/İ`; `latin-ext` yazı alt kümesini düşürmek; `width` ile sabit düğme genişliği; metni kırpmak (yerine kademe/ellipsis kuralı); doğru cevaba dair herhangi bir ipucunu (sınıf, `aria-label`, `data-*`, `title`, stil) `revealed` öncesinde DOM'a koymak; istemci saatine göre süre kararı vermek; resme açıklama/altyazı yazmak (görsel kendi başına durur); animasyonlu ekran görüntüsü yerine canlı bileşen kullanmamak.

**Metafor sınırı:** pul/damga temasını taklitle (eskiz mektup, "vintage" doku, kağıt grenli filtre, gerçek posta ikonları, kuş/zarf resimleri) süslemek yasak; metafor yalnız şekil (perforasyon), hareket (damga) ve çizgi (iptal) olarak kullanılır, doku/gren/skeuomorfik gölge eklenmez.
