# Sorla — Görsel Kimlik ve Tasarım Dokümanı

Sürüm 1.2 · 2026-12-05 · Kapsam: display, host, play, studio · Diller: TR, EN

Bu belge görsel kimliğin tek kaynağıdır. Frontend yalnızca buradaki tokenları ve bileşenleri kullanır; bileşende sabit renk, sabit piksel yazı boyu veya sabit süre yazılmaz. Durum adları `docs/PROJECT_CONTEXT.md` §4.1'deki durum makinesiyle birebirdir (`lobby`, `question_shown`, `answering`, `paused`, `locked`, `revealed`, `scoreboard`, `stage_results`, `finished`, `aborted`); yeni sunucu durumu tanımlanmaz. Bu belgedeki "görünüm adları" (ör. `closing`, `stage`, `offline`) sunucu durumu değil, istemci türetmesidir ve bölüm 5.0 tablosunda PC durumlarına bağlanır. Veri sözleşmesi (alan adları, hata kodları, sınırlar) PC'dedir; çelişkide PC kazanır. Yalnızca şunlar DS otoritesindedir ve PC bunlara uyar: grup şekil/dolgu/renk kimlikleri (bölüm 3.1.4), ses yuvaları (bölüm 7.1), yerleşik yazı tipi anahtarları ve tema → CSS token eşlemesi (bölüm 3.2, 4.2).

Renk değerleri ve kontrast oranları bu belge yazılırken OKLCH'den sRGB'ye çevrilip WCAG 2.x göreli parlaklık formülüyle hesaplandı; yazı tipi kapsamı `@fontsource` 5.3.0 paketlerindeki `unicode-range` bildirimlerinden doğrulandı (bölüm 3.2).

---

## 1. Konsept ve gerekçe

### 1.1 Seçilen metafor: **Pul ve damga** (posta pulu albümü, postane damgası)

Sorla'nın dünyasında her şey bir posta nesnesidir:

| Oyundaki şey | Görsel karşılığı |
|---|---|
| Grup | Bir **pul**: delikli (perfore) kenarlı, kendi rengi, kendi şekli, numarası |
| Oyun/etap | Bir **albüm sayfası**; grupların pulları sayfaya yapıştırılır |
| Şık (A, B, C, D) | Bir **etiket**: sol kenarında harf pulu olan, yumuşak köşeli, pul gölgeli kâğıt şerit (onaylı prototip, 2026-12-06) |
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
4. **Düz, sert, baskı.** Bulanık gölge, parıltı, gradyan, cam efekti yok. Gölge = sert ofset. Yüzeyler düz. Uygulama ekranları (stüdyo, host, giriş sayfası, sürüm notları, katılım, lobi beklemesi) bundan ayrılır: nötr zemin, ince kontur ve kartın sol üst köşesinden sönen hafif ışık (bölüm 5.4).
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

İki tema: **Kâğıt** (açık; `data-theme="paper"`) ve **Mürekkep** (koyu; `data-theme="ink"`). Varsayılanlar: display = Kâğıt (aydınlık sınıfta projeksiyon ışığı koyu zemini yıkar; mürekkep-kâğıt kontrastı en güvenlisi), host = Mürekkep (loş salonda göz yormaz), play, giriş sayfası ve sürüm notları = sistem tercihi, studio = Kâğıt (onaylı prototip; koyu sistemde de açık kalır, 2026-12-06). Özel temada tek palet vardır; `data-theme` seçimi bölüm 4.2'dedir.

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

Doğru ve yanlış renkleri aynı parlaklık bandında olduğundan ayrımı **renk taşımaz**: doğru = dolu zemin + onay işareti (✓) + kalın kontur + öne kalkma (ekran okuyucu için gizli "Doğru" metni); yanlış = çapraz çizgi deseni + (✕) + ince kesikli kontur + soluk metin. (Bölüm 5.1.5)

#### 3.1.2 Marka (yönetici DEĞİŞTİREBİLİR: tema anahtarları `primary`, `on_primary`, `accent`)

| Token | Tema anahtarı | Kâğıt varsayılan | Mürekkep varsayılan |
|---|---|---|---|
| `--c-accent` | `primary` | `oklch(0.55 0.19 38)` `#C33C00` ("mühür turuncusu") | `oklch(0.72 0.17 45)` `#F97C3D` |
| `--c-on-accent` | `on_primary` | `#F6EFE3` (Kâğıt `paper`) | `#17130E` (Mürekkep `paper`) |
| `--c-accent-2` | `accent` | `#C33C00` (varsayılanda `primary` ile aynı) | `#F97C3D` (aynı) |

`--c-accent / paper` = 4.63 : 1 (Kâğıt), 7.02 : 1 (Mürekkep). `primary` (`--c-accent`): birincil buton dolgusu, odaklanmış seçim işareti, damga halkasının dolu kısmı. `accent` (`--c-accent-2`): etap numarası, logo levhası kenarı, "yeni belirdi" konturu (bölüm 6). İkisi de metin gövdesi ve zemin değildir. Altı tema anahtarının tümü zorunludur (PC §3.4); yerleşik temalar yukarıdaki varsayılanları kullanır.

Varsayılan vurgu bilerek lacivert/altın/mor değildir; "mühür turuncusu" kâğıt zeminle sıcak uyumlu ve projeksiyonda kırmızıya göre daha az yıkanır.

#### 3.1.3 Zemin tonu (studio hazır renkleri; kayıtta yalnızca hex)

Tema `background` ve `surface` değerlerini hex olarak saklar (PC §3.4); "ton" kavramı yalnızca studio kolaylığıdır. Hazır bir ton seçilince studio OKLCH'den hex üretip iki alanı doldurur (`background` L 0.955, `surface` L 0.92; Mürekkep karşılığı aynı hue ile L 0.19 / 0.25) ve ton adı saklanmaz. Hazır tonlar: Krem (85°, c 0.018, varsayılan), Beyaz-gri (95°, c 0.004), Nane (165°, c 0.02), Gök (230°, c 0.02), Pembe (15°, c 0.02), Gri-kâğıt (70°, c 0.008). Özel hex serbesttir; kontrast kuralları bölüm 4.3'tedir.

#### 3.1.4 Grup renkleri ve şekilleri: 20 renk × 20 şekil+dolgu = 400 kimlik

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
- **Varsayılan eşleme** (studio yeni gruba sıradaki boş kimliği verir; i = 0 tabanlı kimlik sırası): renk `team-(i+1)`, şekil = `i mod 10`, dolgu = `i < 10 ? solid : ring`. Studio kimlik seçicisi renk ve şekil+dolguyu ayrı ayrı seçtirebilir; aynı quiz'de çift tekrar kuralı PC §3.6'dadır.
- **20'den fazla grup (açık girişte 100'e, hazır gruplarda 40'a dek):** benzersiz olan renk değil, (renk, şekil, dolgu) üçlüsüdür; renk ve şekil tek başına tekrar eder. Kimlik i için `c = i mod 20` rengi, `k = (c + ⌊i/20⌋) mod 20` şekil+dolgu sırasını verir: ilk 20 grup varsayılan eşlemeyle aynıdır, sonraki her 20'lik turda şekil renge göre bir adım kayar. Aynı renkli iki grup şekilde ayrılır; kesin ayırt edici numaradır.
- **Grup numarası** renk veya şekil sırasından değil `StageTeam.position` değerinden gelir (etap içi sıra, 1…100); aynı grup başka etapta başka numara alabilir. Şekil + renk kimliği etaplar arası sabittir.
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

#### 3.1.5 Şık kimlikleri: harf + renk + şekil (play düğmeleri ve display şık etiketleri)

Play ekranında soru ve şık metni yoktur (PC §5, karar K5); oyuncu şıkkı display'de okur, telefonda aynı **kimliği** taşıyan düğmeye basar. Bu yüzden her şık konumunun oyun boyunca sabit bir kimliği vardır (tablo Sorla görünümü içindir; öteki stiller §4.1a) ve display'deki şık etiketinin harf pulu ile play düğmesi birebir aynı harf + renk + şekli gösterir.

| Konum | Harf | Renk anahtarı (grup paletinden, bölüm 3.1.4) | Şekil | CSS |
|---|---|---|---|---|
| 0 | A | `team-4` (mavi) | ▲ `triangle` | `data-opt="0"` |
| 1 | B | `team-3` (turuncu) | ◆ `diamond` | `data-opt="1"` |
| 2 | C | `team-2` (yeşil) | ● `circle` | `data-opt="2"` |
| 3 | D | `team-1` (pembe-mor) | ■ `square` | `data-opt="3"` |
| 4 | E | `team-9` (açık mavi-mor) | ★ `star` | `data-opt="4"` |
| 5 | F | `team-8` (kahve) | ✚ `plus` | `data-opt="5"` |

- Kimlik üç ipucudur: **harf** (birincil, her zaman yazılır), **şekil** (renk körlüğü güvencesi), **renk** (yardımcı). Renk tek başına anlam taşımaz (ilke 3).
- Renk değerleri grup paletinin aynı `groupTokens()` üreticisinden gelir (yeni ham renk yok); `--opt-color`, `--opt-on` değişkenleri `data-opt` ile yazılır. İlk iki şık mavi/turuncu çiftidir (en yaygın renk körlüğü türlerinde ayrışır).
- Kahoot'un kırmızı/mavi/sarı/yeşil paleti ve sırası **kopyalanmaz**; şık şekilleri delikli pul içinde, düz kâğıt üstünde çizilir.
- Şıkkı seçen grupların gösterildiği yerde (display `revealed`) grup pulları şık kimliğinden ayrı tutulur: şık kimliği etiketin solunda büyük, grup pulları satırın altında küçüktür (bölüm 5.1.5).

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
| `nunito`, `lexend`, `lora`, `fredoka` | Hazır yazı tipleri (yuvarlak, kolay okunur, tırnaklı, eğlenceli); tek liste `src/lib/fonts.ts` | `@fontsource` 5.3.1, OFL; `latin` + `latin-ext`; yalnız kullanılınca iner; `wdth` ekseni yok; italik tarayıcı eğimiyle |
| `custom` | Yönetici yüklemesi: `font_regular` (zorunlu), `font_bold` | her dosya ≤ 2 MiB (PC §9.6); `wdth` ekseni yok; mono rolü Plex Mono kalır |

- **Soru başına yazı tipi** (`Question.font`): `theme` (varsayılan), `system` ya da hazır tiplerden biri. Yalnız display'de soru, şık, pasaj ve açıklamaya uygulanır; mono etiketler ve çerçeve temada kalır.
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

Onaylı prototiple hizalı yumuşak köşe (karar 2026-12-06, THEME_AUDIT K-A2); her ekranda aynı ölçek:

| Token | Değer | Kullanım |
|---|---|---|
| `--r-0` | 0 | pul ve etiket (kesik köşeli öğeler) |
| `--r-1` | 8px | düğme, giriş alanı, çip, menü öğesi, `kbd` |
| `--r-2` | 12px | kart, panel, diyalog, açılır menü, play ana düğmeleri |
| `--r-pill` | 999px | yalnız durum çipi ve dil hapı |

Şık etiketi kesik köşe değil `--r-2` yumuşak köşe ve `--shadow-stamp` taşır (`clip-path` gölgeyi keserdi; prototip, 2026-12-06). Yönetici yarıçapı değiştiremez.

### 3.5 Gölge ve kontur

Yumuşak gölge yok. Sert ofset ("baskı kayması"):

| Token | Değer | Kullanım |
|---|---|---|
| `--shadow-stamp` | `0.25rem 0.25rem 0 0 var(--c-ink)` | pul, etiket, kart, panel, birincil düğme, açılır menü, diyalog; her ekranda, host dahil (display: 0.375rem) |
| `--shadow-press` | `0.0625rem 0.0625rem 0 0 var(--c-ink)` | basılı düğme |
| `--shadow-lift` | `0.375rem 0.375rem 0 0 var(--c-ink)` | birincil düğme hover (host/studio) |
| `--bw-1` | 1.5px (display 0.125rem) | ince kontur |
| `--bw-2` | 2px (display 0.1875rem) | ana kontur: düğme, alan, kart, panel, pul çerçevesi; host dahil (onaylı prototip, 2026-12-06) |
| `--bw-3` | 3px (display 0.28125rem) | vurgu: play giriş alanı/düğmesi, seçili/doğru şık |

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
| `--ease-spring` | `spring(1, 100, 15)` → derlemede `linear()` (%2,7 aşma); bilmeyen tarayıcıda `cubic-bezier(0.34, 1.45, 0.64, 1)` | hafif aşan yay: doğru şık, şık dağıtma, puan tablosu |
| `--ease-linear` | `linear` | yalnız süre halkası |

Yay eğrisini `vite.config.ts` içindeki eklenti `spring-easing` paketiyle derlemede üretir; tarayıcıya kütüphane inmez. JS animasyonları (WAAPI) eğriyi aynı tokendan okur.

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
    --bw-1: 1.5px; --bw-2: 2px; --bw-3: 3px;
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
    --bw-1: .125rem; --bw-2: .1875rem; --bw-3: .28125rem;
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

### 4.1 Tema galerisi ve yönetici ne değiştirebilir

Tema, quiz'lerden bağımsız ve yeniden kullanılabilir bir `Theme` kaydıdır (PC §3.4); quiz `theme_id` ile bir tema seçer, NULL ise yerleşik Sorla teması (bu belge) geçerlidir. Oyun, açıldığı andaki quiz temasını kullanır.

**Galeri + birkaç ayar (stüdyo "Temalar" ekranı, bölüm 5.4):** yönetici çoğu zaman renk alanlarıyla uğraşmaz. Ekran iki katmanlıdır:

1. **Galeri:** üstte "Temalarım", altında yedi hazır tema: Sorla ve altı güçlü stil (4.1a). Kart, gerçek soru sahnesinin durgun küçük hâlidir; logo varsa üstünde durur. Sorla kartında yedi hazır renk seçilir: Kâğıt (varsayılan), Mürekkep, Defter, Kum, Gece, Nane, Tuğla. Renkler istemcidedir (`themeCatalog.ts`) ve S1–S3 ile K4–K6 eşiklerini geçer (birim testi). Güçlü kartlar sunucudaki sistem temasından gelir; eski ses paketi temaları (Sade, Egzotik, Gerilim, Kalem) galeride görünmez. Karta basmak **tanıtım penceresini** açar (5.4).
2. **Düzenleyici** (`/studio/themes/new`, `/studio/themes/:id`): ad ve Kaydet üstte, gerçek sahne (5.4) yanda, telefonda üstte sabit durur. Sorla'da dört sekme:
   - **Renk:** yedi hazır renk ve **ana renk** (`primary`; `on_primary` zemin/metin arasından en yüksek kontrastlıdır). Bir eşik tutmazsa kısa uyarı çıkar. "Gelişmiş": öteki beş renk ve kontrast raporu (4.3).
   - **Yazı:** `font_family`: yerleşik anahtarlar ya da yüklenen `woff2`.
   - **Görseller:** `logo` ve `background_image` (arayüzde "Kapak görseli").
   - **Ses:** beş paket (7.5); "Gelişmiş": 13 yuva tek tek.
3. **Güçlü temada** sekme yoktur, yalnız Görseller bölümü vardır (4.1a). Hata hangi sekmedeyse o sekme işaretlenir, açılır ve alan odaklanır.

Kayıt verisi değişmez: galeri ve "birkaç ayar" yalnız arayüz katmanıdır, sunucuya yine PC §3.4'teki altı renk, `font_family` ve varlıklar gider. "Değiştirebilir" tablosu bu alanlarla sınırlıdır.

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
| Grup şekilleri ve numaralandırma; şık harfleri (şık şekli ve rengi stile bağlıdır, §4.1a) | renk körlüğü güvencesi, basılı kartlar |
| Doğru/yanlış/uyarı renkleri ve simgeleri | anlam tutarlılığı |
| Yarıçap, gölge, kontur kalınlığı | görsel dil |
| Hareket süreleri/eğrileri | okunurluk |
| Boşluk, ızgara, güvenli alan | taşma güvencesi |
| Odak halkası rengi ve kalınlığı | erişilebilirlik |
| Yerleşim ve bileşen yapısı | frontend sözleşmesi |

**Tema stili muafiyeti (karar 2026-12-22, "Görünüm sürümü"):** yeni tema stilleri bölüm 6 ve 11'deki **görsel yasaklardan** (gradyan, parıltı, doku, yumuşak gölge, konfeti vb.) ve yukarıdaki "yarıçap, gölge, kontur" ile "hareket" sabitlerinden muaftır. Muafiyet yalnız o temanın stilinde geçerlidir; Sorla'nın kendi teması aynı kalır; uygulama ekranları 5.4'teki görünümü kullanır. **Erişilebilirlik ve sistem kuralları hiçbir temada gevşemez:** kontrast (4.3), odak, renk dışı işaret, projeksiyonda en küçük punto, azaltılmış hareket, saniyede en çok 3 parlaklık değişimi, cevap sızıntısı yasağı.

### 4.1a Tema stilleri

Stil (`theme.style`, PC §3.4) renkten bağımsız görünüm katmanıdır: köşe, kontur, gölge, başlık ve rakam yazısı, hareket ve display arka planı. `stamp` Sorla'nın kendi görünümüdür. Stil paketi tek klasördür: `frontend/src/themes/<stil>/style.css` ve isteğe bağlı `Backdrop.tsx`; paket yalnız o stil seçilince iner. Paket inene dek, inemezse ya da stil tanınmıyorsa `stamp` kalır.

