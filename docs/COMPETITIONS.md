# Yarışma — Plan (2026-12-14)

Etap sistemi ve hazır gruplar quiz'den ayrılıp yeni bir içerik nesnesine, **Yarışma**'ya taşınır. Quiz'in kendi "Oyna"sı **hızlı oyun** olur: açık giriş (PIN/QR), tek tur.

Çalışma zamanı (oyun, etap, `StageTeam`, eleme, puan taşıma, host/display/play, SSE, sızıntı kuralları) **değişmez**; o katman zaten quiz'den bağımsızdır. Değişen yalnız içerik katmanı ve oyun açılışıdır.

## Kararlar

| # | Karar |
|---|---|
| Y1 | **Quiz = hızlı oyun.** Quiz'den açılan oyun yalnız `join_mode = open`, tek etap. Quiz'in "Oyna" diyalogundan hazır grup modu ve etap planı kalkar. |
| Y2 | **Yarışma = hazır gruplar + etaplar.** Yarışmadan açılan oyun yalnız `join_mode = teams`. Tek etaplı hazır grup oyunu, tek etaplı bir yarışmadır. |
| Y3 | **Etap = quiz + isteğe bağlı dilim.** Her etap bir `quiz_id` ve isteğe bağlı `question_count` taşır. Sorular quiz başına bir imleçle, etap sırasıyla alınır: `question_count` verilirse o quiz'in sıradaki N sorusu, verilmezse kalanların tamamı. Böylece aynı quiz ardışık etaplara bölünebilir. Her etapta ≥ 1 soru olmalıdır. |
| Y4 | **Tema yarışmadan gelir.** Etap quiz'lerinin `theme_id`'si yok sayılır; oyunun tek `theme_id`'si kalır. |
| Y5 | **Kopyalama açılışta, hepsi birden.** Tek transaction (bugünkü §3.3 gibi). Oyun açıldıktan sonra quiz'de yapılan düzenleme o oyuna yansımaz; stüdyo bunu yarışma ekranında söyler. |
| Y6 | **Dil: varsayılana düş.** Oyunun dilleri yarışmanın `content_locales`/`default_locale` değerleridir. Etap quiz'inde eksik olan dil, kopyalama sırasında o quiz'in `default_locale` metniyle doldurulur. Açılış reddedilmez; hazırlık kontrolü `missing_translation` uyarısı verir. |
| Y7 | **Quiz silme engellenir.** Bir yarışmanın etabında kullanılan quiz silinemez: 409 `quiz_in_competition` + `competitions: [{id, title}]`. Önce etaptan çıkarılır (temalardaki `theme_in_use` deseni). |
| Y8 | **Eski hazır gruplar otomatik taşınır.** Hazır grubu olan her quiz için, o quiz'i tek etap olarak içeren bir yarışma oluşturulur ve gruplar oraya geçer. Kart kodları (`join_code`) değişmez; basılı kartlar çalışmaya devam eder. |
| Y9 | **Eşitlik:** ayrı karar notu, [TIEBREAK.md](TIEBREAK.md). Eşitlik soruları yarışmaya bağlı ayrı bir quiz'den gelir ve yalnız eşit gruplar cevap verir; elle karar her zaman geri düşüştür. Bugünkü "`reopen_stage` ile oynanmamış soru" yolu kalkar. |
| Y10 | **Kapsam dışı (ilk sürüm):** dallanma (kazanan A'ya, kaybeden B'ye), etap tarih/zamanlaması, yarışmalar arası ortak grup havuzu. Eleme doğrusal kalır (`position + 1`). |

## Şema

