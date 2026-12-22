# Temalar Ekranı ve Hazır Temalar: Yeniden Düzenleme Planı (2026-12-22)

Kararlar kullanıcıyla soru cevapla alındı. Kod yazılmadan önce prototip onaylanır (P0).

## Bugünkü sorunlar

- Aynı iş için üç kavram var: 8 şablon, 10 hazır tema, 7 stil. Dört şablonun rengi hazır temalarla birebir aynı; "Kara tahta" iki yerde.
- Hazır temalar yalnız renk noktalarıyla listelenir; nasıl göründükleri ve duyuldukları anlaşılmaz. Üstlerinde düğme yok, çoğaltma yalnız sağ tıkta.
- Düzenleyici 1440 px genişlikte yaklaşık 4000 px uzun. Önizleme yukarıda kalır.
- Tema listesi telefonda yaklaşık 5200 px.
- Quiz ayarında tema, adların olduğu düz bir açılır listeden seçilir.
- İki ses yuvasının adı yanıltıcı: "son tik" aslında süre bitince, "süre doldu" ise cevaplar kapanınca çalar.

## Kararlar

| # | Karar |
|---|---|
| T1 | **Hazır temalar yedi tanedir:** Sorla ve altı güçlü tema (Minimal, Kara tahta, Cyberpunk, Retro arcade, TV stüdyosu, Uzay). "Şablon" kavramı kalkar. |
| T2 | **Güçlü temalar değişmez.** Renk, yazı, hareket ve ses temanın kendisidir. Okul yalnız logo ve kapak görseli ekler; bu "Temalarım"a ayrı kart olarak kaydolur. |
| T3 | **Sorla temasının yedi hazır rengi vardır:** Kâğıt, Mürekkep, Defter, Gece, Kum, Nane, Tuğla. İsteyen ana rengi kendi rengine çevirir. Altı rengin tek tek ayarı "Gelişmiş" altındadır. |
| T4 | **Sorla'da ses renkten ayrı seçilir:** Damga, Sade, Egzotik, Gerilim, Kalem. Güçlü temaların sesleri yalnız kendilerinindir. |
| T5 | **Ana ekran görsel galeridir:** üstte "Temalarım", altta "Hazır temalar". Her kartta gerçek soru ekranının küçük hâli vardır. |
| T6 | **Sorla tek karttır;** üstündeki renk noktaları önizlemeyi değiştirir. |
| T7 | **Karta basınca tanıtım penceresi açılır:** lobi, soru, cevap ve final sahneleri. Durgun açılır, sahneye basınca hareketi oynar, "Sesli oynat" dördünü sesiyle art arda gösterir. |
| T8 | **Düzenleyici ayrı sayfadır:** önizleme hep görünür, ayarlar sekmelerdedir. Telefonda önizleme üstte sabit kalır. |
| T9 | **Quiz ayarında** (ve aynı alanı kullanan yarışma ayarında) seçili temanın küçük önizlemesi ve "Değiştir" düğmesi olur; düğme aynı galeriyi pencerede açar. |
| T10 | **Tanıtım penceresinde "Quiz'de kullan" vardır:** quiz listesinden seçilir, tema hemen atanır. |

## Ekranlar

**Galeri (`/studio/themes`).** "Yeni tema" düğmesi Sorla temasını düzenleyicide açar. "Temalarım" kartında ad, kaç quiz'de kullanıldığı, Düzenle ve bir menü (Çoğalt, Sil) bulunur. Hiç tema yoksa bölüm yerine tek cümle görünür.

**Tanıtım penceresi.** Solda büyük önizleme ve sahne düğmeleri, sağda ad, kısa açıklama ve düğmeler:

| Tema | Düğmeler |
|---|---|
| Güçlü tema | Quiz'de kullan · Logonu ekle · Sesli oynat |
| Sorla | renkler · Quiz'de kullan · Özelleştir · Sesli oynat |
| Temalarım | Quiz'de kullan · Düzenle · Sesli oynat |

**Düzenleyici (`/studio/themes/new`, `/studio/themes/:id`).**

| Sekme | Sorla | Güçlü tema |
|---|---|---|
| Renk | yedi hazır renk, ana renk; altı renk ve kontrast raporu "Gelişmiş"te | yok |
| Yazı | yazı tipi seçimi, özel WOFF2 | yok |
| Logo ve görsel | var | var (tek bölüm, sekme görünmez) |
| Ses | beş paket; 13 yuvayı tek tek değiştirme "Gelişmiş"te | yok |