- **Uygulama:** etkin stil `<html data-style="<stil>">` olarak yazılır (`lib/theme.useThemeOverride`); stüdyo önizlemelerinde aynı öznitelik önizleme kutusundadır (`DisplayFrame`). Bütün kurallar `[data-style='<stil>']` altındadır.
- **Hareket rolleri:** bileşenler keyframe'i değil rolü bilir: `d-wipe-*`/`d-intro-*` (soru geçişi), `d-deal` (şık dağıtma), `d-settle` (kilit), `d-rise`/`d-fall`/`d-shake` (cevap açılışı), `d-enter`, `d-stamp`, `d-lead` (giriş, damga, yeni lider), `d-pulse`/`d-lock-thud` (geri sayım), `d-stage-turn`, `page-step`. Stil bu sınıfların animasyonunu ezer; süreler `useQuestionIntro` ile eş kalır (kart 700 ms'de ekranı örtmüş, 2000–2650 ms arasında kalkıyor olmalı).
- **Yazı:** gövde (soru, şık) her zaman temanın `font_family`'sidir. Stil yalnız başlığa (`--f-title`, `font-title`) ve rakam/etikete (`--f-mono`) dekoratif yazı verebilir; yazı tipi `latin-ext` içerir (ğ, ş, ı, İ).
- **Şık şekli ve rengi (karar 2026-12-22):** her stilin kendi altı şekli (`themes/optionShapes.ts`) ve altı rengi (`themes/options.css`, `data-opts`) vardır; harf değişmez. İkisi stil paketinin dışındadır: paketi inmeyen telefon da ekranla aynı kimliği gösterir. Host panelindeki şık renkleri de oyunun stilini izler. Eşik: harf ≥ 4.5:1; A–D renkleri normal, protan, döteran ve tritan görüşte ayrışır (`options.test.ts`).
- **Ezilemeyenler:** şık harfi, grup pulu (basılı kartlarla aynı kalır), doğru/yanlış/uyarı ve odak renkleri, yerleşim, güvenli alan.
- **Sınırlar:** yalnız `transform`, `opacity`, `stroke-dashoffset` animasyonlanır; hareket `prefers-reduced-motion: no-preference` içinde yazılır; cevap açılmadan doğru şıkkı ele veren sınıf ya da sıra yoktur. `themes.test.tsx` ilk ikisini ve kapsamı her pakette denetler.
- **Güçlü stiller bütündür (karar 2026-12-22):** `stamp` dışındaki stilin rengi, yazısı ve sesi hazır temanınkidir ve değişmez; hesap yalnız ad, logo ve kapak görseli ekler. Stil kayıttan sonra değişmez. Kural sunucudadır (PC §3.4, `theme_locked`).
- **Kapsam:** play ilk soruyla birlikte stilin köşe, kontur, yazı ve sayfa geçişini alır, arka planını almaz. Uygulama ekranları (5.4) stil almaz.
- **Güncelleme:** stilin rengi ya da yazısı `cmd/seed/sounds.go`'da değişirse `seed sound-packs` kurulu sistem temasını ve hesap kopyalarını eşitler.
- **Stüdyo:** stil düzenleyicide seçilmez; galerideki karttan gelir (5.4).

| Stil | Kart ve çizgi | Yazı | Hareket | Zemin |
|---|---|---|---|---|
| `minimal` | uygulama ekranlarının görünümü (5.4) sahnede: ince konturlu, geniş köşeli kart, köşeden sönen ışık (soruda turuncu), yumuşak gölge | temanın yazısı | yalnız solma ve 8 px kayma, 180 ms | düz |
| `chalk` | soru ahşap çerçeveli tahta; şık elle çekilmiş çift tebeşir çizgisi, harf tebeşir lekesi (`d-letter`) | başlık ve soru numarası Caveat | soru soldan sağa yazılır, geçişte silgi, doğru şık tebeşirle çevrilir (`d-mark`) | silinmiş tebeşir izi (tek SVG, durağan) |
| `cyberpunk` | köşesi kesik kart; soru macenta, şık camgöbeği çizgi; harf eğik levha | başlık ve soru numarası Chakra Petch | şık soldan çizgi gibi gelir; numara bir kez iki kısa kayma yapar (parlaklık değişmez) | tarama çizgisi, iki köşede ışık (durağan) |
| `arcade` | köşesinden bir piksel eksik kutu; soru çift çerçeve; harf kabarık düğme | başlık, rakam, etiket Jersey 15 | bütün eğriler `steps()`; şık 8 karede düşer; final başlığı `podium.title_arcade` | seyrek piksel yıldız (durağan) |
| `studio` | parlak kart, kalın beyaz çerçeve; soru bordo ekran; harf ışıklı düğme | başlık ve soru numarası Archivo Black | soru perdeyle açılır; şıklar sırayla ışıklanır; spot doğru şıkka kayar (yalnız cevap açılınca) | iki spot, sahne zemini (durağan) |
| `space` | kapsül şık, ince yörünge çizgisi; harf halkalı gezegen | başlık, rakam, etiket Space Grotesk | şık yörüngeden döner; geçişte kartın içinden geçilir; son 3 sn roket (`d-timer[data-last]`); finalde yıldız haritası | yıldızlar 240 sn'de bir tur kayar (tek katman, `transform`; hafif modda ve azaltılmış harekette durur), gezegen ufku |

