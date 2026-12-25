# Karar notu: Yarışmada etap sonu eşitliği

Durum: **Karar** (2026-12-14): öneri kabul edildi, yani (d) + (e) ve geri düşüş olarak (a). Alt sorular 2–4'te de öneriler kabul edildi: display eşit grupları gösterir; her tur tek sorudur ve yeni turu host başlatır; havuz soruları etaplar arasında paylaşılır, her soru oyunda bir kez oynanır. Şartname işlendi (PC §3.8, §3.12, §3.14, §4.3, §4.7, §5.1, §5.3, §6.6, §8.9–8.12, E51–E55, S09); uygulama ROADMAP Faz 5.5 D adımlarında. Tasarım sadeleştirmeleri: ayrı `ScoreEvent.kind` ve `GameSession.tiebreak` alanı yok; eşitlik sorusu `SessionQuestion.tiebreak_team_ids` ile işaretlenir, eşitlik olayı soruya bağlılıktan anlaşılır. Havuz satırları `GameQuestion.stage_id = NULL`. `start_tiebreak` yalnız `stage_results`'tan başlar; turdan `end_stage` ile dönülür.

**Ek (2026-12-25, S51): son etapta birincilik eşitliği.** Aynı tur artık son etapta da çalışır (PC §6.6). Kesme noktası olmadığı için eşit küme ilk sırayı paylaşan gruplardır, `slots = 1`. Host üç yoldan birini seçer: eşitlik turu (havuzda soru kaldıkça), ortak birincilik ya da elle tek birinci. Havuz yoksa (hızlı oyun, eşitlik quiz'i bağlanmamış yarışma) son ikisi kalır. Ara etaptan farkı: eşitliği tur başlayana kadar yalnız host görür, tur bitince salon yine "Puanlar kapandı" görür. 2. ve 3. sıradaki eşitlik için tur yoktur; birlikte açılırlar.

## Sorun

Bugün (PC §6.6) kesme noktasında eşitlik varsa host iki yoldan birini seçer:

1. **Elle karar:** `finalize {tie_resolution: {advancing_team_ids}}`.
2. **Yedek soru:** `reopen_stage` ile `scoreboard`'a dönüp etabın oynanmamış bir sorusunu gösterir; soru normal puanlanır ve **tüm grupların** toplamına eklenir.

Yeni Yarışma modelinde bir etap bir quiz'in **tamamı** ya da bir **dilimi** olur. Etap tüm quiz'i kapsıyorsa oynanmamış soru kalmaz ve 2. yol yok olur. Ayrıca 2. yolda iki kusur zaten vardır:

- Bütün gruplar cevap verir. Kesmenin altındaki bir grup eşit grupları geçebilir, üstteki bir grup eşitliğin içine düşebilir. Eşitlik bozulmak yerine yer değiştirebilir.
- Yedek soru normal etap puanıdır, `carry_points` açıksa sonraki etaba da taşınır.

S08 (hız eşitlik bozucu değil) bu notta değişmez; her seçenek bunu varsayar.

## Ortak kavramlar

- **Eşit küme:** `stage_results`'ın döndürdüğü `tie: {rank, team_ids, slots}`. Bir etapta yalnız bir kesme noktası vardır, yani en fazla bir eşit küme vardır.
- **Elle karar her seçenekte geri düşüş olarak kalır.** Soru biterse ya da eşitlik sürerse host yine `tie_resolution` ile karar verir.

## Seçenekler

### (a) Yalnız elle karar

Yedek soru yolu kaldırılır. `reopen_stage` yalnız "yanlışlıkla bitirdim" geri alması olarak kalır.

- **Veri modeli / durum makinesi:** Değişiklik yok. §6.6'dan "Eşitlik sorusu" maddesi silinir.
- **Host:** Eşitlik kartında eşit gruplar ve `slots` görünür, host seçip kesinleştirir. Sözlü bir soru gibi salon dışı bir yöntem uygulanabilir. Sistem bunu bilmez.
- **Display:** "Eşitlik – karar bekleniyor", ardından sonuç gösterilir. Bugünkü gibi.
- **Play:** Değişiklik yok.
- **Sızıntı (§5):** Yeni yüzey yok.
- **Maliyet:** Çok düşük, yaklaşık yarım gün (doküman + host metni + test temizliği).
- **Zayıf yön:** Sonuç seyirciye keyfî görünebilir. Okul ortamında itiraz doğurur.

### (b) Quiz sonuna fazladan soru (etap planında `reserve_count`)

Etap planına `reserve_count` eklenir. Etap diliminden sonraki N soru oyuna yedek olarak kopyalanır. Tüm quiz'i kapsayan etap için yönetici quiz'in sonuna fazladan soru ekler ve dilimi buna göre kısaltır.

- **Veri modeli:** `GameStage.reserve_count` (SMALLINT, varsayılan 0). `GameQuestion`'a `is_reserve` (ya da etap dilimi dışındaki kopyalar) eklenir. Quiz değişmez.
- **Durum makinesi:** `show_question` varsayılan seçimde yedekleri atlar. Yedek soru yalnız `reopen_stage` sonrası ve oturumda eşitlik kaydı varken gösterilebilir. Yoksa 409 `reserve_not_allowed`.
- **Host / display / play:** Bugünkü yedek soru akışıyla aynıdır. Tüm gruplar cevap verir.
- **Sızıntı:** `total` (etaptaki soru sayısı) yedekleri saymamalıdır. Yoksa display ve play "10/12" gibi bir sayıdan yedek olduğunu anlar; içerik sızmaz ama varlığı sızar. Yedeklerin kimliği ve önizlemesi "henüz gösterilmemiş soru" satırına (§5.1) girer, mevcut koruma yeter.
- **Maliyet:** Düşük–orta, yaklaşık 1–2 gün.
- **Zayıf yön:** İçerik kirlenir. "Fazladan" sorular quiz'in parçasıdır. Aynı quiz yarışma dışında tek başına oynatılınca bu sorular normal soru olarak gelir. Dilim hesabını kullanıcıya yaptırır. Tüm grupların cevap vermesi sorunu sürer.

### (c) Soruya `reserve` işareti

Stüdyoda soruya "yedek (eşitlik) sorusu" işareti konur. Yedek sorular quiz'in normal akışında hiç oynanmaz. Yalnız eşitlikte kullanılır.

- **Veri modeli:** `Question.reserve BOOLEAN NOT NULL DEFAULT false` ve kopyası `GameQuestion.reserve`. Dilim hesabı (`question_count`) yalnız normal soruları sayar. Yedekler hangi etaba ait olacak? En basit kural: quiz'in yedekleri o quiz'i kullanan **her** etapta kullanılabilir. Oyun başına bir yedek en fazla bir kez oynanır.
- **Durum makinesi:** Seçenek (b) ile aynı kural: `show_question` varsayılan seçimde yedekleri atlar, yedek yalnız eşitlikte gösterilir.
- **Host:** Eşitlik kartında "Yedek soru göster (N kaldı)" düğmesi bulunur. Önizlemede yalnız sıradaki yedek görünür.
- **Display / play:** Bugünkü yedek soru akışıyla aynıdır. Tüm gruplar cevap verir.
- **Sızıntı:** (b) ile aynı. `total` yedekleri saymaz. Yedek kimlikleri §5.1 korumasında kalır. CSV/JSON dışa aktarmada işaret içeriğin parçasıdır, sorun yok.
- **Maliyet:** Orta, yaklaşık 2–3 gün (stüdyo işareti + filtre + dilim hesabı + testler).
- **Zayıf yön:** Tüm grupların cevap vermesi sorunu sürer. Quiz içeriğine yarışmaya özgü bir kavram girer. Tek başına oynatılan quiz'de bu sorular ölü içeriktir.

### (d) Yalnız eşit grupların cevap verdiği eşitlik turu (S09)

Host `stage_results`'tan bir eşitlik turu başlatır. Soruyu herkes görür, yalnız eşit kümedeki gruplar cevap verir. Tur puanı **toplama eklenmez**, ayrı bir sıralama anahtarıdır. Soru kaynağı bu seçeneğin konusu değildir; (c) ya da (e) ile birlikte gelir.

- **Veri modeli:**
  - `SessionQuestion.kind` ∈ (`normal`, `tiebreak`). `GameSession.tiebreak JSONB NULL` = `{team_ids, slots, round}`.
  - `ScoreEvent.kind`'a `tiebreak` eklenir. Bu olaylar `SUM(delta)` toplamına, `carry_in`'e ve dışa aktarmadaki etap toplamına **girmez**.
  - Sıralama anahtarları şöyle olur: puan → doğru sayısı → **eşitlik turu puanı (yalnız eşit küme içinde)** → host kararı.
- **Durum makinesi:**
  - Yeni eylem `start_tiebreak`: `stage_results` → `question_shown`. Ön koşul: çözülmemiş eşitlik var ve oynanmamış eşitlik sorusu var. Yoksa 409 `no_tiebreak_questions`.
  - Sonrası normal soru döngüsüdür (`start_timer` … `reveal`).
  - `revealed` sonrası yalnız `end_stage` (→ `stage_results`, eşitlik yeniden hesaplanır) ve `start_tiebreak` (yeni tur, aynı ya da daralmış küme) izinlidir. `show_question`, `show_slide` ve `show_scoreboard` tur içinde 409 döner.
  - `reopen_stage` tur başlamışsa reddedilir. Gerekirse turun sorusu `void_question` ile geri alınır.
  - `void_question` ve `rekey` tur sorusunda da çalışır.
  - Kısmi çözüm desteklenir. Ör. 3 eşit grup ve 1 yer varken tur sonunda 2 grup hâlâ eşitse küme daralır, yeni tur başlatılabilir ya da elle karar verilir.
- **Host:** Eşitlik kartında "Eşitlik turu başlat" düğmesi bulunur. Turda yalnız eşit grupların "cevapladı" göstergesi görünür. `host`/`both` cevap modunda host yalnız eşit gruplar için cevap girebilir.
- **Display:** "Eşitlik turu" başlığı gösterilir, eşit gruplar öne çıkar. Bugün `tie_pending` hangi grupların eşit olduğunu vermiyor; bu seçenekte eşit grupların kimliği display'e açılır (`tiebreak.team_ids`). Bu bir cevap sızıntısı değildir, bir ürün kararıdır; sıralama ekranında puanlar zaten eşit görünüyor.
- **Play:** Eşit kümede olmayan grubun ekranında "Eşitlik turu — bu turda izliyorsunuz" yazar, `can_answer=false` döner. Bu gruptan gelen cevap 409 `not_in_tiebreak` ile reddedilir; ret yanıtı soru hakkında bilgi taşımaz.
- **Sızıntı:** Soru normal soru gibi §5.1'e tabidir. L1 izin listesine `tiebreak` anahtarları eklenir (display ve play, `teams` modu). L2'ye "eşit kümede olmayan grup turda doğru cevabı `reveal` öncesi alamaz" testi eklenir.
- **Maliyet:** Yüksek, yaklaşık 4–6 gün. Durum makinesi, sıralama, puan log'u, üç ekran ve sızıntı testleri değişir. Opus işi.
- **Kazanç:** Adil sonuç elde edilir. Kesme dışındaki sıralama bozulmaz. `carry_points` kirlenmez.

### (e) Yarışmada ayrı eşitlik quiz'i ya da soru havuzu

Yarışma ayarına "eşitlik soruları" olarak sıradan bir quiz bağlanır (`tiebreak_quiz_id`). Oyun açılırken bu quiz'in soruları etaba bağlı olmayan bir havuza kopyalanır. Eşitlikte havuzdan sırayla soru çekilir.

- **Veri modeli:**
  - `Competition.tiebreak_quiz_id UUID NULL`. Silmede `SET NULL`, sahiplik kontrolü (`owner_id`) yapılır.
  - Oyunda `GameQuestion` satırları `stage_id NULL` ve `pool = 'tiebreak'` ile tutulur (ya da ayrı `game_tiebreak_questions`; ilk yol tabloyu ve medya kopyasını yeniden kullanır).
  - Kullanım oyun başınadır: bir havuz sorusu oyunda bir kez oynanır, sonraki etapta kalandan devam edilir.
  - Ayrı bir "havuz" editörü gerekmez; mevcut quiz editörü kullanılır.
- **Durum makinesi:**
  - (d) ile birlikte: `start_tiebreak` havuzdan bir sonraki soruyu alır.
  - (d) olmadan: `reopen_stage` sonrası `show_question {pool: tiebreak}` olur. Bu durumda tüm gruplar cevap verir ve bugünkü kusur sürer.
- **Host:** Yarışma ayarında quiz seçimi yapılır. Oyunda eşitlik kartı kalan soru sayısını gösterir.
- **Display / play:** Seçilen akışa göredir ((d) ya da bugünkü).
- **Sızıntı:** Havuz soruları "henüz gösterilmemiş soru" satırına (§5.1) girer. Host önizlemesi yalnız eşitlik varken sıradaki havuz sorusunu gösterir. Etap `total` değeri havuzu saymaz.
- **Maliyet:** Orta, yaklaşık 2–3 gün (alan + kopya + seçim + test). (d) ile birlikte toplam yaklaşık 6–8 gün.
- **Kazanç:** Quiz içeriği temiz kalır. Tüm quiz'i kapsayan etapta da çalışır. Aynı eşitlik quiz'i birçok yarışmada kullanılabilir. Tema yarışmadan geldiği için görünüm tutarlı kalır.

## Karşılaştırma

| | Bütün quiz etabında çalışır | Kesme dışını bozmaz | İçerik temiz | Yeni durum/eylem | Kaba maliyet |
|---|---|---|---|---|---|
| (a) Elle karar | ✔ | ✔ | ✔ | — | ½ gün |
| (b) Fazladan soru | Ancak yönetici quiz'i uzatırsa | ✘ | ✘ | Küçük filtre | 1–2 gün |
| (c) `reserve` işareti | ✔ | ✘ | Kısmen | Küçük filtre | 2–3 gün |
| (d) Eşitlik turu | Soru kaynağına bağlı | ✔ | — | `start_tiebreak`, yeni olay türü | 4–6 gün |
| (e) Eşitlik quiz'i | ✔ | (d) ile ✔, tek başına ✘ | ✔ | Havuz seçimi | 2–3 gün |

## Öneri

**(d) + (e) birlikte, (a) her zaman geri düşüş olarak kalsın; (b) ve (c) alınmasın.**

- Soru kaynağı (e) olsun: yarışmaya bağlı ayrı bir eşitlik quiz'i. Bütün quiz etabında çalışır, quiz içeriğini kirletmez ve mevcut editörü kullanır.
- Oynanış (d) olsun: yalnız eşit gruplar cevap verir, puan toplama girmez. Bugünkü yedek soru yolunun iki kusurunu (sıralamanın kayması, `carry_points` kirlenmesi) birlikte kapatır.
- Havuz boşsa, yarışmaya eşitlik quiz'i bağlanmamışsa ya da host istemiyorsa (a) ile karar verilir.
- Bugünkü "`reopen_stage` + oynanmamış etap sorusu" yolu kaldırılır. `reopen_stage` yalnız yanlışlıkla bitirmeyi geri alır.

**Daha ucuz ara adım:** Takvim sıkışıksa önce yalnız (a) uygulanabilir (yedek soru yolu silinir, ½ gün). (d) + (e) sonraya bırakılır. Bu durumda S09 "Açık" kalır ve ROADMAP'e not düşülür.

## Kullanıcının karar vereceği sorular

1. (d) + (e) mi, yalnız (a) mı, başka bir kombinasyon mu?
2. (d) seçilirse: display eşit grupların kimliğini gösterebilir mi? Bugün göstermiyor.
3. (d) seçilirse: tur başına tek soru mu (her tur host başlatır), yoksa "ilk farkta biter" ani ölüm mü? Öneri: tur başına tek soru, host tekrar başlatır.
4. (e) seçilirse: havuz soruları etaplar arasında paylaşılsın mı (oyun başına bir kez), yoksa her etabın kendi eşitlik quiz'i mi olsun? Öneri: paylaşılsın.