Kaydet üstte sabittir. Hata hangi sekmedeyse o sekme işaretlenir ve açılır. Kaydedilmemiş değişiklik uyarısı aynen kalır.

## Veri ve uyumluluk

- **Şema değişmez.** Tema satırları, `theme_id` ve sistem teması kuralı aynıdır.
- **Sunucu kuralı:** `style` Sorla dışındaysa kullanıcı temasında yalnız ad, `logo` ve `background_image` değişebilir. Renk, yazı ve ses o stilin sistem temasından kopyalanır; istekle gelen farklı değer reddedilir. Stil sonradan değiştirilemez. Arayüzde gizlemekle yetinilmez.
- **Sade, Egzotik, Gerilim, Kalem veritabanında kalır:** ses paketlerinin kaynağıdırlar ve bunları kullanan quizler bozulmamalıdır. Galeride görünmezler. Böyle bir quiz'in ayarında tema eski adıyla ve önizlemesiyle görünür.
- **Var olan özel renkli temalar** aynen çalışır ve düzenlenir.
- **Adlar** galeride çeviriden gelir ("Uzay" / "Space"); veritabanındaki "Sorla Uzay" adı değişmez.

## Adımlar

Her PR bir öncekinin dalına kurulur; ilki `feat/tema-sesleri` (#68) üstünedir. Hiçbiri merge edilmez.

| Adım | İçerik | Bitti ölçütü |
|---|---|---|
| **P0 Prototip** | Galeri, tanıtım penceresi, düzenleyici ve quiz seçimi tek tıklanabilir sayfada; masaüstü ve telefon | Kullanıcı onayı |
| **PR 1 Sunucu** | Güçlü tema kuralı, testleri, şartname §3.4 ve §8 | `go test ./... -race`; renk, yazı ve ses değiştirme denemeleri reddedilir |
| **PR 2 Galeri ve tanıtım** | Yeni ana ekran, sahneler, sesli oynatma; şablonlar kalkar; ses yuvası adları düzelir; Kara tahta küçük önizlemesinde soruyu kapatan örtü düzelir | Bileşen testleri, axe, 375 px ve 1440 px'de taşma yok |
| **PR 3 Düzenleyici** | Ayrı sayfa, sabit önizleme, sekmeler | Klavyeyle baştan sona kullanılır; var olan tema açılıp kaydedilince veri aynı kalır |
| **PR 4 Quiz** | Quiz ayarında galeri penceresi, "Quiz'de kullan" | e2e: temayı seç, oyunu aç, ekranda o tema görünür |

Her PR'da TR ve EN metin, sürüm notu, `docs/DESIGN.md` (§4.1, §5.4) ve DEVLOG birlikte güncellenir.

## Dikkat edilecekler

- **Hız:** galeride en az yedi canlı önizleme çizilir ve altı stil paketi iner. Görünmeyen kart çizilmez; eski bir dizüstünde açılış ölçülür.
- **Sahneler gerçek display bileşenleriyle çizilir,** ayrı taklit yazılmaz; yoksa tema değişince tanıtım eskir.
- **Ses yalnız düğmeyle başlar** ve pencere kapanınca susar.
- **"Hareketi azalt" açıkken** sahneler son hâliyle görünür; sesli oynatma çalışır.
- Tanıtım sahneleri örnek veriyle çizilir; gerçek quiz sorusu ya da cevabı kullanılmaz.

## Varsayılanlar (itiraz olmazsa böyle yapılır)

1. **Sorla'nın Kâğıt dışındaki bir rengi doğrudan quiz'e verilirse** "Sorla Mürekkep" gibi bir tema "Temalarım"a kendiliğinden kaydolur; aynısı varsa o kullanılır. Quiz bir tema kaydına bağlı olduğu için gereklidir.
2. **"Quiz'de kullan" açılmış oyunları değiştirmez;** onay metninde yazar.
3. **Kara tahta rengi** Sorla renklerinden çıkar; güçlü temayla aynıdır.
4. **Yazı tipi seçimi** Sorla temasında kalır.
5. **"Quiz'de kullan" listesinde yarışmalar da görünür;** onların da kendi teması vardır.

## Kapsam dışı

Yeni güçlü tema ya da ses üretimi, hareketi veya şık şeklini düzenleme, tema paylaşma, host ve stüdyonun görünümü.