Her stil için seed bir hazır tema açar (`cmd/seed/sounds.go`); renkleri orada durur, S1–S3 eşikleri seed testiyle denetlenir.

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
- **Sabit anlamsal renkler:** `--c-ok/--c-bad/--c-warn/--c-focus` temadan gelmez. `data-theme` (`paper`/`ink`) tema `background` göreli parlaklığı ≥ 0.4 ise `paper`, değilse `ink` olur; bu seçim sabit anlamsal renklerin ve grup paletinin hangi setini kullanacağını belirler. Özel temada bunu `color-scheme` ile `--lightningcss-light/dark` yazar: derleme `light-dark()`'ı bu iki değişkene çevirir.
- **Kapsam:** özel tema yalnız **display ve play**'e uygulanır; play temayı ilk soruyla alır, katılım ve lobi beklemesi uygulama görünümündedir (5.4). Host ve studio kromu yerleşik temada kalır (host Mürekkep, studio sistem tercihi); `HostState.theme` yalnızca host önizleme bölgesi içindir.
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
| (açık oturum yok: etaplar arası ya da `abort` sonrası; oyun açılışı ilk oturumu `lobby`'de açar) | "Sonraki etap bekleniyor" boş lobi | sıradaki etap + "Oturum aç" (`POST /host/game/sessions`) | PIN/kod girişi, ya da kimlik şeridi + "Soru bekleniyor" | 5.1.9, 5.2, 5.3 |
| `lobby` | etap girişi + lobi (QR kartı, açık girişte PIN; katılan pullar) | grup bağlantı durumları (açık girişte "Çıkar"), "İlk soruyu göster" | "Soru bekleniyor" | 5.1.1 |
| `question_shown` | soru + şıklar, halka dolu, "HAZIR" | önizleme (perdeli doğru şık), "Süreyi başlat" | "Ekrana bakın" + şık düğmeleri (yalnız harf/renk/şekil) devre dışı, "Süre başlamadı" | 5.1.2 |
| `answering` | halka azalır; `remaining_ms ≤ 5000` = **görünüm `closing`** | sayaç, canlı cevap listesi | şık düğmeleri etkin | 5.1.2, 5.1.3 |
| `paused` | halka donar, "DURDU" | "Sürdür" | şık düğmeleri devre dışı, "Duraklatıldı" | 5.1.3 |
| `locked` | "SÜRE DOLDU / KİLİTLENDİ" | "Cevabı aç (basılı tut)" | kilitli, kendi cevabın işaretli | 5.1.4 |
| `revealed` | doğru/yanlış damgaları, seçen gruplar | puan olayları, düzeltme | sonuç şeridi (+puan) | 5.1.5 |
| `scoreboard` | puan tablosu | "Sonraki soru" / "Etabı bitir" | sıran ve puanın | 5.1.6 |
| `stage_results` | etap sıralaması; eşitlikte "karar bekleniyor" | "Etabı kesinleştir" + eşitlik paneli | "Etap bitti, sonuç bekleniyor" | 5.1.7 |
| `finished` | etap kapanışı (ilerleyenler); son etapsa final | sonraki etap için oturum aç; son etapsa "Oyun bitti" ve özet (bölüm 5.2) | etap sonucu + sıran | 5.1.8 |
| `finished`, Büyük final (`final_view` = `curtain`…`first`) | perde → puan yarışı → 3. → 2. → 1. | sıradaki adım + "Podyuma geç"; gerçek sıralama | birinci açılana dek "Ekrana bakın"; sonra birinci "Kazandınız!", ötekiler kendi sonucu | 5.1.8, 5.2, 5.3 |
| `aborted` | "Oturum sonlandırıldı" | "Yeni oturum aç" | "Oturum sonlandırıldı" | 5.1.9 |

**İstemci türetmeleri (yeni sunucu durumu değildir):**
- `closing` = `answering` ve `remaining_ms ≤ 5000`.
- **Etap girişi/logo ekranı** = yeni etabın oturumu `lobby`'ye girerken display'in lobi görünümü ve geçiş animasyonu (bölüm 5.1.1, 5.1.8). **Oyun finali** = `finished` durumu ve etabın son etap olması (bölüm 5.1.8).
- `offline` = istemcinin kendi gerçek zamanlı akışının kopması (bölüm 5.1.9).
- `host_connected: false` göstergesi = display ve play yanıtındaki alan (bölüm 5.1.9, 5.3).
- `players_disabled` = play yanıtında şık düğmeleri yerine gelen alan (play soru ve şık metni hiç almaz, PC §5) (bölüm 5.3).

**Ortak uyarı sayfası** (`NoticePage`): bulunamayan sayfa, beklenmeyen hata, geçersiz eşleştirme, yetkisiz host ve oturumsuz büyük ekran aynı düzendedir: logo, ne olduğu, ne yapılacağı, varsa düğme. Uygulama görünümündedir (host'ta koyu); yazı ekran genişliğiyle büyür, telefonda 16 px'in altına inmez.

**Sekme adı** (`usePageTitle`): "Quizler · Sorla", "Host · Quiz adı · Sorla"; giriş sayfasında yalnız "Sorla". **Yükleme ekranı** uygulamanın beyaz/siyah zeminindedir (`index.html` `data-screen="home"`). **Paylaşım kartı** `public/og.png`, `node scripts/og-image.mjs` ile üretilir.

**Açılış sayfası** (`/`, onaylı taslak 2026-12-27): solda başlık, kısa tanıtım ve cevap şıkkı kılığında dört giriş (▲ Oyuna katıl, ◆ Stüdyo, ● Tanıtımı izle, ■ Nasıl kullanılır?); sağda kendi kendine oynayan canlı sahne: kâğıt temalı salon ekranı ve üstüne binen telefon. Sahne üç soru döner ve sunucuya gitmez; ziyaretçi telefondaki şıklara basabilir. Arkada grup şekilleri yağmur gibi akar, birikmez. Üstte "Hesap isteyin": stüdyo girişini istek formu açık olarak getirir (`/studio#hesap-iste`, bölüm 5.4); e-posta adresi alt bilgide kalır. 900 px'in altında tek sütundur, sahne altta kalır. Durdur düğmesi sahneyi ve yağmuru birlikte durdurur; azaltılmış harekette ikisi de durmuş başlar. Kod `features/landing/`; yağmurun koyuluğu `--rain-mix`.

Bölüm 5.1–5.3'te geçen "ekran adları" (bekleme, soru, kilitli…) yukarıdaki durumların tasarım karşılığıdır.

### 5.1 DISPLAY (projeksiyon, 16:9; 1920×1080 tabanlı)

Genel kural: tek ana mesaj, 80 px yatay ve 56 px dikey güvenli alan, kenar ızgarası 12 sütun. Zemin düz `paper`; arka plan deseni yalnız "iptal çizgileri" ve yalnız lobi/etap girişi ve final ekranında (bölüm 5.1.1, 5.1.8). Üst şerit sabit: sol = okul/kurum logosu levhası (yükseklik 4.5 rem), orta = "Etap 2 · Soru 7/12" mono 2.5 rem, sağ = PIN çipi. Cevap sayısı yalnız altta, grup yuvalarının yanındadır; üstte tekrarlanmaz.

#### 5.1.1 Etap girişi ve lobi (`lobby`)

Lobi aynı zamanda etabın giriş ekranıdır. İçeriği katılım moduna göre değişir (PC §3.3). Host açık girişte katılımı kapatınca PIN, adres ve QR kalkar; yerine "Katılım kapandı" başlığı ve "Yarışma birazdan başlıyor." yazılır, grup paneli kalır.

```
AÇIK GİRİŞ (join_mode = open)
┌──────────────────────────────────────────────────────────────────────────┐
│ [LOGO LEVHASI]                                     ┌──────────────────┐  │
│  Quiz adı                (--d-title)               │  [  QR  ]        │  │
│                                                    │  20 rem kare     │  │
│  KATILMAK İÇİN                                      │  sorla.msheker   │  │
│  sorla.msheker.dev/play   (mono 3.5rem)            │  .dev/play       │  │
│  PIN  482 913             (mono 7rem, accent-2)    └──────────────────┘  │
│                                                     QR kartı (sabit)      │
│  ┌─┐┌─┐┌─┐┌─┐  ← katılan gruplar: pul + ad, katıldıkça damgalanır          │
│  │●││■││▲││◆│     Mavi Kartallar · Yeşil Vadi · …                        │
│  └─┘└─┘└─┘└─┘                                                             │
│   7 grup katıldı                                                         │
└──────────────────────────────────────────────────────────────────────────┘

HAZIR GRUPLAR (join_mode = teams)
┌──────────────────────────────────────────────────────────────────────────┐
│ [LOGO LEVHASI]                                     ┌──────────────────┐  │
│  ETAP 1                  (mono 6rem, accent-2)     │  [  QR  ]        │  │
│  Eleme Turu              (etap adı, --d-title)     │  /play           │  │
│  KATILMAK İÇİN: sorla.msheker.dev/play             └──────────────────┘  │
│  Kartındaki kodu gir · ÖRNEK ABCD-EFGH                                   │
│  ┌─┐┌─┐┌─┐┌─┐┌┄┐┌┄┐┌┄┐┌┄┐   ← etabın grupları: bağlananın pulu damgalı,    │
│  │●││■││▲││◆││ ││ ││ ││ │     henüz bağlanmayan kesikli taslak            │
│  └─┘└─┘└─┘└─┘└┄┘└┄┘└┄┘└┄┘                                                 │
│   4 / 8 grup bağlandı                                                    │
└──────────────────────────────────────────────────────────────────────────┘
```

- **QR kartı (sabit boyut):** sağ üstte `surface` zeminli kart; QR **tam 20 rem kare** (1080p'de 320 px; ekran ne kadar büyük olursa olsun aynı oran), sessiz alan 2 modül, altında mono 2 rem adres. Kart ekranın en çok %30 genişliğini ve %45 yüksekliğini kaplar; hiçbir durumda lobiyi dolduracak kadar büyümez. Açık girişte QR `https://sorla.msheker.dev/play#p=<PIN>` taşır (taranınca PIN dolu gelir, oyuncu yalnız grup adını yazar); hazır modda yalnız `/play` adresini taşır (kod içermez; grup başına QR basılı kartta bulunur, bölüm 5.4 "Grup kartı").
- **Açık giriş:** PIN mono 7 rem, `--c-accent-2`, üç haneden sonra ince boşlukla (`482 913`); adres mono 3.5 rem. Katılan her grup için pul + ad (`GroupTag`) sırayla damgalanır (280 ms) ve `join` sesi çalar; ad 24 karaktere kadar tek satır. Önceden yuva yoktur; 20 gruba kadar 4 sütun × 5 satır, sayaç "N grup katıldı". Host bir grubu çıkarınca pulu kâğıt kayması ile (220 ms) kalkar; ses yok.
- **Hazır gruplar:** gerçek kod gösterilmez (PC §5.1); "ABCD-EFGH" statik bir biçim örneğidir ("ÖRNEK" mono 2.5 rem etiketiyle). Etabın `StageTeam` listesindeki her grup için bir yuva (sıra `StageTeam.position`); bağlanan grubun pulu yuvaya **damgalanır** (280 ms, bölüm 6) ve `join` sesi çalar; henüz bağlanmayan grup kesikli (`--c-line`, 0.125 rem) perfore taslak olarak görünür (adı yazılmaz). Sayaç "N / M grup bağlandı".
- **20 gruptan fazlası (açık girişte 100'e dek):** grup paneli adları bırakır; her grubun yalnız pulu (2.25 rem, ad ekran okuyucu etiketinde) sıkı bir ızgarada damgalanır, bağlanmayan pul soluk kalır. Izgaranın altında açık girişte "Son katılanlar" (en son katılan 6 grup), hazır gruplarda "Bekleyen: N grup" (henüz bağlanmayan ilk 6 grup; hepsi bağlanınca liste kalkar); pul + ad, 2 sütun. Sayaç aynı.
- Logo levhası bölüm 9.4; logo yoksa quiz adı levhada yazılır. Etap numarası `--c-accent-2`; açık girişte etap numarası yazılmaz (tek tur).
- **Zemin:** düz `paper`. Temada `background_image` varsa yalnızca lobi ve final ekranında zemin olarak girer, üstüne düz `paper` örtü (%85 opaklık, gradyan yok) biner; soru, süre, puan ekranlarında görsel kullanılmaz. Etap girişinde üst ve alt güvenli-alan bandında dalgalı iptal çizgileri bulunur (5 çizgi, 0.25 rem, `--c-line`, gerçek SVG deseni).
- **Lobi dışında PIN:** açık girişte geç katılım mümkün olduğu için (PC E44) soru, puan ve kilit ekranlarının üst şeridinde küçük "PIN 482 913" mono çipi (2.5 rem) durur; QR yalnız lobidedir.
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
- **Soru bloğu:** x 80→1440, y 168→488 (en çok 320 px yükseklik); metin `--d-question`, `font-stretch` otomatik 118 → 100 → 78 (bölüm 8.6).
- **Soru görseli (sabit kutu):** görsel varsa yerleşim değişir ve **kutu boyutu görselden bağımsızdır**: soru metni x 80→832, y 168→600; görsel kutusu x 864→1440, y 168→600 (**576×432 = 1080 yüksekliğin %40'ı; hiçbir durumda aşılmaz**), `object-fit: contain`, boşluk `paper-2` ile doldurulur (letterbox), kırpma ve büyütme yok, ince `ink` çerçeve ("çerçeveli fotoğraf pulu"); altyazı eklenmez. Şıklar 2×2 kalır, yükseklikleri 152 px'e iner (y 624→776 ve 792→944); süre halkası yerinde kalır. Kutu CSS'te oranla tanımlanır (`height: 40vh`, `aspect-ratio: 4/3`, `max-width` soru bloğu sınırı), 1080p dışı ekranlarda da aynı oranı korur. Studio görselin yönünü/çözünürlüğünü uyarır ama kutu değişmez.
- **Süre halkası:** sağ üst, 320×320 (20 rem). Dairesel çizgi kalınlığı 1.5 rem. Ortada sayaç `--d-hero` değil, 9 rem mono; 100 sn üstü süreler `m:ss` biçimindedir (6 rem).
- **Şıklar:** 2×2 ızgara, her biri 840×200; etiket = `--r-2` köşeli, `--bw-3` konturlu ve pul gölgeli şerit (doğru şık da gölgeli; yanlış/kilitli şık gölgesiz); sol 200 px harf pulu: şık kimliğinin rengi ve şekli + harf (A–D, en çok F; `--d-option`, mono 600; bölüm 3.1.5; play düğmeleriyle birebir aynı kimlik), sağ metin alanı. Şık sayısı 2 → tek sütun iki satır; 3 → 2+1 (üçüncüsü tam genişlik), 4 → 2×2; 5–6 → 2×3.
- **Cevap ilerlemesi şeridi:** alt, 20 yuvaya kadar; grup başına tek yuva (pul küçültülmüş 3 rem), cevap veren grubun pulu yuvaya oturur. **Hangi şıkkı seçtiği gösterilmez.** Yuva sayısı > 12 ise iki satır. Sağ üstte aynı bilgi sayı olarak ("14 / 20 yanıt").
- Soru metni/şık yazı tipi sığmazsa kademeli küçülme (bölüm 8.6) ve studio uyarısı vardır; gösterim sırasında yatay veya dikey taşma olmaz.
- **Sahne sabit kalır:** `question_shown`'dan `revealed`'a kadar soru, şık ve halka boyu değişmez. Durum yazıları halkaya biner, kilit simgesi/sayı, grup adları ve cevap şeridi için yer baştan ayrılır; yer kaplayan yeni öğe eklenirse sahne yeniden ölçeklenir (`e2e/display-layout.spec.ts` korur). Pasajlı soruda cevap şeridi halkanın yanındadır.
- `question_shown`: halka dolu, `ink` rengi; halkanın alt kenarına binen "HAZIR" damga çipi (mono 2.5 rem); cevap ilerlemesi şeridi boş (cevap kabul edilmiyor). `answering`: halka `--c-accent` ile azalır (sunucu `deadline_at` / `remaining_ms` değerinden hesaplanan kalan oran, `linear`); `add_time` süreyi uzatınca halka yeni orana animasyonsuz sıçrar (ilke 9). Sorunun sesi (varsa) display'de `question_shown`'a girişte bir kez çalar (bölüm 7).

Soru girişi (P-M2 prototipi, `docs/prototypes/motion-question-flow.html`): yeni soru `question_shown` ile gelince **soru geçişi töreni** oynar. Turuncu şerit önceki ekranı süpürür, arkasından numara kartı gelir: okul logosu (yoksa Sorla), "SORU", dev soru numarası damgalanır, halka yayılır. Kart kısa bir süre durur, ikinci şerit kartı götürüp soruyu açar (toplam 2.7 s). Ardından şıklar alttan kart gibi dağıtılır. "Şıklar süreyle birlikte gelsin" açıksa ekranda yalnız soru kalır (cevap şeridi de gizli), şıklar süre başlayınca dağıtılır; host'un birincil düğmesi "Şıkları göster ve süreyi başlat" olur. Tören yalnız soru değişiminde oynar; sayfa yenileme/yeniden bağlanmada ve `prefers-reduced-motion`'da yoktur (soru anında çizilir). Süre `question_shown`'da başlamadığı için tören host akışını bekletmez. Ekran okuyucu duyurusu gecikmez; soru sesi kart ekranı örttüğünde (0.7 s) başlar.

#### 5.1.3 Süre doluyor (görünüm `closing`) ve duraklatma (`paused`)

**Süre doluyor:** `answering` durumunda `remaining_ms ≤ 5000` iken istemci türetmesidir (sunucu durumu değildir).

- Halka rengi `--c-warn`, çizgi kalınlaşır (1.5 → 2.25 rem), halka çevresinde 5 **tik işareti** belirir (her saniye biri söner): renkten bağımsız ipucu.
- Sayaç her saniye bir "damga vuruşu" yapar (`scale 1.12 → 1`, 160 ms, `--ease-thud`); her saniye tik sesi (bölüm 7).
- Soru ve şık bloğu değişmez (dikkat dağıtma yok). Köşede yazı: "SON 5" mono 2.5 rem (TR) / "LAST 5" (EN), görsel olarak yalnız 5 sn.
- Flaş yok: arka plan sabit. Saniyede 1 vuruş; saniyede 3'ten fazla parlaklık değişimi hiçbir yerde olmaz.

**Duraklatıldı (`paused`):**

- Soru ve şık bloğu değişmez; halka **donar** (azalmaz), rengi `--c-ink-muted` olur ve ortasında sayacın yerine sabit kalan süre ile iki dikey çubuk (duraklat simgesi) görünür. Tik işareti ve tik sesi yoktur; `closing` içinde duraklatılırsa `warn` rengi korunur ama ses çalmaz.
- Halkanın alt kenarına binen "DURDU" çipi (mono 2.5 rem, `--c-warn` kenarlık). Çip **eğik değildir**: eğim yalnız damga öğelerindedir. Halka + simge + metin: renkten bağımsız.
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

- "SÜRE DOLDU" damgası (host `close` ile erken kilitlediyse, yani kilitlenirken `remaining_ms > 0` ise "KİLİTLENDİ") 2.5 rem mono yazı, halkanın üstüne basılır, 4° eğik, 280 ms oturur. **Eğim yalnız damga öğelerinde kullanılır (−4°)**, başka hiçbir yerde.
- Şıklar tıklanamaz görünür: kilit simgesi harf pulunun yanında; hover/odak yok (display etkileşimsiz).
- Boş (cevapsız) gruplar için yuva kesikli kalır; adı yazılmaz (grup adı listesi gerekmez, çünkü host panelinde var).

#### 5.1.5 Cevap açıldı (`revealed`)

```
│  ┌─────────────────────────────┐   ┌─────────────────────────────┐        │
│  │▌A  İstanbul, Vankulu Lügati │ ✓ │ B  Edirne, Kuran-ı Kerim ╱╱╱│ ✕      │
│  │   kalkık, kalın kontur      │   │ çapraz desen, soluk         │        │
│  └─────────────────────────────┘   └─────────────────────────────┘        │
│   Her şıkkın altında ilk cevap veren grupların şekli ve adı, kalanlar "+N": │
│   A: [● Mavi Kartallar] [■ Yeşil Vadi] … +5    B: [◆ Zirve]    C: —        │
```

- Doğru şık: dolgu `--c-ok` (açık: `#007742`), kontur `--bw-3` `--c-ink`, sol harf pulu yerine ✓ simgeli pul. Yazılı "DOĞRU" damgası yoktur (P-M1 prototipi, 2026-12-10): açılış hareketi "zincir tepkimesi"dir (bölüm 6). Yanlış şıklar eğilip düşer, doğru şık öne kalkar, çevresinden halka dalgası yayılır, tahta hafifçe sarsılır. Yazı: `--c-paper` / `--c-ok` ≥ 4.5 : 1 (açık 4.94, koyu 9.79).
- Yanlış şıklar: 45° çapraz çizgi deseni (`repeating-linear-gradient`, 0.125 rem çizgi, 0.5 rem aralık, `--c-line`), ✕ simgesi, yazı `--c-ink-muted`. Kart yarı saydamlaşır; bu bilinçli bir karardır (kullanıcı, 2026-12-27): dikkat doğru şıkta toplanır. Desen ve simge tek başına yeter; renk yardımcıdır.
- Seçen gruplar: şıkkın altında, **ilk cevap verenden başlayarak** (`answer_order`) en çok 5 grubun şekli (2.25 rem) ve adı (`--d-meta`, yazı genişliği %80); en çok 2 satır, sığmayanlar "+N" (son adla birlikte sarar). Tek satır yetiyorsa ikinci satır açılmaz; iki ad kalınca uzun ad "…" ile kırpılır. Yanlış şıklarda da aynıdır. Cevabı host giriyorsa sıra, giriş sırasıdır. Değer tahmininde doğruya en yakın 6 grup şekil + ad + tahminle, kalanlar "+N".
- Bu durum görsel olarak yalnız durum `revealed` olarak çekilince render edilir (anti-spoiler); öncesinde DOM'da doğru/yanlış sınıfı ya da `data-correct` yoktur.
- Doğru cevap açıklaması (varsa) şık ızgarasının altında tek satır, `--d-meta`, en çok 2 satır.
- Puan: doğru şıkkın üst kenarında bir kez "+10 puan" damgası (500 ms sonra belirir, `--dur-base`); ad başına tekrarlanmaz, "+N" ile karışmaz.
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
- **11–20 grup (iki sütun):** 1080p'de içerik alanı 10 satır × 92 px'e yetmez; iki sütunda satır sıkılaşır: sıra kutusu 2.75 rem, pul 2.5 rem, ad ve puan 2.5 rem (40 px, alt sınır).
- **20 gruptan fazlası:** tablo en çok 20 satır gösterir: ilk 20 sıra; etap sonucunda kesme çizgisi (ya da eşit blok) ilk 20'nin dışındaysa kesmenin çevresindeki 20 satır. Altta tek mono satır: "↑ ilk N grup yukarıda" / "+N grup daha · sıranız telefonunuzda" (play her grupta kendi sırasını gösterir); "Sıradaki: Soru …" aynı satırın sağında.
- Geçiş çizgisi ("ilk X grup geçer") puan tablosunda yoktur; yalnızca `stage_results` ve `finished` ekranlarındadır (bölüm 5.1.7, 5.1.8).
- Puan taşıma kapalıysa tabloda "bu etapta sıfırdan" mono etiketi.
- **Puanlar kapandı (Büyük final, PC §6.7):** tablo yerine ortada tek başlık "PUANLAR KAPANDI" (`--t-title`), altında "Sıralama oyunun sonunda açılacak" ve sıradaki soru satırı. Cevap açılınca (5.1.5) kimin bildiği görünür, "+puan" çipi yoktur. Son etabın sonuç ekranı (5.1.7) da budur.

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
- Host eşitliği iki yoldan çözer (PC §6.6): `finalize` ile elle karar (ekran `finished`'a geçer) ya da eşitlik turu (`start_tiebreak`).
- **Birincilik eşitliği (son etap):** ekran eşitliği söylemez. Tur başlayınca üst satır "Birincilik için eşitlik turu N" olur ve sorunun üstünde yarışan grupların pul şeridi durur; turdan sonra bu ekrana dönülür.
- Eşitlik kesme noktasında değilse (ör. 5. ve 6. eşit, K = 3) çip yoktur; eşit sıra numaraları (2, 2, 4) yine aynı numara olarak yazılır.

#### 5.1.8 Etap kapanışı, etap geçişi ve final (`finished`)

Üç görünüm vardır; hiçbiri yeni sunucu durumu değildir (istemci türetmesi, bölüm 5.0):

1. **Etap kapanışı** (`finished`, sonraki etap var): sıralama bölüm 5.1.7 düzeninde kesinleşmiş halde, eşitlik çipi olmadan. Geçen X pul "yeni albüm sayfasına" damgalanır (60 ms arayla; X ≤ 20 → en çok 1.2 s). Host sonraki etabın oturumunu açana dek ekranda kalır (otomatik geçiş yok). Ses: `stage`.
2. **Etap girişi** (yeni etabın oturumu `lobby`'ye girince): lobi ekranı (bölüm 5.1.1) yaprak çevirme ile gelir; eski içerik yukarı 100% kayar ve yeni sayfa aşağıdan girer, 1100 ms (`--dur-stage`). Ses: `stage`.
3. **Oyun finali** (`finished` ve etap son etap): Büyük final açıksa önce aşağıdaki adımlar, sonra podyum; kapalıysa doğrudan podyum.

```
┌──────────────────────────────────────────────────────────────────────────┐
│                          F İ N A L                                       │
│                                                                          │
│            ┌────┐                                                         │
│   ┌────┐   │ 1  │   ┌────┐         podyum: üç basamak, her basamak        │
│   │ 2  │   │ [●]│   │ 3  │         yüksekliği puan farkıyla orantısız,      │
│   │ [■]│   │Mavi│   │ [▲]│         sabit oranlı 3 yükseklik (%40/%29/%22)   │
│   │Yeşil   │Kartal  │Turuncu                                              │
│   └────┘   └────┘   └────┘                                                │
│   Altta: 4–20. sıralar tek satır pul şeridi (pul + ad + puan)             │
└──────────────────────────────────────────────────────────────────────────┘
```

- Sıra 3 → 2 → 1 olarak her birinin pulu **damgalanır** (800 ms ara, toplam `--dur-final` 2400 ms içinde); 1.'nin damgası "1" yazılı büyük daire iptal damgasıdır, 360 px. Ses: `final`.
- Basamak yükseklikleri puan ölçeğine göre değil sıraya göre (podyum alanının %40 / %29 / %22'si; 1080p'de pul + ad + puan başlığa taşmasın), böylece uzaktan sıra okunur. Basamak üstünde pul 9 rem, ad `--d-score`; 16 karakterden uzun ad 3 rem ve en çok iki satırdır, "…" ile kesilmez. Uzun ad ve 3'ten kalabalık alt şerit birlikteyse pul 6 rem, basamaklar %34 / %26 / %20 olur.
- Kalan sıralar şeridi 10. sıraya dek adı dar yazıyla (genişlik %80) tam yazar; gerisi "+N grup daha" ile sayılır.
- Konfeti, havai fişek, ışık efekti yok. Final ekranı hareketi yalnızca damga serisi ve iptal çizgilerinin yavaş (24 s döngü, 4 px) yatay kayması; azaltılmış harekette durağan.
- Beraberlik: aynı basamağa iki pul yan yana; ikisi de damga alır. Bir basamakta 3'ten fazla grup eşitse ilk 3 pul + "+N grup"; başlıktaki birinciler satırı en çok 5 ad yazar, gerisi "+N grup".
- **Büyük final adımları** (`final_view`, PC §6.7; yalnız ileri, host açar). Yenilenen sayfa aynı adımı girişsiz çizer:
  - **Perde (`curtain`):** `--c-accent` zemin bütün ekranı kaplayarak yukarıdan iner; "FİNAL" ve "Kazanan birazdan açıklanıyor". Sonraki adımda yukarı kalkar.
  - **Puan yarışı (`race`):** 20 sn. En çok 8 satır: pul + ad, grubun renginde çubuk, puan. Çubuk ölçeği yarış boyunca sabittir; sağ üstte "Soru N", sonunda "Puanlar kapandı". Son karede host geçene dek bekler.
  - **3. ve 2. (`third`, `second`):** başlık sıradır; o sıradaki grupların pulu damgalanır, altında ad ve puan. 4. ve sonrası ilk açılan sırayla altta şerit olarak gelir.
  - **1. (`first`):** ekranı kazananın rengi kaplar, ortada kâğıt kart: "BİRİNCİ", pul, ad, puan. Ortak birincilikte zemin grupların renklerine dik dilimlenir, başlık "BİRİNCİLER" olur. Yazı hep kâğıttadır, grup renginin üstünde yazı yoktur.
- **Özet bulguları** (`final_view`, PC §4.3): podyumdan sonra host sırayla açar; her biri tam ekrandır ve sonunda podyuma dönülür. Merak payı: önce ödülün adı ve altındaki kısa açıklama görünür, sonuç 1.8 s sonra `d-stamp` ile damgalanır; azaltılmış harekette hepsi hemen görünür. Yeni ses yoktur.
  - **En zor soru:** soru metni; 1.8 s'de şıklar (harf + şekil + renk), grup sayısı çubukları, ✓ + "Doğru" ve "N gruptan M grup bildi"; 3.6 s'de en çok seçilen yanlış şık ayrı bir an olarak: "5 grup C dedi!" (en az 2 grup seçtiyse). Görsel gösterilmez. Uzun içerik `FitToHeight` ile sığar.
  - **Şimşek** (en hızlı grup) ve **Durdurulamayanlar** (en uzun doğru serisi): pul + ad, altında ölçü. Eşitlikte en çok 5 grup, gerisi "+N grup".
- **Açık (DS-A2):** istemcinin etabın "son etap" olduğunu display yanıtındaki hangi alandan çıkaracağı PC'de tanımlı değildir; alan adı PC display DTO'sunda kesinleşince bağlanır.

#### 5.1.9 Hata, bağlantı ve iptal (`aborted`)

- **Bağlantı koptu (display'in kendi akışı):** son durum **solarak** (opaklık 0.55) kalır, tepede tam genişlik bant: `--c-warn` zemin, mono 3 rem, "BAĞLANTI KOPTU · YENİDEN DENENİYOR" + sayaç ("deneme 3"). Bant yükseklikten 7 rem yer kaplar, içerik altına itilmez (katman); `offline` sesi bir kez çalar. Doğru cevap hiçbir koşulda bu katmanda gösterilmez. Bağlantı gelince sunucudan tam durum çekilir (olaylar yalnız `changed` taşır), bant 220 ms'de kapanır.
- **Host bağlantısı yok (`host_connected: false`):** PC'ye göre host akışı 0'a düştükten 15 sn sonra alan `false` olur. Display küçük, içeriği örtmeyen bir gösterge çizer: alt orta, sayfanın alt kenar payında (içeriğe binmez, içerik onun için küçülmez), `surface` zeminli çip, `--c-warn` kenarlık, mono 2.5 rem, "Host bağlantısı bekleniyor" + duraklat benzeri bekleme simgesi (dönen animasyon yok). Ses yok. Süre ve durum **değişmez** (süre sunucuda işler); alan `true` olunca gösterge anında kalkar. Bu, display'in kendi bağlantı kopmasından ayrı bir göstergedir.
- **Oturum iptal edildi (`aborted`, son durum):** tam ekran `paper`; ortada 8 rem daire içinde "✕" iptal damgası (−4° eğik) ve altında "OTURUM SONLANDIRILDI" (`--d-title`), `--d-meta` satırında "Oyunun devamı için host bekleniyor". Puan/sıralama gösterilmez (iptal edilen oturumun puanı hiçbir sıralamaya katılmaz, PC §4.3). Ses yok. Host yeni oturum açınca display lobiye döner.
- **Sunucu hatası (sunum duruyor):** ortak uyarı sayfası (5.0): ne oldu, host'a ne yapılacak ("Host ekranını kontrol edin"). Teknik ayrıntı gösterilmez (iç hata istemciye gitmez; kural `CLAUDE.md`).
- **Yükleniyor:** pul iskeleti: aynı yerleşim, yazı yerine `paper-2` blokları; kayan/parlayan iskelet yok (durağan). 3 s'den uzun sürerse bandı göster.
- **Boş:** açık oturum yok (etaplar arası ya da `abort` sonrası: "Sonraki etap bekleniyor") = lobi yerleşimi, pul yuvaları boş.
- **Oyun bitti (`game_finished`):** son etabın final ekranı kalır; oyun `finished` olduktan sonra display yeniden yüklenirse düz "Oyun bitti" ekranı (PIN çipi yok).
- **Yetki:** display bileti geçersiz, kullanılmış ya da süresi dolmuşsa (`invalid_ticket`; bilet tek kullanımlık, 5 dk) ya da display oturumu iptal edilmişse (`revoked` olayı dahil) ortak uyarı sayfası (5.0): "Bu ekran için oturum bulunamadı" ve "Ekranı aç" yönergesi. Anahtar girme alanı yoktur. Sayfa yenilemede bilet yeniden gerekmez; `sorla.session.display` içindeki display token'ı kullanılır (PC §9.3).
- **Kısmi:** soru görseli yüklenmediyse görsel alanı kesikli çerçeveli pul + "görsel yüklenemedi" mono; soru ve şıklar etkilenmez.

#### 5.1.10 "O mu bu mu" (`versus`)

Üstte soru, sağında tur ("1. tur", "Yarı final", "Final") ve "Eşleşme 2 / 7". Puan, doğru şık ve yanıt çipi yoktur.

- **Tablo** (`question_shown`): tur başına sütun, geçerli eşleşme vurgu renkli kalın kenar ve gölgeyle; bay kesikli kenar ve "tur atladı"; kazanan ✓, kaybeden üstü çizili; belli olmayan yer "?". Turda 4'ten çok eşleşme varsa (9–16 girişin ilk turu) yalnız o tur iki sütunda, yanında yazısız küçük tablo.
- **Eşleşme** (`answering`, `paused`, `locked`): iki kart (A ve B renk + şekil, varsa görsel, ad), ortada süre halkası ve "mı?". Altta yanıt yuvaları ve "12 gruptan 7 grup oy verdi". Canlı sayım açıksa kartlarda yüzde, oy ve dolan çubuk.
- **Sonuç** (`revealed`): çubuklar yüzdeye dolar, kazanan kalkar ve "Kazanan" çipi alır, kaybeden solar; her kartta oy veren ilk 5 grup ve "+N". Kura ya da host kararı ortada yazar. Beraberlikte ortada "Berabere" / "Oy verilmedi" damgası, kazanan yoktur.
- **Şampiyon:** final sonuçlandığı anda tam ekran: görsel, ad, soru, oylar. Oyun yalnız oylamadan oluşuyorsa finalde podyumun yerini alır.
- **Ses:** tablo `question`, kilit `lock`, kazanan `correct`, şampiyon `final`; beraberlik sessizdir.

### 5.2 HOST (sunucu/yönetmen masası; bilgisayar klavye öncelikli ≥ 1024 px, telefon dikey ≥ 360 px)

Adres `/host/:gameId`. **PIN yoktur:** host oturumu yönetici girişinden türetilir (studio "Oyna" ya da "Devam"; PC §3.15) ya da bilgisayardaki host ekranının "Telefonu bağla" QR'ıyla (`/host/pair#t=<bilet>`) telefonda açılır (PC §9.3). Bilgisayar ve telefon **aynı anda** bağlı olabilir ve eşit yetkilidir (karar K4). Uygulama görünümünün (5.4) koyu hâli sabit; düğme ve alan sınıfları stüdyonunkidir, kontur bir ton açıktır. **Host'ta ses yoktur** (ses yalnız display'de, bölüm 7).

```
┌ Sorla · Yarışma adı  Soru 7/12            [Ekranı aç W] [Telefonu bağla] [Düzelt ve ayarlar M] [?] ┐
├ SORU ───────────────────────────────────┬ CEVAP GİRİŞİ  A–D yazar, ↑↓ gezer  [Tümü][Bekleyenler 10] ┤
│ Çoktan seçmeli · 10 puan · Cevabı giren │  1 ● Mavi Kartallar   [A][B][C][D] ✓                     │
│ Osmanlı'da ilk matbaa…                  │  2 ■ Yeşil Vadi       [A][B][C][D] ✓                     │
│ [A] İstanbul  2    [B] Edirne  1        │ ▐3 ▲ Turuncu Takım    [A][B][C][D]  ▌ ← işaretçi        │
│ [Doğru cevabı göster] [Soruyu büyüt]    │  …                                                       │
│ ─ ─ ─ Sırada: yalnız siz görüyorsunuz ─ │                                                          │
├ Süre akıyor   Cevap ────────────────────┴───────────────────────────────────────────────────────────┤
│ 01:59         4/14          [Duraklat P] [+10 sn +] [⋯]   [      Cevapları kilitle · 10 bekleniyor ] │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Kumanda çubuğu (ana kural):** altta sabittir; sayfa kaymaz, bölmeler kendi içinde kayar. Solda durum, süre ve cevap sayısı; sağda ikincil eylemler ve **her durumda aynı yerde, aynı boyda tek birincil düğme** (320 px; telefonda tam genişlik 64 px). `Boşluk` her zaman birincil eylemdir. Düğmenin altındaki ipucu duruma göre yazar (kaç grup bekleniyor, kaç cevap kaydedilmedi, neden kapalı).
- **Yalnız "Cevabı aç" 0.6 sn basılı tutulur** (fare, dokunma ve Boşluk aynı): geri alınamayan ve anti-spoiler açısından kritik tek adımdır. Süre akarken menüden "Kilitlemeden cevabı aç", "Etabı kesinleştir" ve "Podyuma geç" onay penceresi ister ("Podyuma geç" için kullanıcı kararı, 2026-12-25: atlanan adımlara dönülemez).
- Durum değişince birincil düğme 350 ms kilitlenir: çift basış ya da basılı kalan tuş sonraki adımı tetiklemez.
- Soruyu iptal etme yalnız "Düzelt ve ayarlar"dadır. İptalden sonra sıradaki soru/slayt kendiliğinden gösterilir; sırada yalnız ertelenen soru kaldıysa durulur.
- Fareyle basılan düğme odağı tutmaz; klavyeyle gelen odak korunur (Boşluk o zaman odaktaki düğmenindir).

| PC durumu | Birincil (Boşluk) | Çubukta | `⋯` menüsünde |
|---|---|---|---|
| (oturum yok) | etap listesinde "Oturum aç" | — | — |
| `lobby` | İlk soruyu göster | (slayt varsa) Sonraki soru | — |
| `question_shown` | Süreyi başlat | — | — |
| `answering` | Cevapları kilitle | Duraklat (P), +10 sn (+) | +30, +60 sn, Kilitlemeden cevabı aç |
| `paused` | Süreyi sürdür | Kilitle (L), +10 sn | +30, +60 sn, Kilitlemeden cevabı aç |
| `locked` | Cevabı aç (basılı tut) | 30 sn daha ver (O) | — |
| `revealed` | Puan tablosunu göster | Sonraki soru (N) | Etabı bitir (E) |
| `scoreboard`, `slide_shown` | Sonraki soruyu göster; yoksa Etabı bitir | Etabı bitir (E) | — |
| `stage_results` | Etabı kesinleştir; eşitlikte Eşitlik turu başlat | Etabı yeniden aç (G) | — |
| `finished` (Büyük final) | Puan yarışını başlat → 3. sırayı aç → 2. sırayı aç → Birinciyi aç → Podyumu göster | Podyuma geç (onaylı) | — |
| `finished` (oyun bitti) | Özeti göster → Sonraki bulgu → Podyuma dön | — | — |

**Etapsız oyun** (`stage_count = 1`): hiçbir ekranda "etap" yazmaz. Son sorunun cevabı açılınca birincil düğme "Oyunu bitir"dir, puan tablosu yanında ikincil kalır; soru kaldıysa "Oyunu bitir" ikincildir (E). Tek onay ister ve kesinleştirmeyi de yapar (`end_stage {finalize: true}`). Birincilik eşitse sonuç ekranında durur; karar verilince düğme yine "Oyunu bitir"dir.

Oyun bitince ana bölgede etap listesi yerine oyun özeti (bulgular; ekrandaki "Ekranda" ile işaretli) ve son etabın sıralaması durur. Gösterilecek bulgu yoksa kumanda çubuğu çizilmez. Büyük final sürerken bulguların yerinde "Yalnız siz görüyorsunuz" notuyla gerçek sıralama durur.

**"O mu bu mu" (`versus`):** aynı çubuk, tek düğme akışı: Tabloyu göster → Oylamayı başlat → Kazananı göster → Sonraki eşleşme → … → Şampiyonu göster. "Kazananı göster" ara kilitleme istemez; basılı tutma kuralı aynıdır. Beraberlikte birincil düğme "Kura çek" olur; soru bölgesindeki panelde kura, "Yeniden oylat (10 sn)" (bir kez) ve "Ben seçerim" durur. "Oylamayı bırak" onay ister. Soru bölgesi iki girişi, canlı oy sayısını ve yüzdeyi gösterir; puan, doğru cevap perdesi ve büyütme yoktur. Grup satırında A/B yazılır; verilen oy değişmez ve silinmez. Doğru/yanlış yerine yalnız harf görünür. "Sırada" bölümü giriş ve eşleşme sayısını yazar.

Sırada ara slayt varsa birincil "Ara slaytı göster" olur, soru ikincile iner. Telefonda çubukta tek ikincil eylem durur, kalanı `⋯` menüsündedir.

**Cevap girişi (sağ bölge; cevap modu `host` ya da `both`):** hedef, sözlü cevapları gruplar söyledikçe yazmaktır.
- İşaretçi sıradaki cevapsız gruptadır. `A`–`F` yazar ve sonraki cevapsız gruba geçer; `↑` `↓` gezer; `Delete` siler. Değer tahmininde sayı yazılır, `Enter` kaydeder ve geçer; tıklamak/dokunmak da aynı işi yapar.
- Yazmalar birbirini beklemez (grup başına sıra). Satır sonu: `…` kaydediliyor, `✓` kaydedildi, telefon simgesi grubun kendi cevabı, `!` + "Yeniden dene" kaydedilemedi (seçim kaybolmaz).
- Host'un kendi yazdığı cevabı değiştirmek neden sormaz; bildirimdeki "Geri al" eski cevabı yazar. **Grubun gönderdiği cevap** hazır nedenlerden biri seçilmeden değişmez (PC §4.7).
- "Bekleyenler" süzgeci açıldığı andaki listeyi dondurur; satırlar elin altından kaymaz.
- Mod `players` ise satırda düğme yoktur; istisna düzeltme grup penceresinden yapılır. Cevap açılınca satır doğru/yanlış ve puanı, puan tablosunda sıralamayı gösterir.
- 14 grup 1366×768'de kaydırmadan sığar (satır 39 px, hedef 34 px; telefonda 44 px). 5–6 şıkta telefonda düğmeler ikinci satıra iner.

**Grup penceresi (ada dokununca):** puan ver/düş, cevabı düzelt/sil (yalnız açılmadan önce), açık girişte "Grubu çıkar" (onaylı; geçmişi olan grup silinmez, `withdrawn` olur: PC §3.6). Açık giriş lobisinde grup başlığının yanındaki "Grupları çıkar…" çoklu seçim penceresini açar ("Tümünü seç", onaylı).

**Soru bölgesi (sol):** soru, pasaj, şıklar ve şık başına cevap sayısı. Doğru şık **perdelidir**: "Doğru cevabı göster" ile açılır, yeni soruda yeniden perdelenir. Altında "Sırada": gelecek soru/slayt (doğru şık yazılmaz). Lobide açık girişte PIN ve altında "Katılımı kapat" / "Katılımı aç"; kapalıyken `warn` renginde "Katılım kapalı, yeni grup giremez." yazar. Etap sonucunda **Özet**: birinci ve soru başına doğru sayısı.

**"Düzelt ve ayarlar" (M; PC'de sağdan çekmece, telefonda "Düzelt" sekmesi):** puan ver ya da düş (hazır farklar, neden boşsa "Elle düzeltme"), son puan hareketleri (tek dokunuşla "Geri al" = ters kayıt, satır silinmez), doğru cevabı değiştir (`rekey`; bir şıkka dokunmak yeter), soruyu iptal et (açılmış soruda puanları geri alır; açılmamışta iki seçenek sorar: "Puansız iptal et" ya da "Sonra tekrar sor"), "Büyük final" anahtarı (puanlar kapandıktan sonra kapatmak onay ister ve geri açılamaz), yarışmacı ekranı ve içerik dili (`answering`/`paused`/`locked` iken yok), hazır gruplarda "Grup işlemleri ▾" (etap grupları, etaptan çekme, cihazlar, çıkarma), açık girişte "Katılımı kapat/aç" ve "Grupları çıkar…", "Oyunu bitir" (iki seçenek sorar: "Sonuçları göster" ya da "Sonuçsuz kapat"; seçim onay yerine geçer), bağlı cihazlar, stüdyoya dön, çıkış, arayüz dili. Çekmece yeni soru ve süre başlayınca kapanır.

**Kopan telefon ve dönüş isteği (PC §3.16a):** 30 sn haber alınmayan grubun satırında "bağlantı yok" yazar, cevap sayacının paydasından düşer. Başka telefondan dönmek isteyen grup için üst şeridin altında bant çıkar: grup adı, eski telefon hâlâ bağlıysa uyarı, "Onayla" ve "Reddet".

**"Yansıtma ekranı" (W):** üst çubuktaki düğme durumu da gösterir (`warn` "Ekranı aç" / `ok` "Ekran bağlı"). Pencerede:
- "Bu bilgisayarda aç": eşzamanlı `window.open('about:blank', 'sorla-display')`, sonra bilet ve `location.replace` (PC §9.3). Engellenirse aynı pencerede bağlantı + QR çıkar.
- "Başka cihaz için bağlantı oluştur": tek kullanımlık bağlantı, QR, "Bağlantıyı kopyala" ve kalan süre (5 dk); süre dolunca "Yeni bağlantı oluştur". Cihaz bağlanınca pencere kapanır ve haber verilir.
- Bağlı ekranlar listelenir ve tek tek kapatılabilir.

**"Telefonu bağla" (Q):** `POST /host/pairing-tickets` ile 2 dk'lık tek kullanımlık QR + kalan süre; süre dolunca "Yenile". Telefon bağlanınca pencere kapanır. Yalnız bilgisayarda görünür.

**Telefon düzeni (< 1024 px):** üst çubuk, üç sekme ("Soru" | "Gruplar 4/14" | "Düzelt"), altta aynı kumanda çubuğu. Sekme durumla kendiliğinden değişir: soru gösterilince ve cevap açılınca Soru, süre başlayınca ve puan tablosunda Gruplar.

**Eşitlik:** `stage_results` sağ bölgesinde eşit grupların işaret kutuları; tam `slots` adet seçilmeden "Etabı kesinleştir" kapalıdır (`tie_resolution`, PC §6.6). Havuzda soru varsa birincil "Eşitlik turu başlat"tır. Tur sorusunda yalnız eşit gruplara cevap girilir, diğerleri "İzliyor"; sorudan sonra yalnız sonuçlara dönülür. Son etapta birincilik eşitliğinde kutular yerine seçim düğmeleri vardır: "Ortak birincilik" ve eşit gruplar; biri seçilmeden "Etabı kesinleştir" kapalıdır.

**Çakışma (iki kumanda):** aynı eylem iki cihazdan gelirse ikincisi `applied: false` alır; `version_conflict` da aynı muameleyi görür. Arayüz hata göstermez: 3 sn'lik bildirim ("Zaten yapıldı · Telefon", "Durum başka bir cihazdan değişti…") ve durum yenilenir; eylem otomatik tekrarlanmaz (PC §4.4, E8). Cevap yazmak oturum `version`'ını artırmaz, durum eylemleriyle çakışmaz.

**Durumlar:**
- **Oturum yok / etap seçimi:** `GET /host/game` ile etap listesi; koşulu sağlayan etapta "Oturum aç".
- **Bağlantı yok:** üst çubukta `▲ Yeniden bağlanıyor…`, eylemler kapalı, neden düğmenin altında. Sunucu hatası `errors.<kod>` ile bildirimde gösterilir ve elle kapatılır.
- **Yetki:** host token'ı yoksa ya da geçersizse tam ekran "Bu cihazın kumanda yetkisi yok": admin oturumu olan bilgisayarda "Stüdyodan devam et", telefonda yeniden eşleme yönergesi. Eşleştirme sayfası (`/host/pair`) geçersiz bilette (`invalid_ticket`) aynı yönergeyi verir.

### 5.3 PLAY (grubun telefon/tablet cevap ekranı; dikey, 360×640'tan itibaren)

Adresler: `/play` (PIN ya da kod girişi), `/play#p=<PIN>` (display lobisindeki QR), `/play#c=<kod>` (grup kartı QR'ı); PIN ve kod fragment'tadır, sunucuya gitmez. Düz, büyük hedefli. **Soru metni ve şık metinleri telefonda yoktur** (PC §5, karar K5): oyuncu soruyu ve şıkları display'de okur, telefonda yalnız şık kimliği düğmelerine (harf + renk + şekil, bölüm 3.1.5) basar. **Hangi şıkkın doğru olduğu cevap açılana dek gösterilmez; hata durumlarında bile.** Katılım ve oyun başlayana dek bekleme uygulama görünümündedir (5.4, `data-screen="home"`, sistem tercihi); tema ilk soruyla gelir. **Play'de ses yoktur**; yalnızca isteğe bağlı titreşim.

```
┌───────────────────────┐
│[●]Mavi Kartallar  120 │  ← kimlik şeridi (pul 2.5rem, ad, puan) sabit üstte
│━━━━━━━━━━━━░░░░  0:21 │  ← süre çubuğu (6px) + mono sayaç
│ Soru 7 / 12           │  ← yalnız sıra; soru metni yok
├───────────┬───────────┤
│  ▲        │  ◆        │
│           │           │   2×2 ızgara; her düğme ekranın kalan
│     A     │     B     │   yüksekliğini paylaşır (min 120 px)
│  (mavi)   │ (turuncu) │   harf mono 4rem, şekil sol üstte 2.5rem
├───────────┼───────────┤
│  ●        │  ■        │
│     C     │     D     │
│  (yeşil)  │  (pembe)  │
└───────────┴───────────┘
```

- **Düğme düzeni:** 2 şık → üst üste iki tam genişlik düğme; 3 → 2+1 (üçüncüsü tam genişlik); 4 → 2×2; 5–6 → 2×3. Düğmeler kimlik şeridi ve süre çubuğunun altındaki alanı tamamen doldurur; en küçük düğme 120 px yükseklik, 44 px'in çok üstünde. Düğme içi: kenarı perfore pul dolgusu `--opt-color`, sol üstte şekil, ortada harf (`--opt-on`, ≥ 4.5 : 1). `aria-label` "A şıkkı" / "Option A"; metin olmadığı için ekran okuyucu kullanıcısına "Soruyu ekranda okuyun" yönergesi lobide bir kez söylenir.
- **Kimlik şeridindeki numara** `StageTeam.position + 1`'dir.
- **Etkileşim:** dokun = **damga** (seçilen düğmenin üstüne grubun pulu iner, `--dur-stamp`, titreşim 20 ms `navigator.vibrate`). Kazara dokunmaya karşı ikinci onay **yoktur** (süre baskısı). **Geri alma ve değiştirme yoktur:** ilk kabul edilen cevap kesindir (PC §4.7; ikinci gönderim 409 `already_answered`).
- **Durumlar:**
  - **Giriş — PIN (açık giriş):** tek alan, 6 rakam (`inputmode="numeric"`, `autocomplete="off"`, üç haneden sonra görsel boşluk). "Devam" → `POST /play/pin`; geçerliyse quiz adı gelir, **grup adı** ekranına geçilir. QR'dan gelindiyse PIN dolu ve doğrulanmış gelir, doğrudan ad ekranı açılır.
  - **Giriş — grup adı (açık giriş):** tek alan, 1–24 karakter, canlı sayaç ("12/24"); "Katıl" → `POST /play/join {pin, team_name}`. Hatalar satır içi: `team_name_taken` → "Bu ad alınmış, başka bir ad deneyin" ve altında "Bu grup benim, telefonum değişti" (host onayını bekleyen ekran açılır, "Vazgeç" ile dönülür); `game_full` → "Oyun dolu"; `game_not_joinable` → "Bu oyuna şu an katılınamıyor"; çok denemede 429 → "Çok fazla deneme, biraz bekleyin". Katılınca kimlik şeridinde otomatik atanmış pul görünür.
  - **Giriş — kod (hazır gruplar):** 8 karakterli tek alan (`ABCD-EFGH`; tire görüntüde otomatik eklenir, girişte tire/boşluk yok sayılır, harfler büyütülür; `autocapitalize="characters"`, `autocomplete="off"`, `autocorrect="off"`). Kartın QR'ı `/play#c=<kod>` ile açar: alan dolu gelir ve katılım otomatik denenir. `/play` ekranı tek alanla başlar: 6 rakam yazılırsa PIN, harf içeren 8 karakter yazılırsa kod akışına geçer. Hata satır içi ve `errors.<kod>` ile çevrilir ("Kod bulunamadı", `no_open_game` → "Bu grubun şu an açık bir oyunu yok").
  - **Çıkış:** altta dil seçicinin yanında "Oyundan çık" (etap sonucu, bitiş ve iptal ekranında yok); onayda odak "Oyunda kal"dadır ve sonucu yazar. Açık girişte çıkınca PIN sorulmadan ad ekranı gelir (PC E47); host katılımı kapattıysa pencere yeniden girilemeyeceğini yazar.
  - **`lobby`, `scoreboard`:** "Ekrana bakın" + durağan damga halkası; `scoreboard`'da sıran ve puanın kartı ("3. / 12", puan).
  - **`question_shown`:** düğmeler görünür fakat devre dışı (`aria-disabled`, soluk, kilit simgesi yok), üstte "Soruyu ekrandan okuyun · Süre başlamadı" çipi.
  - **`answering`:** düğmeler etkin. Süre çubuğu soldan sağa azalır. Son 5 sn: çubuk `warn`, sayaç 1.2× büyür ve her saniye damga vuruşu; titreşim yok.
  - **`paused`:** düğmeler devre dışı, "Duraklatıldı" çipi (eğik değil); süre çubuğu ve sayaç donar.
  - **Cevap gönderildi:** ekran tek büyük kart olur: seçilen kimlik (harf + şekil + renk) ve "B gönderildi" (**"Değiştir" yok**). Gönderim sırasında "gönderiliyor…"; ağ hatasında **aynı `request_id` ile otomatik tekrar** (en çok 3, 1 sn arayla; PC §4.4). Reddedilirse hata kodu çevrilir: 409 `answer_window_closed` → "Süre dolmuştu, cevap sayılmadı"; 409 `game_paused` → "Süre duraklatıldı"; 409 `question_not_current` → durum yenilenir; 409 `already_answered` → "Grubun cevabı başka cihazdan alındı" ve yanıttaki kendi `option_id`'n gösterilir; 409 `answer_mode_forbids_players` → "Bu soruyu host giriyor"; 403 `team_not_in_stage` → "Grubun bu etapta yarışmıyor".
  - **Mod `host` (oyuncu girişi açık ama etkin mod host):** düğmeler devre dışı, çip "Cevabı host giriyor".
  - **`players_disabled`:** yanıtta şık listesi yoktur (`{"players_disabled": true}`). Kimlik şeridi + ortada tek kart "Cevap girişi kapalı. Cevapları host alıyor." + sıran ve puanın kartı.
  - **`locked`:** düğmeler kilit simgeli; alt bant "Süre doldu. Sonuç ekranda"; kendi cevabın işaretli kalır.
  - **`revealed`:** tam ekran sonuç kartı, üç durum uzaktan ayrılır: doğruysa dolu `--c-ok` zemin, ✓, "DOĞRU" ve "+10 puan" (kart bir kez damgalanır); yanlışsa `--c-bad` kontur, ✕, çapraz desen ve "Doğru cevap: C" (yalnız harf ve kimlik; metin yok); cevapsızsa desensiz kart ve "Bu soruda cevap vermedin" başlığı. Renk + simge + metin.
  - **`stage_results`:** "Etap bitti. Sonuç bekleniyor" + sıran (kesinleşmedi notu). **`finished`:** sıran ve puan; oyun bittiyse sıralamanın altında "Grubunuzun özeti" (doğru sayısı, ortalama süre, en uzun seri; en zor soruyu bildiyse övgü kutusu, soru metni olmadan) ve "Kartı paylaş" (paylaşma menüsü yoksa "Kartı indir"); altında 24 saat notu. **`aborted`:** "Oturum sonlandırıldı" (puan gösterilmez).
  - **Puanlar kapalı (`scores_closed`):** kimlik şeridinde puan, sonuçta "+puan" yoktur; doğru/yanlış aynen görünür, sıra kartının yerinde "Puanlar kapandı" ve "Sıralama oyunun sonunda ekranda açılacak." yazar.
  - **Büyük final:** birinci açılana dek "Ekrana bakın". Sonra birinci(ler) grubun renginde "Kazandınız!" kartını, ötekiler kendi sonucunu görür.
  - **Host bağlantısı yok (`host_connected: false`):** başlığın altında ince, bloklamayan şerit "Host bağlantısı bekleniyor" (`--c-paper-2`, `--c-warn` kenarlık). Düğmeler ve süre **etkilenmez**.
  - **Bağlantı koptu (cihazın kendi akışı):** başlığın altında sabit bant (`--c-warn` zemin, `--c-on-status` yazı ≥ 4.5), düğmeler devre dışı; bağlantı gelince bant kapanır ve durum sunucudan yeniden çekilir.
  - **Cihaz iptal edildi (`revoked`: grup çıkarıldı, kod yenilendi ya da cihaz kaldırıldı):** "Bu cihazın oturumu sonlandırıldı." + giriş ekranı.
  - **"O mu bu mu" (`versus`):** ekranı dolduran iki düğme (A, B); giriş adı ve görsel gitmez. Basınca "Oyun A, kilitlendi". Tablo görünümünde düğmeler soluk, çip "Sıradaki eşleşme bekleniyor". Sonuç: "Seçtiğin taraf kazandı" / "Diğer taraf kazandı", oy verilmediyse "Kazanan: A"; altında kazanan tarafın karosu, puan satırı yok. Beraberlikte "Berabere, karar bekleniyor". Yeniden oylamada düğmeler yeniden açılır.
- Yatay (landscape) telefonlarda: (yükseklik ≤ 30 rem, `short:` varyantı) düğmeler tek satırda yan yana (2–4) ya da 3×2, bütün şıklar kaydırmadan görünür; kimlik şeridi tek satıra sıkışır, etap adı gizlenir, süre ve soru sırası aynı satırdadır.
- Tablet (≥ 768): düğme ızgarası 600 px ortada kolon.
- **Klavye:** `A`–`F` ilgili düğmeye basar (yalnız `answering`'de); harici klavyeli tablet ve erişilebilirlik için (bölüm 5.5).

### 5.4 STUDIO (yönetici düzenleyici; masaüstü ≥ 1280, kullanılabilir 1024'e dek)

Sol menü + kart kütüphanesi + soru editörü. Yoğun ama sakin, `--t-sm`/`--t-md`. Kaynak: onaylı prototip `docs/prototypes/studio-redesign.html` (2026-12-22). Quiz teması yalnız önizlemelerde ve kart ışığında görünür.

**Görünüm (karar 2026-12-23: bütün uygulama ekranlarında ortak; `index.css`'te `data-screen` = `studio`, `host`, `home`):** açık temada beyaz, koyu temada siyah nötr zemin; ince kontur (`--c-edge`), damga gölgesi yok. Ana düğmeler turuncu (`--c-accent`), seçili sekme ve çip mürekkep zeminli. Kart (`card-fade`) sol üst köşeden sönen ışık taşır; quiz ve yarışma kartında ışık temanın rengine hafifçe çalar (`--tint`). Açık / koyu / cihaza göre seçimi hesap menüsündedir, ilk açılışta cihaza uyar.

**Giriş kartı:** e-posta, şifre, "Bu cihazda oturumumu açık tut" ve "Giriş"; çizginin altında "Hesabınız yok mu?" ile "Hesap isteyin". Düğme aynı kartı istek formuna çevirir (adres `#hesap-iste`): ad, e-posta, "Nerede kullanacaksınız?" (Okul / Kulüp / Kurum / Kişisel; şık renk ve şekilleriyle tek seçim), isteğe bağlı kısa not (500), "İsteği gönder" ve bilgilerin ne için kullanıldığı; üstte "Girişe dön". Form açılınca odak ada, geri dönünce "Hesap isteyin"e gider; hata alanının altındadır ve ilk hatalı alan odaklanır. Gönderilince aynı kartta "İsteğiniz alındı" ve bağlantının geleceği adres yazar; adresin hesabı olup olmadığı söylenmez.

**Yönetim (`/studio/admin`, site sahibi):** sekmeler Hesaplar · İstekler · Geri bildirim · Bildirilenler · Kaldırılanlar · Site. "İstekler" bekleyen varsa sayısını taşır. Her istek bir karttır: ad, e-posta, kullanım yeri, göreli tarih, not; "Hesabı aç" (kendi şifresiyle onay, ardından "Hesap aç"taki tek kullanımlık bağlantı penceresi) ve satır içi onaylı "Reddet". Adresin zaten hesabı varsa bu yazılır ve "Hesabı aç" gösterilmez. Yeni istek zile "Yeni hesap isteği" olarak düşer.

**Geri bildirim penceresi (S75):** kipli değildir; perde yoktur, arkadaki sayfa kullanılır ve sayfa değişince pencere açık kalır. Masaüstünde sağ altta 400 px (host'ta kumanda çubuğunun üstünde), telefonda alttan tam genişlik. Tür üç şık karosudur (Hata, Öneri, Diğer); etiket ve örnek metin türe göre değişir. Birlikte giden bilgiler formda yazar. Esc yalnız mesaj boşken kapatır. Gönderince aynı pencere teşekkür eder. Yönetim'deki sekmede bekleyenler kart, çözülenler katlı bölümdür.

**Kabuk:** sol menü (228 px, küçültülünce 72 px simge şeridi; tercih cihazda saklanır): logo (tıklanınca anasayfa; telefonda sayfa başlığındaki logo), **Quizler**, **Yarışmalar**, **Temalar**, **Medya**; altta **Oyuna katıl**, menüyü küçült ve hesap. Telefonda menü alta iner (simge + yazı), soru editöründe gizlenir. Alt sayfaların başlığı ortaktır (`PageHeader`): yuvarlak geri oku, ad, özet satırı, sağda simge düğmeler ve "Oyna". Telefonda ad iki satıra kadar yazılır, özet satırı alta iner; quizde geçmiş ve ayarlar `⋯` menüsündedir.

**Quizler (kütüphane):**
```
┌ Menü ─────┬ Quizler ─────────────────────────────── [Ara…]  [+ Yeni quiz] ┐
│ ◉ Quizler │ ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌───────────┐        │
│ ○ Temalar │ │ [kapak]   │ │ [kapak]   │ │ [kapak]   │ │ [kapak]   │        │
│ ○ Hesap   │ │ Osmanlı.. │ │ Fen 7     │ │ İngilizce │ │ Bilmece   │        │
│           │ │ 24 soru   │ │ 12 soru   │ │ 30 soru   │ │ 8 soru    │        │
│           │ │ 3 gün önce│ │ hiç       │ │ ● AÇIK OYUN│ │ dün       │        │
│           │ │ [▶ Oyna] ⋯│ │ [▶ Oyna] ⋯│ │ [Devam] ⋯ │ │ [▶ Oyna] ⋯│        │
│           │ └───────────┘ └───────────┘ └───────────┘ └───────────┘        │
└───────────┴──────────────────────────────────────────────────────────────┘
```
- **Üst satır:** çerçevesiz arama kutusu, "Yedekten yükle" (.zip seçtirir, yeni quiz'e gider; eksik medya/tema toast'ta) ve "Yeni quiz". Yedek indirme quiz → Ayarlar → Yedek'tedir.
- **Açık oyun şeridi:** açık oyun varsa ızgaranın üstünde en son başlatılan oyun durur: kaçıncı soruda kaldığı, grup sayısı, "Düzenle" ve "Oyuna dön".
- **Quiz kartı:** 16:9 kapak (quiz `cover_asset_id`; yoksa ilk soru kendi temasıyla çizilir), ad (2 satır), soru sayısı ve son oynanma. Alt satırda solda sırayla ilk geçerli olan (açık oyun, eksik soru sayısı, tema adı), sağda "Oyna" (açık oyunda "Devam", sorusu olmayan quizde "Soru ekle"); düğme kapağın üstüne binmez. Kartın tamamı editöre gider; `⋯` ve sağ tık aynı menüyü açar.
- Izgara genişliğe göre dizilir (kart en az 250 px); kartlar eşit yükseklik. Boş durum: tek eylemli "İlk quiz'ini oluştur".

**Anasayfa (`/studio`):** üstte açık oyunlar (host paneline dön / "Bitir"), altında son quizler ve "Yeni quiz", en altta son biten oyunların sonuçları. Açık oyun yoksa o bölüm görünmez.

**Oyuna katıl:** hesap sahibi başka bir oyuna yarışmacı olarak stüdyodan girer. Düğme yan menünün altındadır (`Alt+K`); telefonda anasayfada ve hesap panelinde. Pencere `/play` ile aynı formu kullanır (PIN → grup adı ya da grup kodu); katılınca oyun aynı sekmede açılır. Cihaz zaten bir oyundaysa pencere önce "Oyuna dön"ü, altında "Başka oyuna katıl"ı gösterir. Play'de "Stüdyoya dön" yalnız yönetici oturumu olan sekmede görünür; grup oyunda kalır.

**Sağ tık menüsü:** quiz, yarışma, soru, ara slayt, tema ve medya kartlarında kartın işlemleri; boş alanda Yeni quiz · Yeni yarışma · Oyuna katıl · Klavye kısayolları. Metin alanı, diyalog, seçili metin, bağlantı/düğme (kart dışında) ve Shift+sağ tıkta tarayıcının menüsü kalır. Yıkıcı işlem menünün içinde onaylanır (odak Vazgeç'te). Klavye: Shift+F10, ↑/↓, Home/End, Esc. Menü tek yol değildir; tema çoğaltma dışında her işlem sayfada da vardır.

**Oyun başlatma diyaloğu ("Oyna", quiz = hızlı oyun):** mod seçimi yoktur; oyun her zaman açık giriş (PIN/QR), tek tur. Pencere soru sayısını, tahmini süreyi ve temaları özetler. Hazırlık sorunları (`readiness`) satır satır listelenir, "Soruya git" ilgili soruyu açar; sorun varken "Başlat" kapalıdır. "Başlat" → oyun açılır, aynı pencerede host paneli gelir (PC §8.3). Hazır gruplar ve etaplar Yarışmalar'dadır (aşağıda).

**Quiz editörü:**
```
┌ (←) Quiz adı · 24 soru · 12 dk · Kaydedildi            (geçmiş) (ayarlar) [▶ Oyna] ┐
├ Tema bandı: 1–5 Uzay · 6–24 Sorla ────────────────────────────────────────────────┤
│ Soru şeridi           │ (Türkçe) (İngilizce · eksik)              │ Önizleme       │
│  1  Soru metni…       │ SORU 2                            [B] [I]│ (display       │
│ [2] Soru metni… ↑ ↓   │ Soru metni                                │  sahnesi)      │
│  ≡  Ara slayt         │ [A Şık ✓] [B Şık]                         │                │
│ [+ Soru ekle]         │ [C Şık  ] [D Şık]                         │                │
│ [+ Slayt ekle]  ⋯     │                                           │                │
└───────────────────────┴───── ( Tip · 20 sn · 10 puan · Medya · Tema · ⋯ ) ─────────┘
```
- **Başlık:** özet satırında soru sayısı, tahmini süre ve kayıt durumu; geçmiş oyunlar ve ayarlar simge düğmedir.
- **Tema bandı:** soruların temaları sırayla renkli parçalar olarak; parçaya basınca o aralığın ilk sorusu açılır.
- **Soru şeridi:** numara, ilk satır, süre ve tema noktası; sürükle-bırak ile sıralanır (`PUT /quizzes/:id/questions/order`), seçili satırda ↑/↓ düğmeleri, klavyede `Alt+Shift+↑/↓`. Eksik soru işaretlenir. Altta "Soru ekle" ve "Slayt ekle" hep görünür; "Metin yapıştır" ve "Excel'den içe aktar" `⋯` menüsündedir.
- **Araç çubuğu:** altta sabit, ortada duran tek hap: **Soru tipi · Süre · Puan · Medya · Tema · Daha fazla** (cevap modu, açıklama, pasaj). Düğme kendi panelini çubuğun üstünde açar (aynı anda tek panel; dışarı basmak ya da Esc kapatır). Medya ve Daha fazla satırları alanını hemen altında açar. Kapalı paneldeki alanda hata varsa düğme uyarı rengine döner.
- **Süre ve Puan paneli:** yazılabilen büyük değer ("90", "1:30", "2 dk"), − / + ve hazır değerler. Süre 5 sn – 1 saat, puan 1–10000.
- **Aralığa uygula:** Süre, Puan ve Tema panellerinde ilk ve son soru numarası yazılıp "Uygula" ile hepsine birden yazılır (`PATCH /quizzes/:id/questions`).
- **Tema paneli:** galerinin küçük kartları; seçim o soruya hemen yazılır, otomatik kayıttan ayrıdır. Kendi teması olan soruda "Quiz'in temasına dön". Kaydedilmemiş yeni soruda kapalıdır.
- **Geri al:** soru ya da slayt silinince ve aralığa uygulayınca bildirimde 10 sn "Geri al" durur; üzerine gelince ya da odaklanınca sayım bekler. Silmeden önce onay yine sorulur.
- **Metin yapıştır:** kopyalanan metin soru ve şıklara ayrılır; doğru şık ve eksikler pencerede tamamlanır. Tam sorular tek işlemde eklenir, eksik olanlar pencerede kalır.
- **Önizle:** kaydedilmemiş form değerleri display'in gerçek `QuestionStage` bileşeniyle 1920×1080 kutuda çizilip sütuna ölçeklenir (`[data-display-preview]` display boyut tokenlarını alır); sorunun etkin teması yalnız bu kutuya uygulanır, stüdyo kromu yerleşik temada kalır. "Cevabı göster" doğru şıkkı (ve açıklama, değer tahmininin doğrusu) yalnız istenince işaretler. Ara slayt düzenleyicisinde de aynı önizleme (`SlideStage`) ve "Bu slaydın teması" satırı vardır; seçim boşsa quiz'in teması. Önizleme ses çalmaz, video oynatmaz, geri sayım işletmez; `inert` + `aria-hidden` (odak formda kalır).
- **Soru metni ve şıklar:** soru metni büyük, çerçevesiz alanda; kalın/italik düğmeleri alan odaktayken "SORU n" satırında çıkar (karakter sayacı: 500 sert sınır, 280'den sonra "projeksiyonda küçülür" uyarısı; PC §3.1). Soru boyutu seçimi: Normal / Büyük / Kocaman. Şıklar harf + renk + şekil pulu (bölüm 3.1.5), satır içi metin, ♪ şık sesi, "✓ Doğru" işaretçisi (birden çok doğru olabilir), ✕ kaldır; "Şık ekle" 6'ya, kaldır 2'ye kadar. Şıklar ve medya alanları sütun genişliğine göre (`@container`) dizilir: dar sütunda alt alta, geniş sütunda 2×2. Doğru/yanlış tipinde iki büyük seçim düğmesi, değer tahmininde tek sayı alanı.
- **"O mu bu mu" (`versus`):** Puan ve Medya düğmeleri, pasaj ve açıklama gizlidir; süre "eşleşme başına" 5–60 sn. Şıkların yerinde giriş listesi: numara (sürükleme tutamacı), metin (80), Görsel, ↑/↓, ✕; 8 boş satırla açılır, boş satır sayılmaz, 16'da "Giriş ekle" kapanır. Altında "8 giriş · 7 eşleşme · 3 tur · yaklaşık 2,5 dk" ve iki ayar: Girişleri karıştır, Canlı sayımı göster.
- **Satır içi medya** (Medya bölmesi): görsel alanına dosya **sürükle-bırak** ya da tıkla-seç; yükleme anında `POST /media`'ya gider ve dönen kimlik soruya bağlanır (ayrı medya sayfasına gidilmez). Görsel varken video eklenemez (ve tersi). Videonun altında tek satırlık kesme vardır: barda oynatma çizgisi ve başlangıç/bitişi sürükleyen iki tutamak, yanında `90`, `1:30` ya da `1.30` yazılabilen iki küçük kutu; açıklama yalnız hatada görünür. Soru ve şık sesinde aynı satır, başında çal düğmesiyle durur, dosya adı ile Değiştir/Kaldır altındadır; ses Sorla'nın kendi oynatıcısıyla dinlenir (çal/durdur, ilerleme, süre; tarayıcının denetimleri kullanılmaz). Soruda ya da şıklarda ses varsa "Sesi kim başlatsın?" satırı çıkar. Doğrulama hataları (biçim, boyut, `unsupported_media_type`, `file_too_large`) bırakılan yerde satır içi gösterilir. Önceden yüklenmiş medya kütüphaneden seçilir (`GET /media`).
- **Kayıt modeli:** otomatik kayıt; değişiklik 800 ms durunca ya da soru şeridi değişince `PUT` gönderilir; durum başlığın özet satırındadır. Ağ hatasında "Kaydedilemedi · Yeniden dene" ve değişiklik yerelde tutulur; sayfadan çıkarken kaydedilmemiş değişiklik varsa uyarı. Açık oyunu olan quiz'de üstte bilgi bandı: "Bu quiz'in açık bir oyunu var; değişiklikler o oyunu etkilemez."
- **Quiz ayarları** (başlıktaki ⚙): açıklama, içerik dilleri ve varsayılan dil, varsayılan cevap modu, oyuncu girişi, tema (seçili temanın küçük hâli, adı ve "Temayı değiştir"; galeri pencerede açılır, seçim hemen yazılır; eski hazır tema adı ve notuyla görünür), kapak görseli (sürükle-bırak). Kaydet düğmesi yoktur: değişiklik 800 ms durunca, alandan çıkınca ya da sayfadan ayrılırken `PATCH` gider; durum altta yapışık küçük kutuda çıkar, "Kaydedildi" 3 sn sonra kaybolur, hata kalır. Yazılamayan değişiklik varken ayrılmak onay ister. Paylaşım bilerek kendi düğmesiyle kaydedilir. Quiz bir yarışmada kullanılıyorsa bu yarışmalar salt okunur bir listede gösterilir.

**Yarışmalar (sol menü):** liste ekranı quiz kütüphanesinin desenindedir (kart: kapak, ad, etap sayısı, son oynanma; "Oyna"/"Devam"). Yüklenmiş kapak yoksa yarışmanın temasında adı ve sırayla etap adları yazılır (en çok üç satır, fazlası "+N"). Yarışma düzenleyicisi sekmelidir:
- **Genel:** ad, açıklama, içerik dilleri ve varsayılan dil, varsayılan cevap modu, oyuncu girişi, tema, kapak, eşitlik quiz'i (TIEBREAK.md). Tema ve diller tüm etaplar için geçerlidir; etap quiz'lerinin teması kullanılmaz.
- **Etaplar:** sürükle-bırak sıralı liste. Satır: sıra numarası, quiz seçici (hesabın quiz'leri, soru sayısıyla), etap adı (boşsa quiz adı), isteğe bağlı soru sayısı (boş = quiz'in kalanı), "ilk X geçer" (son satırda gizli), puan taşı. Aynı quiz ardışık satırlarda dilimlenir; dilim kalan soruyu aşarsa satır içi hata. Altında "Oyun açıldığında sorular kopyalanır; sonradan quiz'de yapılan değişiklik açık oyuna yansımaz" notu.
- **Gruplar:** aşağıdaki hazır grup düzenleyicisi.
"Oyna": hazırlık sorunları ve grup seçimi (işaretli, varsayılan tümü) aynı diyalogda; etap planı diyalogda değil, düzenleyicidedir.

**Hazır gruplar (yarışma düzenleyicisinde):** başlıkta "Excel'den içe aktar" (soru içe aktarmayla aynı panel); kimlik seçici (20 kimlik: renk anahtarı + şekil + dolgu, serbest renk yok), ad (TR/EN), logo (sürükle-bırak), giriş kodu ve **kod yenileme** (`rotate-code`; "Açık oyundaki cihazlar çıkarılır" uyarısı), sürükle-bırak sıralama, "Kartları yazdır".
- **Grup kartı:** 95×67 mm yatay, düz beyaz zemin (`data-sheet`; ekranın temasından etkilenmez), tek yüz: üstte pul (13 mm), sıra numarası ve ad (en çok iki satır), solda kod `ABCD-EFGH` (IBM Plex Mono 700, 8 mm) ile TR ve EN talimat, sağda `/play#c=<kod>` QR'ı (39 mm, sessiz alan 4 modül). Kartta yalnızca bu grubun kodu bulunur; yazıcıda renk kaybolsa da şekil + numara okunur. Kart yarışmaya aittir ve yarışmanın her oyununda yeniden kullanılır.
- **Kart çıktısı:** A4 dikey, sayfada 8 küçük ya da 2 büyük (190×134 mm) kart; "Yazdır" ve "PDF indir" aynı düzendedir. Göndermek için "Tüm görseller (.zip)", grup başına "Görseli indir" (telefonda paylaşma menüsünü açan "Gönder") ve giriş bağlantısı ile kodu taşıyan "Mesajı kopyala". Dosyalar tarayıcıda üretilir, sunucuya yüklenmez.

**Medya (sol menü):** üstte yükleme alanı (seç ya da bırak), altında tür süzgeci ve kart ızgarası (telefonda iki sütun): resim, ses için oynatıcı, yazı tipi için "Aa"; ad, tür, boyut ve kullanım sayısı. Etiketi düzenle, dosyayı aç ve sil `⋯` menüsündedir.

**Sonuç kartı:** 1080×1080 PNG; zemin, yazı tipi ve vurgu oyunun temasından (okunmayan temada yerleşik renkler), üstte wordmark ve tarih. *Grup kartı:* oyun adı, pul, grup adı, sıra, varsa övgü satırı, üç sayı kutusu (puan, doğru, en uzun seri). *Oyun kartı:* oyun adı, ilk üç satır (birinci vurgu zemininde), altta grup sayısı ve en zor sorunun numarası. Uzun ad önce küçülür, sonra ikinci satıra geçer, en son "…" ile kısalır.

**Geçmiş oyunlar (quiz ya da yarışma `⋯` → Geçmiş oyunlar):** tablo: tarih, mod, grup sayısı, kazanan, durum (açık/bitti); satırda "Sonuçlar" (bitmiş oyunda üstte "Özet": en zor/en kolay soru, genel başarı, en hızlı grup, en uzun seri, grup tablosu ve satırda "Kart"; altında sıralama + tek Excel dosyası ve "Oyun kartını indir"), açık oyunda "Host paneline git" ve "Bitir", bitmiş oyunda "Sil" (`confirm: "DELETE"`).

**Temalar:** galeri (bölüm 4.1). "Temalarım" kartında stil ve renk, kaç yerde kullanıldığı, Düzenle, Çoğalt (kopyayı hemen açar) ve Sil düğmeleri vardır; kullanılan tema silinmez, sebebi söylenir. **Tanıtım penceresi:** gerçek display görünümü 1920×1080 bir çerçevede (`/theme-scene`, örnek veri), soru sahnesinde durgun açılır. Lobi, Soru, Cevap ve Final düğmeleri o sahneyi sessiz oynatır; "Sesli oynat" dördünü temanın kendi sesleriyle art arda gösterir, pencere kapanınca susar. "Hareketi azalt" gerçek ekrandaki gibi geçerlidir. Yanında kısa açıklama, Sorla'da renkler, birincil **"Quiz'de kullan"** ve Özelleştir / Logo ekle / Düzenle. "Quiz'de kullan" yan sütunda quiz ve yarışma listesini açar; "Temayı uygula" hemen yazar, açılmış oyunlar değişmez. Sorla'nın Kâğıt dışındaki rengi quiz'e verilince aynı görünümde bir tema Temalarım'a eklenir (varsa o kullanılır).

**Tema düzenleyici:** bölüm 4.1. Kaydedilmemiş değişiklik uyarısı sabit üst alanda çıkar. Bir tema açık oyunda kullanılırken de düzenlenebilir (PC §3.4).

**Hesap:** ad, e-posta (salt okunur), arayüz dili, şifre değiştir (mevcut + yeni ×2; PC §8.2 kuralları satır içi), "Tüm oturumları kapat" (onay diyalogu; açık oyunların host cihazları da çıkar).

- **Durumlar:** yükleme (iskelet), boş (tek eylemli boş durum), hata (alan altı hata, form düzeyi özet `aria-live="assertive"`; hata kodları `errors.<kod>`), kısmi (yüklenemeyen görsel ✕ kesikli çerçeve), başarı (kayıt durumu üst çubukta; toast yalnız silme/dışa aktarma gibi tek seferlik eylemlerde, 4 sn), yetki (oturum bitti: "Oturumunuz sona erdi, tekrar giriş yapın" + giriş formu; yapılan değişiklik yerelde kalır).
- Silme = en az yıkıcı seçenek önce (soru silme 5 sn "Geri al" toast'u ile; quiz silme başlık yazdırma onayı).

**İlk giriş rehberi:** altta duran küçük pencere, dört adım: quiz oluşturun, oyunu başlatın, host ekranından yönetin, canlı demoyu deneyin (son adımda "Demoyu aç" bağlantısı). Adımın gösterdiği öğe sayfadaysa çevresine vurgu halkası çizilir. Hesap başına bir kez açılır, "Neler yeni" kapanmadan gelmez; hesap menüsündeki "Kısa rehber" baştan açar.

**Yardım (`/help` girişsiz, `/studio/help` stüdyoda):** aynı metin. Açılışta gruplanmış konu kartları (video kapağı, ad, iki satır açıklama; telefonda kapak solda). Kart `#konu` adresini açar ve yalnız o konu görünür: kısa açıklama, kapak resimli video (yalnız oynatılınca iner), numaralı adımlar, not kutusu, önceki/sonraki konu. Geniş alanda solda yapışkan konu listesi durur, dar alanda yalnız "Tüm konular" bağlantısı vardır; genişlik ekrandan değil kapsayıcıdan ölçülür (`@container`). Telefonda stüdyo yardımı hesap menüsündedir.

**Canlı demo (`/studio/demo`, S52):** solda kumanda (gerçek host ekranı), sağda yarışma ekranı (gerçek display, 1920×1080 çizilip kutuya küçültülür), altında sahte grupların telefon kartları (quizde dört, yarışmada bütün gruplar; ad, damga ve durum: bekliyor, düşünüyor, cevabı, doğru/yanlış). Kartlar yalnız izlenir. Telefonda yarışma ekranı üstte sabit kalır, kumanda altındadır. Ses yalnız yarışma ekranından, "Başlat"a (bütün yüzey tıklanır) basınca çıkar; demoda tam ekrana geçilmez. "Demoyu bitir" ya da sayfadan ayrılmak oyunu siler. Başlamadan önce ne oynatılacağı seçilir: hazır quiz (varsayılan), hesabın quizleri ya da yarışmaları. Kartın ⋯ menüsündeki ve "Oyna" penceresindeki "Demo olarak dene" bu sayfayı seçili açar; başlatan yine kullanıcıdır.

### 5.5 Klavye kısayol haritası (tüm ekranlar)

Tek harita, her ekranda `?` ile açılan `ShortcutHelp` panelinde (bölüm 10) **o ekranın bölümü üstte**, diğerleri katlanmış gösterilir; host'ta en üstte yalnız o an çalışan tuşlar, altında katlı tam harita vardır. Kurallar: **değiştiricisiz** kısayollar metin alanı odaktayken devre dışıdır (`Esc` hariç); `Ctrl`/`⌘`/`Alt`'lı kısayollar alan odaktayken de çalışır (editörde yazarken; istisna: Mac'te yazı alanında `Alt`+harf/rakam karakter yazar, ör. Türkçe Q'da `Option+Q` = `@`, kısayol çalışmaz) ve tarayıcının yerleşik kısayollarıyla çakışmayacak şekilde seçilmiştir (`Ctrl+D`, `Ctrl+P`, `Ctrl+1…9` kullanılmaz); eşleşme `KeyboardEvent.code` ile yapılır (macOS'ta `Alt` özel karakter üretse de çalışır); her kısayol ilgili düğmede mono çip olarak görünür ve `aria-keyshortcuts` ile bildirilir; macOS'ta `Ctrl` yerine `⌘` gösterilir.

| Bağlam | Tuş | Eylem |
|---|---|---|
| Her ekran | `?` | Kısayol haritası |
| Her ekran | `Esc` | Diyaloğu/paneli kapat |
| Stüdyo | `Alt+Q` / `Alt+Y` / `Alt+T` / `Alt+H` | Quizler / Yarışmalar / Temalar / Hesap |
| Stüdyo | `Alt+K` | Oyuna katıl penceresi |
| Stüdyo · Quizler | `/` | Aramaya odaklan |
| Stüdyo · Quizler | `N` | Yeni quiz |
| Stüdyo · Quizler | `←↑→↓`, `Enter` | Kartlar arasında gezin, editörü aç |
| Stüdyo · Quizler | `P` | Odaktaki quiz'i oyna (Oyna diyaloğu) |
| Stüdyo · Editör | `Ctrl+Enter` | Seçili sorunun arkasına yeni soru |
| Stüdyo · Editör | `Alt+↑` / `Alt+↓` | Önceki / sonraki soru şeridi |
| Stüdyo · Editör | `Alt+Shift+↑/↓` | Seçili soruyu yukarı / aşağı taşı |
| Stüdyo · Editör | `Alt+D` | Soruyu çoğalt |
| Stüdyo · Editör | `Alt+1` … `Alt+6` | A–F şıkkını doğru işaretle |
| Stüdyo · Editör | `Ctrl+S` | Hemen kaydet (otomatik kayıt zaten var) |
| Stüdyo · Editör | `Alt+P` | Oyna diyaloğu |
| Oyna diyaloğu | `Enter` | Başlat |
| Host | `Boşluk` | Birincil eylem ("Cevabı aç"ta basılı tutulur) |
| Host | `P` `L` `+` `O` `N` `E` `G` | Duraklat/sürdür, kilitle, +10 sn, süreyi yeniden aç, sonraki soru, etabı bitir, etabı yeniden aç (yalnız o an geçerliyse) |
| Host | `A`–`F` / sayı + `Enter` | Seçili grubun cevabını yaz, sıradakine geç (host-cevap modu) |
| Host | `↑` `↓` | Grup değiştir |
| Host | `Delete` | Seçili grubun cevabını sil |
| Host | `M` | Düzelt ve ayarlar |
| Host | `W` | Yansıtma ekranı |
| Host | `Q` | Telefonu bağla (eşleştirme QR'ı) |
| Host | `Alt+S` | Stüdyoya dön (aynı sekmede; oyun sürer, kütüphanedeki "Devam" ile geri dönülür; admin oturumu olmayan cihazda, ör. eşleşmiş telefonda, yoktur) |
| Display | `F` | Tam ekran aç/kapat |
| Display | `Boşluk` / `Enter` | "Başlat" katmanını geç (ses kilidi) |
| Play | `A`–`F` | İlgili şık düğmesi (yalnız `answering`) |

**Ekranlar arası geçiş:** stüdyo → host: "Oyna"/"Devam" (aynı sekme). Host → display: `W` (ikinci pencere, PC §9.3). Host → stüdyo: `Alt+S`. Stüdyo → play: "Oyuna katıl" (aynı sekme); play → stüdyo: "Stüdyoya dön". Hiçbir geçiş yalnız fareyle yapılabilir olarak bırakılmaz.

---

## 6. Hareket dili

**İlke:** tek hareket cümlesi "damga": hızlı iner, ağır oturur, kısa süre sonra durur. Bunun dışındaki hareket kâğıt gibi kayma (kenardan kenara) ve halkanın azalmasıdır.

| Olay | Hareket | Süre / eğri |
|---|---|---|
| Pul/şık damgalanır | `scale 1.25 → 0.96 → 1`, opaklık 0 → 1 (ilk %30'da), 0.5° bir gölge ofseti basılır (`translate 2px → 0`) | 280 ms, `--ease-thud` |
| Durum damgası (SÜRE DOLDU/KİLİTLENDİ) | aynı + `rotate(-4°)` sabit | 280 ms |
| Cevap açılışı: yanlış şıklar | `translateY(1.25rem) rotate(±1.5°)` (geniş display kartında büyük açı sert durur), opaklık → 0.5; şık sırasıyla 60 ms kademe; düşmüş halde kalır | 420 ms, `--ease-thud` |
| Cevap açılışı: doğru şık | 260 ms sonra yukarı kalkar, hafif aşar: `translateY(0 → -1rem → -0.5rem)`; kalkık halde kalır. Büyütme yok (şık kabı kırpar, kenar sütunda kart kesilir) | 520 ms, `--ease-spring` |
| Cevap açılışı: çarpma | doğru şıktan `--c-ok` halka dalgası (`scale 0.35 → 2.6`, opaklık → 0) + tahta sarsıntısı (en çok 0.1875 rem, 4 adım) | 560 / 240 ms, ~520 ms gecikmeli |
| Soru geçişi töreni | şerit (60vw, `translateX`) 0–650 ms süpürür; kart yerinde durur, görünen kenarı şeridin ortasına kilitli silinerek açılır (maske kabı şeritle kayar, içi ters kayar; yalnız transform, içerik kaymaz). Numara damgası 650 ms (+ `--c-accent` halka 920 ms). İkinci şerit 2000–2650 ms aynı yolla kartı siler, soru açılır. Kart ekranı örtene dek sahne önceki ekranı çizer | 2700 ms, `--ease-in-out` |
| Soru bloğu | yukarıdan iner (`translateY(-16px → 0)` + opaklık), tören varsa sonunda | 420 ms, `--ease-out` |
| Şık dağıtma | alttan `translateY(160%) rotate(±4.5°)` → yerine, opaklık ilk %25'te; 320 ms + şık başına 90 ms kademe | 620 ms, `--ease-spring` |
| Süre halkası | `stroke-dashoffset`, tek WAAPI animasyonu; başlangıcı sunucunun kalan süresinden hesaplanır ve her yeni durumda yeniden kurulur | `linear`, sürekli |
| Son 5 sn nabız | sayı `scale 1.12 → 1`; halka içe doğru atar `scale 0.92 → 1` ve içe sönen dalga bırakır `scale 1 → 0.6` (halka kabın kenarında; dışa büyüme kırpılır) | 160 / 260 / 560 ms, saniyede 1 |
| Süre doldu (kilit) | halka tok vurur `scale 0.85 → 1 → 0.97 → 1`; şıklar 40 ms arayla `translateY(0.375rem)` oturur ve öyle kalır | 380 / 360 ms, `--ease-thud` |
| Puan tablosu sıra değişimi | FLIP, yalnız `transform`; scoreboard girişinde önceki sıradan başlar (giriş + 450 ms). Yükselen satır yolda `translateY(-0.3rem) scale(1.03)` ile kalkar, hafif aşar | 820 ms, `--ease-spring` |
| Puan sayacı | toplam, soru öncesi değerden yenisine akar (ease-out kübik) | 700 ms, FLIP ile aynı anda |
| Yeni lider damgası | lider değiştiyse sıra oturunca lider satırı `scale 1.1 → 0.98 → 1`, sıra pulu damga gibi iner (`scale 2.6 rotate(-20°) → rotate(-6°)`), `--c-accent` halka dalgası | 380 ms, `--ease-thud`, sıra hareketinden sonra |
| Puan artış çipi | yukarı 8 px + opaklık | 220 ms, 500 ms gecikmeli |
| Etap geçişi | yaprak çevirme: dikey 100% kayma | 1100 ms |
| Final damga serisi | 3 → 2 → 1, 800 ms ara | toplam 2400 ms |
| Büyük final: perde | `translateY(-100% → 0)` iner, sonraki adımda `0 → -100%` kalkar | `--dur-stage`, `--ease-in-out` |
| Büyük final: puan yarışı | çubuk `scaleX`, sıra değişimi FLIP (puan tablosuyla aynı); başlangıcı sunucu saatinden hesaplanır | 20 s; kareler eşit aralıklı, çubuk `linear` |
| Hover (host/studio) | gölge ofseti 4 → 6 px, `translate(-2px,-2px)` | 140 ms |
| Basma | gölge 4 → 1 px, `translate(3px,3px)` | 80 ms |
| Odak | halka belirir (animasyonsuz görünür, geçiş yok) | 0 |
| Toast | yukarı 8 px + opaklık | 220 ms |

**Animasyonlanmayanlar:** sayfa arka planı, logo, metin içeriği, soru metni, şık metni (yalnız kapsayıcı), liste kaydırması, form alanları, hata iletileri (anında belirir), display'de bekleme. Gradyan/parıltı/blur/parallax hiçbir yerde yok (tema stilleri hariç, bölüm 4.1; stüdyonun durağan köşe ışığı hariç, bölüm 5.4).

**Kurallar:** yalnız `transform`, `opacity` (ve halka için `stroke-dashoffset`) animasyonlanır (düzen kaydırmaz). Aynı anda en çok 3 hareketli öğe grubu; istisna: soru geçişi töreni, cevap açılışı ve puan tablosu (yukarıdaki tablo; P-M1 `docs/prototypes/motion-options.html`, P-M2 `docs/prototypes/motion-question-flow.html`). Halka dalgası ve sarsıntı yalnız bu tabloda adı geçen anlarda kullanılır; başka yere eklenmez. Açılış sayfasındaki şekil yağmuru (yalnız `transform`, 10–21 s, `linear`) da yalnız orada kullanılır (bölüm 5.0). Hiçbir şey saniyede 3'ten fazla parlaklık değiştirmez (WCAG 2.3.1). Ağır ekran (display) 60 fps hedefler; 20 pul kayması 16 ms bütçesinde (yalnız transform).

**Azaltılmış hareket:** iki kaynak birleşir: `@media (prefers-reduced-motion: reduce)` ve uygulama ayarı `data-motion="reduced"` (play ve host'ta istemci yerel ayarı; display'de yalnız `prefers-reduced-motion`, host'tan uzaktan ayar yoktur).
- Tüm `--dur-stamp/slow/board/stage/final` → 0 ms (öğe anında son haline gelir).
- Damga etkisi yerine **opaklık 0→1, 80 ms** değil, anında; ancak "yeni belirdi" ipucu için öğenin çevresinde 600 ms süreyle `--bw-3` kontur kalır, sonra normal konturuna döner (animasyonsuz, kısa süreli durum sınıfı).
- Süre halkası: sürekli akmaz; her **1 saniyede bir** adımlı güncellenir (sayaç sayısı zaten güncel); son 5 sn'de renk + tik işaretleri aynıdır.
- Final/etap: yaprak çevirme yerine anında kesme; iptal çizgileri sabit. Perde anında iner ve kalkar, puan yarışı oynamaz: son kare görünür.
- Puan tablosu sıralaması anında yeniden dizilir, fark çipi gösterilir; sayaç akmaz, lider damgası ve halka yoktur.
- Cevap açılışı: yanlış şıklar ve doğru şık doğrudan son hallerinde (düşmüş/kalkık) çizilir; halka ve sarsıntı yoktur.
- Soru geçişi töreni oynamaz; şıklar dağıtılmaz, anında yerindedir. Son 5 sn nabzı ve kilit vuruşu yoktur; kilitte şıklar doğrudan oturmuş halde çizilir.
- Sayfa geçişleri ve telefondaki adım girişleri oynamaz.

**Hafif mod (`<html data-motion="lite">`):** bellek ≤ 2 GB ise kendiliğinden açılır (`lib/liteMotion.ts`; Safari ve Firefox belleği bildirmez, orada açılmaz); ayarı yoktur. Kare süresine bakılmaz: 30 Hz projeksiyonu yavaş cihaz sanır. Display'de halka dalgalarını ve sarsıntıyı kapatır, kademeli düşüş/oturuşu tek harekete indirir. Azaltılmış hareketin yerine geçmez.

### 6.1 Sayfa geçişleri

Bütün sitede React `<ViewTransition>` ile çalışır; tarayıcı desteklemiyorsa sayfa anında değişir.

| Olay | Hareket | Süre / eğri |
|---|---|---|
| İleri gidiş | eski sayfa solar, yenisi sağdan 24 px kayarak gelir | 220 ms, `--ease-out` |
| Uygulama içi geri bağlantısı (üst adrese) | aynısı, soldan | 220 ms, `--ease-out` |
| Tarayıcının geri/ileri tuşu | animasyonsuz; React kaydırma konumu ve form değerleri korunsun diye geçişi atlar | 0 |
| Stüdyo içi | menü yerinde kalır, yalnız içerik geçiş yapar | 220 ms |
| Quiz kartı → quiz | kart başlığı sayfa başlığına büyür | 220 ms, `--ease-out` |
| Telefonda adımlar (ad girişi, bekleme, soru, sonuç) | yeni adım sağdan 24 px kayar; aynı soru içinde oynamaz | 220 ms, `--ease-out` |

Kurallar: gidilen sayfanın paketi 300 ms'de gelmezse yükleme ekranı çıkar ve sayfa hareketsiz açılır; yönlendirme ikinci geçiş üretmez; geçiş sürerken sayfa tıklanabilir.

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
| Süre doldu (0) | `tick-end` | süre sıfıra ulaştı | tikten daha uzun, 1200 Hz 120 ms | 140 ms |
| Cevaplar kapandı | `lock` | `locked`'a giriş | iki alçak vuruş 140 Hz, 80 ms ara | 260 ms |
| Cevap damgası (grup cevap verdi) | `answer` | cevap ilerlemesi şeridine pul oturdu (250 ms içindeki artışlar tek sese birleşir) | sessiz tok 160 Hz 50 ms | 60 ms |
| Doğru | `correct` | `revealed`'a giriş ve en az bir grup doğru bildi | yükselen beşli: 523 Hz (C5) 90 ms → 784 Hz (G5) 160 ms, kısa yankısız | 280 ms |
| Yanlış | `wrong` | `revealed`'a giriş ve hiçbir grup doğru bilmedi | tek alçak "thud" 110 Hz 180 ms + hafif 100 Hz'e kayma; **kötü/alaycı ton yok**, buzzer yok | 220 ms |
| Puan tablosu | `board` | `scoreboard` ve `stage_results`'a giriş | 5 hızlı daktilo tıkı (50 ms aralık) | 260 ms |
| Etap geçişi | `stage` | etap kapanışı ve etap girişi (yaprak çevirme) | 400 ms yüksek geçiren gürültü süpürmesi (800→3000 Hz) + damga tokunu bitişte | 700 ms |
| Final | `final` | oyun finali podyumu | üç damga (3., 2., 1.) 523, 659, 784 Hz tok vuruş; 1.'de 784 Hz'in ortasında 4 sn'lik sönüm; gerçek müzik yok | 3.8 s |
| Bağlantı koptu | `offline` | display'in kendi akışı koptu, bant belirdi (bir kez) | iki düşük bip 440 → 330 Hz | 300 ms |

**Büyük final sesleri** (`curtain`, `race`, `place`) bütün temalarda ortak sentezdir; yuva değildir, stüdyoda yüklenmez: perde alçalan gürültü ve tok vuruş, yarış başlangıcı sıklaşan altı tık, 3. ve 2. tek ağır damga. 1. açılınca (ya da adımlar "Podyuma geç" ile atlanınca) temanın `final` sesi çalar.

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

- Yuvalar: bölüm 7.1'deki 13 yuva (`ThemeAsset`, tema başına yuva başına en çok bir dosya) + soru/şık sesleri (S17: soru başına ve şık başına en çok bir ses dosyası). Soru sesi, ardından şık sesleri display'de sırayla çalar; soruyla birlikte kendiliğinden ya da host'un düğmesiyle başlar (PC §4.3 `set_audio_playing`). Host şıklarda ses varsa Hepsi, Soru ve A–F düğmelerini ayrı görür. Çalan ses ekranda görünür: soru sesinde kartın alt kenarında dalga + ilerleme etiketi, şık sesinde o şıkta dalga ve alt kenarında ilerleme (`prefers-reduced-motion`'da dalga durağan). Süre başladıktan sonra yeniden yüklenen display geriye dönük çalmaz, host'un yeni "çal"ını bekler.
- Desteklenen biçimler: **MP3, OGG, WAV, M4A**; en çok **10 MiB**. Sunucu doğrulaması bayt imzası + boyut + rastgele dosya adı (PC §9.6); tek uç `POST /api/v1/media`.
- **Süre, tepe ve LUFS denetimi yoktur** (S15): çok uzun, sessiz ya da yüksek dosyanın sorumluluğu yöneticidedir; studio "▶ dinle" ile kontrol etmeyi önerir.
- Her yuvada ▶ dinle, "Varsayılana dön". Boş yuva varsayılan sesi çalar; yüklenmemiş = hata değildir.
- Yüklenen ses güvenli oynatılır: yalnız display "Başlat" katmanı sonrası, ana kazanç düğümünden.

### 7.5 Sorla ses paketleri (dosyalı, sistem teması)

Damga'nın kuru karakterine ek olarak, daha "yarışma ortamı" hissi veren hazır dosya paketleri vardır (kullanıcı kararı 2026-12-11, Gerilim ve Kalem 2026-12-13; bölüm 7 girişindeki "jingle yok" kuralının paketler için istisnası). Seed (`cmd/seed`, `sounds.go`) her çalıştırmada, ayrıca `ops/deploy.sh` her dağıtımda `seed sound-packs` ile (yönetici bilgisi gerekmez) eksik olanı **sistem teması** olarak açar; sistem temaları bütün hesaplara görünür (owner_id NULL; S42): dosyalar `backend/cmd/seed/sounds/<paket>/sound_<yuva>.mp3` içinde gömülüdür, `UPLOAD_DIR`'e sistem medyası olarak yazılır.

| Paket | Tema adı | Karakter | Renkler |
|---|---|---|---|
| `sade` | Sorla Sade | sıcak, kısa, sade UI sesleri; marimba/tahta tınılı | Kâğıt |
| `egzotik` | Sorla Egzotik | sinematik: whoosh, riser, katmanlı vuruş | Mürekkep |
| `gerilim` | Sorla Gerilim | gergin stüdyo: koyu synth, bas vuruş, riser (özgün; belirli bir TV programını taklit etmez) | Gece |
| `kalem` | Sorla Kalem | kalem-kâğıt: kalem tıkı, sayfa çevirme, zımba, silgi | Defter |
| `minimal` | Sorla Minimal | az ve sakin: yumuşak piyano, cam, ahşap | Minimal stili (§4.1a) |
| `chalk` | Sorla Kara Tahta | sınıf: tebeşir, tahta, kâğıt, küçük vurmalılar | Kara tahta stili |
| `cyberpunk` | Sorla Cyberpunk | yuvarlak synth notaları + elektronik davul | Cyberpunk stili |
| `arcade` | Sorla Arcade | 8-bit kare/üçgen dalga; `tick-end` paketin kendi `tick` sesinden türetildi | Retro arcade stili |
| `studio` | Sorla TV Stüdyosu | sahne: vurmalı, yaylı, üflemeli | TV stüdyosu stili |
| `space` | Sorla Uzay | havadar synth, yumuşak telemetri sinyalleri | Uzay stili |

- Düzenleyicinin **Ses** sekmesinde beş paket vardır: *Damga* (yuvaları boşaltır), Sade, Egzotik, Gerilim, Kalem (13 yuvayı paketin sistem medyasına bağlar). Güçlü temaların sesleri kendilerine özeldir, listede yoktur. Yuvalar hiçbir pakete uymuyorsa *Özel* seçili görünür ve veri korunur. Her satırdaki dinle düğmesi üç örnek ses çalar (soru açıldı, süre başladı, doğru), yeniden basmak durdurur; seçim değişmez. "Gelişmiş"te 13 yuva tek tek dinlenir ve değiştirilir.
- Sistem medyası hesabın kütüphanesinde görünmez; yuvada "Sorla ses paketi" etiketiyle dinlenir.
- Kaynak: ElevenLabs (eleven_text_to_sound_v3) + Sade'de `offline` için Damga sentezi ve tick'ten türetilmiş `tick-end`. Kırpma ve seviye: tepe ≤ −3 dBFS (MP3 kodlama sonrası ≤ −2.4), −18 LUFS (final/stage −16); Sade `lock` kısa vuruş olduğu için ~−23 LUFS kalır.
- Stil paketleri (2026-12-22): yuva başına hedef gürlük eski dört paketin ortalaması, tepe ≤ −3.5 dBFS, limiter yok; ani vuruşlu kısa sesler hedefin altında kalabilir. Kısık kayıtta yükseltince duyulan zemin gürültüsü (> −70 dB) spektral olarak temizlenir. Stereo, 192 kbit/s.
- MP3 seçildi (Safari/iOS OGG'yi her sürümde çalmaz). Bölüm 7.3'teki azaltılmış hareket kısaltması dosyalara uygulanmaz.
- İki pakette `tick`, `wrong`, `board` aynı dosyadır (aynı sha256 tek medya kaydı).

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
- Işık: Sorla temasında display'de büyük tam beyaz alan yoktur (`paper` krem, L 0.955) gözü yormaz; Mürekkep renginde saf siyah yok (L 0.19). Uygulama ekranları ve Minimal nötr beyaz/siyah kullanır (5.4).
- Foto duyarlılık: hiçbir parlaklık/renk değişimi saniyede 3 kez ve üstü olmaz; ekranın %25'inden büyük alan hızla değişmez.

### 8.6 Metin uzunluğuna dayanıklılık (TR/EN)
- Tasarım kapasitesi: İngilizce metne göre **+40%** genişleme, kırpmasız.
- Soru cümlesi kademesi (display, 1920 tabanı): ≤ 70 karakter `5.5 rem` → ≤ 120: `4.75 rem` → ≤ 180: `4 rem` (`wdth` 118→100) → ≤ 220: `3.75 rem` (`wdth` 78 yoğun) → 221–280: `3.75 rem` taban, soru bloğu tam genişlik → 281–500: bir kademe daha küçük (`3.25`/`2.75 rem`), sığmazsa ekran ölçeği en çok %70'e iner. **Soru boyutu** (`text_size`, PC §3.8): `large` kademeyi bir, `huge` iki basamak büyütür (`6.5`/`7.5 rem`'e kadar); uzunluk kademesi bunun üstüne uygulanır. **Medya önde** (`image_layout = media`): medya sol sütunda ekran yüksekliğinin ~%60'ı, şıklar sağda sütun, soru cümlesi bir kademe küçük. **Canlı büyütme** (`zoom`, host): `text` → soru cümlesi kâğıt kartta, dikeyde ortalı, uzunluğa göre 10→5.5 rem; şıklar ve medya gizli, video sessizce durur. `media` → görsel/video kalan yüksekliğin tamamında, süre halkası medyanın sağ üst köşesinde; ara slaytta başlık gizlenir, medya ~%82 yükseklik. Süre başlayınca büyütme kapanır (şıklar görünür açılır). Öğeler DOM'da kalır, video kaldığı yerden sürer. Stüdyo önizlemesi sorunun projeksiyonda kesileceğini (`data-clipped`) uyarı olarak gösterir. Görsel varsa soru metni 752 px genişliğe daralır (bölüm 5.1.2) ve kademe bir adım erken başlar; görsel kutusu hiçbir uzunlukta büyümez ya da yer değiştirmez. **PC sınırı 280'dir (soru cümlesi), yani sığma garantisiyle aynıdır; hiçbir koşulda 3.75 rem altına düşülmez.**
- **Vurgu:** soru, şık, pasaj ve açıklamada `**kalın**` / `*italik*` (PC §3.8). Stüdyoda yazılan kutunun içinde de biçimli görünür, yıldızlar `--c-ink-muted`; soru ya da tema yazı tipi de kutuda uygulanır (`RichField`). Metin zaten 700–800 ağırlıkta olduğundan, kalın kelime varsa gövde 500'e iner, kelime 800 kalır; şıklardan birinde kalın varsa bütün şıkların gövdesi iner. Kademe uzunluğu işaretsiz metinden hesaplanır.
- **Metin/pasaj düzeni (`passage` doluysa; şiir, paragraf, alıntı; PC sınırı 600 rune, §3.8):** display soru ekranı iki sütuna bölünür: sol %55 **metin paneli** (kâğıt kart, `white-space: pre-line`, satır sonları korunur), sağ %45 şıklar tek sütun alt alta. Soru cümlesi üstte tam genişlikte, bu düzende en çok `3.75 rem`. Panel yazı kademesi: ≤ 200 karakter `3.25 rem` → ≤ 400: `2.75 rem` → 401–600: `2.5 rem` taban (40 px, ikincil metin mutlak tabanı); **600 karakter sığma garantisinin üst sınırıdır**, taşma yoktur. Görsel varsa panelin üstünde küçük kart olarak durur ve panel yükseklik kazanmak için o kadar kısalır; 400 karakteri aşan metinde görsel ve metin birlikte yoksa uyarı (studio) çıkar. Şiirde satırlar kırılmaz, uzun satır 2'ye sarılır ve girintiyle devam eder. Play (telefon): metin yoktur (PC §5, K5); oyuncu metni display'de okur. Host: tam metin her zaman görünür. Studio: `passage` alanında karakter sayacı (600) ve "satır sonları korunur" notu, display önizlemesi.
- Şık: ≤ 40 karakter 2 sütun; 41–90 karakter tek satıra 2–3 satır wrap (yükseklik büyür, satır 3'ü geçmez); > 90 karakter `3.5 rem` + `wdth 78`; PC sınırı **140**'tır (şık), yani sığma garantisiyle aynıdır. Metin/pasaj düzeninde şıklar sağ sütunda olduğu için `3 rem` tabanı geçerlidir.
- Düğmeler `min-width` ile, `width` ile değil; 2 satıra sarmaya izin verilir, `white-space: nowrap` yalnız sayaç/numarada.
- Play'de şık metni yoktur (yalnız harf + renk + şekil düğmeleri, bölüm 3.1.5); kimlik şeridinde grup adı `text-overflow: ellipsis` (en çok 24 karakter) ama tam ad `title`/`aria-label`'de.
- Pseudo-yerelleştirme testi: i18n test bayrağı tüm metne %40 uzunluk ekler (`İİİ` içeren), Playwright ile 4 ekranda taşma ve kesilme denetimi.
- Sıralama/büyük küçük harf: TR yerel (`localeCompare('tr')`); mono sayaçta yerel ondalık yok (tamsayı).

### 8.7 Diğer
- Zoom: play ve studio %200'e dek düzen bozulmadan; metin yeniden boyutlandırılabilir (rem).
- Renk körlüğü: bölüm 3.1.4 testleri; "yüksek kontrast" ayarı (host/play): kontur `--bw-2`→`--bw-3`, desenli yanlış şık yoğunluğu ×2.
- Dil: `lang` değişince `html[lang]` güncellenir; metinler ICU çoğul/biçim kullanır.
- Zaman sınırı: soru süresi sunucu kuralıdır; erişilebilirlik için host `add_time` (5–120 sn, soru başına toplam ≤ 300 sn) ile süre uzatabilir. Soru/etap başına önceden tanımlı "ek süre" ayarı ileride (PC'de karşılığı yok).

---

## 9. Logo ve marka

### 9.1 Wordmark ("D3 · Düğme", onaylı prototip 2026-12-10)

**sorla** küçük harfle, kelimenin tamamı basılmaya hazır bir **cevap düğmesi**: hap biçimli (tam yuvarlak) `accent` levha, üstünde `on-accent` yazı, altında `ink` renkli sert gölge (`0 0.1em 0`). "o" harfi tikli bir cevap düğmesidir: dolu daire (`on-accent`) ve içinde `accent` renkli tik. Yazı **Fredoka 700** (yalnız logo; arayüz Archivo'da kalır), `letter-spacing: -0.01em`. Pul/damga metaforundan bilerek çıkıldı; kişilik oyunbaz ve sıcak. Prototip tuvali: artifact `QT8NUGMds5uEyVy9gYxG25` (Varyasyonlar → D3).

Uygulama: `src/components/Wordmark.tsx` (boyut yalnız `font-size` ile; ekran okuyucu "Sorla" duyar). Simge/favicon: aynı hap levha içinde yalnız tik (`public/favicon.svg`; statik dosya olduğu için renkler hex). Ana ekran simgeleri (`public/icons/`) bundan `node scripts/app-icons.mjs` ile üretilir; kırpılan ve iOS simgelerinde zemin `#F6F1E8`. Uygulama `manifest.webmanifest` ile tarayıcı çubuğu olmadan (`standalone`) açılır; durum çubuğu sayfa zeminini izler (`lib/themeColor.ts`). Service worker yoktur: oyun çevrimdışı çalışmaz, eski sürüm önbellekte kalmasın.

### 9.2 Renk ve kullanım kuralları
- Renkler yalnız tokenlardan: levha `--c-accent`, yazı ve "o" `--c-on-accent`, gölge `--c-ink`. Tema vurgu rengini değiştirirse logo da değişir.
- Asgari boyut: wordmark 16 px font-size; altında yalnız simge (tik düğmesi).
- Yasak: büyük harf ("SORLA"), başka yazı tipi, gölgeyi kaldırmak ya da yumuşatmak, eğme, levhasız kullanım.
- Dil: wordmark çevrilmez.

### 9.3 Sorla markası, okul markası ve imza
- **Okul/kurum logosu** (temanın `logo` varlığı) display üst şeridinde ana markadır; logo yoksa şeritte Sorla wordmark'ı durur.
- **Display köşesi:** sol alt köşede her zaman küçük ve sessiz Sorla wordmark'ı + imza ("Sorla ile" yazılmaz).
- **Yapımcı imzası:** `by MSheker`, IBM Plex Mono, `ink-muted`, çevrilmez. Yerleri: açılış sayfası altı, studio kenar çubuğu, display köşesi. Favicon'da imza yoktur.
- Studio'da kenar çubuğu ve giriş kartının başında wordmark + bölüm adı ("Stüdyo").
- **Sürüm ve beta:** sürüm `YYYY.AA.N` + aya ait kırtasiye temalı kod adı (`2026.12.*` hep “Cetvel”, yeni ay yeni ad), tek kaynak `frontend/src/lib/changelog.ts`. Beta süresince wordmark yanında küçük mono "Beta" rozeti ve imzanın altında sürüm satırı (`sürüm · Beta · Yenilikler`) yalnız açılış sayfası ve studio'da görünür; display, host ve play temiz kalır. `/changelog` herkese açık sürüm notlarıdır (TR/EN). Studio, son görülen sürüm (`localStorage sorla.lastSeenVersion`) güncel değilse bir kez "Neler yeni" penceresi açar.

### 9.4 Yönetici logo yüklemesi
- **Tek logo** (`logo` tema varlığı), varyant yok. PNG, JPEG veya WebP; ≤ **5 MiB**; tercihen ≥ 512 px genişlik. **SVG kabul edilmez** (415; PC §9.6). Sunucu doğrulaması bayt imzası + boyut + rastgele dosya adı.
- Levha: istemci logonun ortalama parlaklığına göre levhayı `background`/`text` arasından seçer (K11); saydam PNG'de ya da ayrım yetersizse levha `surface` renginde kalır. Açık/koyu/tek renkli varyant yoktur.
- Oran: yatay logo en çok 6:1, dikey/kare logo yüksekliğe sığdırılır; **kenar boşluğu** logonun %10'u; çarpıtma yok.
- Yedek: logo yüklenmediyse oyunun adı (quiz başlığının açılıştaki kopyası) Archivo 800 `wdth 118` ile levhada gösterilir.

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
28. `QuestionBlock` (metin, kademe, sabit görsel kutusu: `object-fit: contain`, ≤ %40 yükseklik, bölüm 5.1.2) · 29. `FitText` (uzunluğa göre `font-size/wdth` kademesi, ölçüm ile; yalnız belirtilen kademeler)
30. `OptionTag` (display etiket şeridi; harf pulu şık kimliği rengi/şekliyle; durumlar: idle, selected, locked, correct, wrong, disabled) · 30a. `OptionIdentity` (harf + renk + şekil; `data-opt`, bölüm 3.1.5; `OptionTag` ve `AnswerButton` ortak kullanır) · 31. `OptionGrid` (2–6 şık düzeni)
32. `RevealMark` (✓/✕, desen) · 33. `VerdictStamp` (DOĞRU, SÜRE DOLDU, KİLİTLENDİ)
34. `PickedNames` (şıkkı ilk seçen grupların adları, +N) · 35. `ScoreDelta` (+10 çipi, ▲2 sıra farkı)
36. `ScoreboardList` (FLIP, tek/iki sütun, geçiş çizgisi) · 37. `Podium`
38. `StageCard` (etap girişi/kapanışı; istemci türetmesi) · 39. `LobbyJoinCard` (iki mod: açık girişte PIN + `/play#p=<PIN>` QR'ı; hazır modda adres + kod biçimi örneği + `/play` QR'ı, gerçek kod yok; sabit 20 rem QR, bölüm 5.1.1) + `PinChip` (lobi dışı köşe çipi) · 40. `QRCode` (sessiz alan ve yeterli büyüklük)

**Host**
41. `ControlBar` (sabit kumanda: durum/süre, ikincil eylemler, tek birincil düğme; "Cevabı aç" basılı tutma) · 42. `ShortcutHelp` (`?` paneli; üstte o an çalışan tuşlar) · 43. `MenuButton` (ARIA menü düğmesi; `⋯` ve Grup işlemleri)
44. `TeamPane` (cevap girişi, sonuç, sıralama) + `useAnswerWriter` · 45. `TeamDialog` / `ChangeAnswerDialog` (grup işlemleri; neden seçimi) · 46. `QuestionPane` (soru + "Sırada") · 47. `StageSummary` / `StageResults`
48. `PairDialog` ("Telefonu bağla": 2 dk QR, kalan süre, yenile) · 49. `DisplayDialog` (yansıtma ekranı: burada aç, bağlantı/QR, kapat) · 49a. `ControllerList` (bağlı kumandalar + ekranlar, "Çıkar") · 49b. `ScorePanel`, `CorrectionPanel`, `SettingsPanel`, `ActionsMenu` ("Düzelt ve ayarlar" bölümleri) · 49c. `ConfirmDialog`

**Play**
50. `JoinForm` (tek alan: 6 rakam = PIN, 8 karakter = grup kodu; PIN sonrası grup adı adımı, 24 karakter sayacı) · 51. `IdentityBar` (pul + ad + puan) · 52. `AnswerButton` (harf + şekil + renk, metin yok; 2–6 düğme ızgarası, damga) · 53. `SubmitStatusBar` · 54. `ResultSheet` · 55. `ConnectionBanner` · 55a. `LookAtScreenHint` ("Ekrana bakın")

**Studio**
56. `StudioShell` (sol menü: Quizler, Temalar, Hesap; bölüm 5.4) · 56a. `QuizCard` (kapak, soru sayısı, son oyun, "Oyna"/"Devam") · 56b. `PlayDialog` (Açık giriş / Hazır gruplar, grup seçimi, etap planı, hazırlık sorunları)
57. `SlideEditor` (Kahoot tarzı tek soru düzenleyici, otomatik kayıt; TR/EN sekmeli, karakter sayacı) · 57a. `QuestionStrip` (sol soru şeridi; sürükle-bırak sıralama, klavye ile taşıma) · 57b. `InlineMediaDrop` (görsel/ses doğrudan soru alanına bırakılır) · 58. `OptionEditor` (2–6, doğru şık; şık kimliği renkleriyle)
59. `FitPreview` (gerçek bileşenlerle display/play, TR/EN yan yana) · 60. `ThemeGallery` (hazır şablonlar + birkaç ayar) + `ThemeEditor` ("Gelişmiş" bölümü) · 61. `ContrastReport` (S1–S3 zorunlu + K1–K12 öneriler) · 62. `GroupIdentityPicker` (renk anahtarı + şekil + dolgu)
63. `LogoUploader` · 64. `SoundSlotTable` + `AudioPreview` · 65. `FileDropzone` (tür/boyut doğrulama mesajları) · 65a. `GameHistoryList` (oyun geçmişi, sonuçlar, Excel)

**PC hizalaması için eklenenler**
71. `PausedBadge` (display/play "DURAKLATILDI") · 72. `TieNotice` (display eşitlik) + `TieResolutionPanel` (host) · 73. `HostLinkNotice` (`host_connected:false`) · 74. `AbortedView` · 75. `PlayersDisabledView` (play) · 76. `StartOverlay` (display "Başlat" katmanı)
77. `HostActionMenu` + `ReasonDialog` (skip, void, rekey, override/delete, reverse) · 78. `ScoreAdjustDialog` (manuel puan) · 79. `GroupCodeCard` (hazır grup yazdırma kartı, `/play#c=<kod>` QR'ı)

**Altyapı (görünmez)**
66. `ThemeProvider` (`data-theme`, `data-screen`, tema → token eşlemesi, istemci türetmeleri) · 67. `MotionProvider` (`data-motion`, azaltılmış hareket) · 68. `AudioProvider` (Web Audio, yalnız display, `version` ile kopya önleme) · 69. `groupTokens()` üretici (bölüm 3.1.4), `contrast()` ve `autoFix()` yardımcıları (bölüm 4.3; `autoFix` yalnız studio önerisi) · 70. `useServerClock` (sunucu zaman damgası farkı)

---

## 11. Kaçınılacaklar

> Tema stilleri buradaki görsel yasaklardan muaftır, stüdyonun köşe ışığı da bilinçli bir istisnadır (bölüm 5.4); "Erişilebilirlik ve içerik" ile "Sistem" hataları her temada geçerlidir (bölüm 4.1).

**TV yarışması klişeleri:** lacivert-altın palet; altın/parlak sarı vurgu; altıgen şıklar; spot ışığı ve ışın huzmeleri; bokeh/parıltı/lens flare; dramatik "gerilim" müziği ve "tan-tan" jingle'ları; yaklaşan kamera/üç boyutlu dönen sahne; yıldız patlaması; konfeti ve havai fişek.

**Genel "AI/SaaS" görünüm:** mor/lavanta-mavi gradyanlar, mesh gradyan, "blob" şekiller, cam efekti/blur kartlar, parıltılı kenar çizgisi, yumuşak yaygın gölge, aşırı yuvarlak büyük kartlar, kart içinde kart, ikon ağırlıklı özellik ızgarası, emoji süsleme, jenerik "hero + 3 sütun".

**Erişilebilirlik ve içerik hataları:** yalnız renkle anlam; kırmızı/yeşil tek ayırıcı; 40 px altı display yazısı; ince (≤ 2 px) çizgi ve açık gri metin projeksiyonda; `outline: none`; sayaçta her saniye ekran okuyucu anonsu; yanıp sönen/saniyede 3+ parlaklık değişimi; yalnız ses ile bildirim.

**Sistem hataları:** bileşende sabit renk/piksel/ms; yarıçap ve gölge karışımı (yumuşak + sert); damgadan başka eğim; yönetici renginin doğrulamasız uygulanması; tarayıcıya güvenip `text-transform: uppercase` ile Türkçe `i/İ`; `latin-ext` yazı alt kümesini düşürmek; `width` ile sabit düğme genişliği; metni kırpmak (yerine kademe/ellipsis kuralı); doğru cevaba dair herhangi bir ipucunu (sınıf, `aria-label`, `data-*`, `title`, stil) `revealed` öncesinde DOM'a koymak; istemci saatine göre süre kararı vermek; resme açıklama/altyazı yazmak (görsel kendi başına durur); animasyonlu ekran görüntüsü yerine canlı bileşen kullanmamak.

**Metafor sınırı:** pul/damga temasını taklitle (eskiz mektup, "vintage" doku, kağıt grenli filtre, gerçek posta ikonları, kuş/zarf resimleri) süslemek yasak; metafor yalnız şekil (perforasyon), hareket (damga) ve çizgi (iptal) olarak kullanılır, doku/gren/skeuomorfik gölge eklenmez.