- **`competitions`**: `id`, `owner_id` (FK users, RESTRICT), `title` LocalizedText, `description?`, `content_locales`, `default_locale`, `answer_mode`, `players_enabled`, `theme_id?` (FK themes, SET NULL), `cover_asset_id?`, `tiebreak_quiz_id?` (Y9; FK quizzes, RESTRICT), `created_at`, `updated_at`. İndeks: (`owner_id`, `updated_at DESC`, `id`).
- **`competition_stages`**: `id`, `competition_id` (FK CASCADE), `position` (UNIQUE ile `competition_id`), `quiz_id` (FK quizzes, RESTRICT, Y7), `title?` (yoksa quiz başlığı), `question_count?` (≥ 1), `advance_count?`, `carry_points`, `answer_mode?`, `scoring_rule`. Bugünkü `stages` öğesinin alanları; kurallar §3.5'teki gibi (en çok 10 etap, son etapta `advance_count` NULL, `carry_points` yalnız `advance_count` doluyken).
- **`quiz_teams` → `competition_teams`**: tablo ve `quiz_id` → `competition_id` yeniden adlandırılır. Diğer alanlar ve kurallar (`join_code`, renk/şekil benzersizliği, en çok 40) aynı kalır; kilit artık yarışma satırında alınır.
- **`game_teams.quiz_team_id` → `competition_team_id`** (FK SET NULL).
- **`games`**: `quiz_id` NULL olabilir, `competition_id` (FK CASCADE) eklenir. CHECK: tam olarak biri dolu; `quiz_id` doluysa `join_mode = 'open'`, `competition_id` doluysa `join_mode = 'teams'`. Açık oyun tekilliği iki kısmi indekse bölünür: UNIQUE(`quiz_id`) WHERE `status = 'open'` (mevcut) ve UNIQUE(`competition_id`) WHERE `status = 'open'`. İndeks: (`competition_id`, `started_at DESC`).
- Sahiplik: `competitions.owner_id`. Etap quiz'leri ve eşitlik quiz'i aynı hesaba ait olmalı; değilse `not_found` (ACCOUNTS A2).
- `TestMigrateSQLMatchesAutoMigrate` iki yolun eşitliğini korur.

## Göç (Y8)

Tek migration içinde:
1. Hazır grubu olan her quiz için bir `competition` oluşturulur (sahip, başlık, diller, `answer_mode`, `players_enabled`, tema ve kapak quiz'den) ve `position = 0` olan, dilimsiz tek bir etap eklenir.
2. `quiz_teams` satırları bu yarışmaya bağlanır (`competition_id`).
3. Aynı quiz'in `join_mode = 'teams'` oyunları yeni yarışmaya taşınır (`competition_id` dolar, `quiz_id` NULL olur). Açık giriş oyunları quiz'de kalır.
4. Açık hazır grup oyunları da taşınır (sorular oyunda dondurulmuştur); göç öncesi oyunları bitirmek gerekmez. İlk sürümdeki bu ön koşul üretim dağıtımını durdurduğu için kaldırıldı (2026-12-14).

## API

Yarışma (admin): §8.3/8.4'teki quiz uçlarının karşılığı.

| Yöntem | Yol | Not |
|---|---|---|
| GET/POST | `/competitions` | Liste (`q`, imleç) ve oluşturma |
| GET/PATCH/DELETE | `/competitions/:id` | Silme `{confirm_title}`; açık oyun varsa 409 `game_open` |
| PUT | `/competitions/:id/stages` | Tam etap listesi (sıra = dizi sırası). Kurallar Y3 ve §3.5; 400 `stage_limit`, `advance_without_next_stage`, `validation_failed` (dilim quiz'in soru sayısını aşıyor, başka hesabın quiz'i) |
| GET | `/competitions/:id/readiness` | Sorunlar: `no_stages`, `stage_empty` (dilim boş), `not_enough_teams`, etap quiz'lerinden gelen `missing_default_text`. Uyarılar: `missing_translation` (+`locale`, etap referansıyla) |
| GET/POST | `/competitions/:id/games` | Açılış gövdesi: `{team_ids?, host_label?, request_id}`; etap planı artık gövdede değil, yarışmadan okunur. 409 `game_open`, 422 `competition_not_ready` |
| GET/POST | `/competitions/:id/teams` | Bugünkü `/quizzes/:id/teams` uçları |
| PATCH/DELETE | `/competition-teams/:id`, `POST …/rotate-code`, `PUT /competitions/:id/teams/order` | Bugünkü `quiz-teams` uçları |

Değişen uçlar:
- `POST /quizzes/:id/games`: yalnız `{host_label?, request_id}`. `join_mode`, `stages` ve `team_ids` kalkar (gönderilirse 400 `validation_failed`).
- `GET /quizzes/:id/readiness`: `join_mode` parametresi ve `not_enough_teams` kalkar.
- `DELETE /quizzes/:id`: 409 `quiz_in_competition` (Y7).
- `GET /quizzes` öğesinden `team_count` kalkar.
- `POST /host/game/teams`: `{competition_team_id}`.
- Grup kodu ile giriş: kod, kartın yarışmasındaki açık oyuna çözülür; yoksa 409 `no_open_game` (davranış aynı).
- Hata kodları `errors.<kod>` olarak TR ve EN'de birlikte eklenir.

## Açılış akışı (`POST /competitions/:id/games`)

Bugünkü §3.3 transaction'ı, şu farklarla:
- Kilit yarışma satırında ve etap quiz'lerinde (`FOR NO KEY UPDATE`, sabit sırada: quiz id'leri artan, kilitlenme olmasın) alınır.
- `Game`: başlık, diller, `answer_mode`, `players_enabled`, `theme_id` yarışmadan gelir.
- Her etap için `GameStage` yazılır; sorular ve şıklar quiz imleciyle kopyalanır (Y3), eksik diller doldurulur (Y6). Slaytlar (§3.8a) sorularıyla birlikte gelir.
- Gruplar `competition_teams`'den kopyalanır ve ilk etaba eklenir; ilk etabın oturumu `lobby` açılır, host oturumu üretilir. Bunlar bugünküyle aynıdır.

## Stüdyo

- Kenar menüde yeni **Yarışmalar** girişi. Liste ekranı quiz listesinin deseniyle aynı.
- Yarışma düzenleyicisi üç bölüm: **Genel** (başlık, diller, tema, cevap modu), **Etaplar** (sürükle-bırak sıralı liste; her satırda quiz seçici, isteğe bağlı soru sayısı, ilerleyen grup sayısı, puan taşıma), **Gruplar** (bugünkü hazır grup ekranı, yeri değişir). Eşitlik quiz'i seçimi Genel'de yer alır.
- "Oyna": hazırlık kontrolü, ardından grup seçimi. Etap planı artık bu diyalogda değil.
- Quiz'in "Oyna" diyalogu sadeleşir: katılım modu seçimi ve etap planı kalkar.
- Quiz düzenleyicisinden **Gruplar** sekmesi kalkar; quiz'i kullanan yarışmalar salt okunur bir listede gösterilir.
- Ekran tasarımı DESIGN.md'de ilgili bölüme eklenir (Y kararlarına göre).

## Güncellenecek dokümanlar (uygulamayla aynı değişiklikte)

- `PROJECT_CONTEXT.md`: §3.3 (oyun açılışı, CHECK'ler), §3.5 (etap planı → `competition_stages`), §3.6 (`QuizTeam` → `CompetitionTeam`), §6.6 + §4.3 (eşitlik, TIEBREAK kararına göre), §8.3/8.4, §11 (yeni hata kodları), S-tablosu: S09, S32, S35, S38.
- `DESIGN.md`: stüdyo yarışma ekranları.
- `ROADMAP.md`: yeni faz.
- `frontend/src/lib/changelog.ts`: PR'dan önce TR+EN madde.

## Adımlar

Her adım derlenir ve testleri yeşil kalır.

1. **Şema ve göç:** yeni tablolar, yeniden adlandırmalar, `games` CHECK/indeksleri, Y8 göçü, göç testi.
2. **Yarışma CRUD + etaplar + gruplar** (backend, sahiplik denetimiyle), entegrasyon testleri.
3. **Açılış akışı:** `POST /competitions/:id/games`; quiz imleci ve dil doldurma için tablo testleri; mevcut sızıntı testleri (L1/L2b) yarışmadan açılan oyunda da çalıştırılır.
4. **Quiz sadeleşmesi:** quiz açılışı yalnız `open`, quiz uçlarından grup alanlarının kaldırılması, Y7.
5. **Stüdyo:** Yarışmalar menüsü, düzenleyici, "Oyna"; quiz ekranlarının sadeleşmesi; çeviriler; e2e akışı (yarışma oluştur → 2 etap → oyna → eleme).
6. **Eşitlik** (TIEBREAK.md): ayrı bir PR; kendi şartname güncellemesiyle.

Notlar:
- Y3'te imleç quiz başına tutulur. Aynı quiz dilimsiz olarak iki etapta kullanılırsa ikincisi boş kalır ve hazırlık kontrolü `stage_empty` verir. Aynı soruları iki kez oynatmak istenmiyor varsayıldı.
- Adım 1–4 tek bir backend fazıdır ve uzun sürer; alt ajana verilecekse brief'te yalnız bu belge ile §3.3–3.7, §8.3/8.4 yeterlidir.
