/**
 * Sürüm notları: tek kaynak. Sitedeki sürüm, dizinin ilk (en yeni) girdisidir.
 * Sürüm biçimi `YYYY.AA.N` (N: o aydaki sıra). Kod adı okul/kırtasiye temalı tek kelimedir ve aya aittir:
 * aynı ayın bütün sürümleri aynı adı taşır (2026.12.* = Cetvel), yeni ay yeni ad alır.
 * Elle yazılmaz: PR'lar notunu `frontend/release-notes/` altına ekler, sürüm PR'ı buraya toplar (CODING_RULES §9).
 */
export interface Release {
  version: string
  codename: string
  /** ISO tarih (YYYY-AA-GG). */
  date: string
  items: { tr: string[]; en: string[] }
}

/** Beta bitince false yapılır; rozet ve "Beta" ibaresi kalkar. */
export const BETA: boolean = true

export const RELEASES: readonly Release[] = [
  {
    version: '2027.01.1',
    codename: 'Gönye',
    date: '2027-01-02',
    items: {
      tr: [
        'Stüdyodan ve oyun sonunda host ekranından hata bildirebilir, fikrinizi yazabilirsiniz. Sorun çözülünce Bildirimler\'den haber verilir.',
        'Quiz ayarları artık kendiliğinden kaydediliyor; Kaydet düğmesine basmanız gerekmiyor.',
      ],
      en: [
        'You can report a bug or share an idea from the studio and from the host screen after a game. You get a notification when it is resolved.',
        'Quiz settings now save automatically, so you no longer need to press Save.',
      ],
    },
  },
  {
    version: '2026.12.21',
    codename: 'Cetvel',
    date: '2026-12-28',
    items: {
      tr: [
        'Kalabalık oyunlarda telefonlar daha hızlı: verdiğiniz cevap çok daha çabuk kaydedilir.',
        'Kalabalık oyunlarda katılmak ve yeni soruya geçmek hızlandı; telefonlar daha az internet harcar.',
      ],
      en: [
        'Phones are faster in crowded games: your answer is saved much sooner.',
        'Joining and moving to the next question are faster in crowded games, and phones use less data.',
      ],
    },
  },
  {
    version: '2026.12.20',
    codename: 'Cetvel',
    date: '2026-12-27',
    items: {
      tr: [
        'Açılış sayfası yenilendi: kendi kendine oynayan küçük bir oyun var, telefondaki şıklara siz de basabilirsiniz.',
        'Hesabı olmayanlar artık stüdyo girişindeki “Hesap isteyin” formuyla hesap isteyebilir.',
      ],
      en: [
        'The home page has a new look: a small game plays by itself, and you can press the phone buttons too.',
        'If you don’t have an account, you can now ask for one with the “Request an account” form on the studio sign-in.',
      ],
    },
  },
  {
    version: '2026.12.19',
    codename: 'Cetvel',
    date: '2026-12-27',
    items: {
      tr: [
        'Grup kartları A4 kâğıda göre basılır: sayfada 8 küçük ya da 2 büyük kart. Aynı sayfalar PDF olarak indirilebilir.',
        'Her grubun kartı görsel olarak indirilir ya da telefondan gönderilir; giriş bağlantısı hazır mesaj olarak kopyalanır.',
        'Tarayıcı sekmeleri artık sayfanın adını taşır: “Quizler”, “Host · quiz adı”, “Salon ekranı”.',
        'Sorla bağlantısı paylaşılınca görselli bir tanıtım kartı çıkar.',
        'Quiz kartlarında Oyna düğmesi kapağın üstüne binmez; sorusu olmayan quizde yerine “Soru ekle” durur.',
        'Telefonda quiz adı kesilmeden görünür; geçmiş oyunlar ve ayarlar ⋯ menüsündedir.',
        'Yarışma sayfaları yüklenemezse “Tekrar dene” düğmesi çıkar.',
        'Yanlış PIN ve diğer uyarılar ne yapılacağını daha açık söyler; hata sayfaları tek düzende.',
        'Yan tutulan telefonda bütün şıklar kaydırmadan görünür.',
        'Uzun grup adları podyumda ve basılı kartlarda kesilmeden yazılır.',
        'Telefonda doğru, yanlış ve cevapsız sonuç ilk bakışta ayırt edilir.',
        'Etapsız oyunda son sorudan sonra tek “Oyunu bitir” düğmesi ve tek onay yeter; sıraları yine siz açarsınız.',
        'Etapsız oyunlarda ekranlarda ve telefonlarda artık “etap” yazmaz.',
      ],
      en: [
        'Team cards now print to fit A4: 8 small or 2 large cards per page. You can also download the same pages as a PDF.',
        'Each team’s card can be downloaded as an image or sent from your phone, and its join link can be copied as a ready-made message.',
        'Browser tabs now carry the page name: “Quizzes”, “Host · quiz name”, “Hall screen”.',
        'Sharing a Sorla link shows a preview card with an image.',
        'On quiz cards the Play button no longer covers the cover image; a quiz without questions shows “Add question” instead.',
        'On phones the quiz name is shown in full; past games and settings are in the ⋯ menu.',
        'Competition pages offer a “Retry” button when they fail to load.',
        'A wrong PIN and other warnings say more clearly what to do, and error pages share one layout.',
        'When a phone is held sideways, all options are visible without scrolling.',
        'Long team names are no longer cut off on the podium and on printed cards.',
        'On phones, correct, wrong and unanswered results are easy to tell apart at a glance.',
        'In games without stages, one “Finish game” button and one confirmation are enough after the last question; you still reveal the places yourself.',
        'Games without stages no longer mention “stage” on screens and phones.',
      ],
    },
  },
  {
    version: '2026.12.18',
    codename: 'Cetvel',
    date: '2026-12-27',
    items: {
      tr: [
        'Sorla’yı telefonunuzun ana ekranına ekleyebilirsiniz; simgesine dokununca tarayıcı çubukları olmadan açılır.',
        'Oyun sürerken telefonların, sunucu masasının ve yarışma ekranının ışığı kendiliğinden kapanmaz.',
        'Girişte “Bu cihazda oturumumu açık tut” kutusunu işaretlerseniz 30 gün boyunca yeniden şifre yazmazsınız. Oturumu açık cihazları “Hesap ayarları”nda görür, tek tek kapatabilirsiniz.',
        'Stüdyodan çıkmadan bir oyuna katılın: menüdeki “Oyuna katıl”a basıp PIN’i ya da grup kodunu yazın. “Stüdyoya dön” ile ayrılsanız da grubunuz oyunda kalır.',
        'Yardım sayfası yenilendi: konular resimli kartlarda durur, her konu kendi sayfasında videosu, numaralı adımları ve notlarıyla açılır.',
      ],
      en: [
        'Add Sorla to your phone’s home screen; tap the icon and it opens without the browser bars.',
        'Phones, the host desk and the big screen no longer go dark by themselves during a game.',
        'Tick “Keep me signed in on this device” when you sign in and you won’t have to type your password again for 30 days. “Account settings” lists those devices, and you can sign out of each one.',
        'Join a game without leaving the studio: choose “Join a game” in the menu and enter the PIN or team code. Your team stays in the game when you go “Back to studio”.',
        'The help page has a new look: topics are shown as picture cards, and each one opens on its own page with its video, numbered steps and notes.',
      ],
    },
  },
  {
    version: '2026.12.17',
    codename: 'Cetvel',
    date: '2026-12-26',
    items: {
      tr: [
        'Yeni “Keşfet” sayfası: başka hesapların paylaştığı quizleri arayın, kategori, kitle ve dile göre süzün, sorularını inceleyin ve demo olarak deneyin.',
        'Beğendiğiniz quizi “Quizlerime ekle” ile hesabınıza kopyalayın ya da yalnız seçtiğiniz soruları yeni bir quize veya kendi quizinizin sonuna ekleyin. Kopya sizindir; asıl quiz değişse de etkilenmez.',
        'Kendi quizinizi ayarlarındaki “Paylaşım” bölümünden Keşfet’e açabilir, istediğiniz an yeniden özel yapabilirsiniz. Siz paylaşmadıkça quizleriniz özel kalır.',
        'Uygun olmayan bir quizi “Bildir” ile haber verebilirsiniz; quizin sahibi kimin bildirdiğini görmez.',
        'Bildirim zili: hesabınız ya da paylaştığınız quizler hakkında bir işlem yapılınca haberiniz olur.',
        'Hesap adınızı “Hesap ayarları”ndan kendiniz değiştirebilirsiniz.',
        'Aynı sayfada paketinizi, açık oyun ve grup sınırlarınızı, ayrı bir bölümde de depolama alanınızın ne kadarının dolu olduğunu görürsünüz.',
        'Sorla’nın diskinde yer çok azalırsa yeni dosya yükleme bir süre durur; oyunlar etkilenmez.',
        'Cevap açılırken soru, görsel ve şık yazıları artık yerinden sıçramaz; bütün temalarda geçişler düzgün akar.',
        'Süre başlarken ve biterken PIN ile telefondaki yazılar kaymaz.',
        'Puan tablosundan etap sonucuna geçiş yumuşadı.',
        'Kendi teması olan soruya geçerken perde artık iki kez açılıp kapanmaz.',
        'Stüdyoda arama yazıp hemen bir karta tıklayınca sayfa artık her seferinde açılır.',
      ],
      en: [
        'New “Explore” page: search the quizzes other accounts share, filter by category, audience and language, look through the questions and try them as a demo.',
        'Copy a quiz you like with “Add to my quizzes”, or add only the questions you select to a new quiz or to the end of one of your own. The copy is yours and stays the same if the original changes.',
        'Share your own quiz in Explore from the “Sharing” section of its settings, and make it private again whenever you like. Your quizzes stay private unless you share them.',
        'Use “Report” to tell us about an unsuitable quiz; its owner does not see who reported it.',
        'Notification bell: you are told when something is done about your account or the quizzes you share.',
        'You can change your account name yourself in “Account settings”.',
        'The same page shows your plan with your open game and team limits, and a separate section shows how much of your storage is used.',
        'If Sorla’s disk is almost full, new uploads pause for a while; games are not affected.',
        'The question, picture and option texts no longer jump when the answer is revealed; transitions run smoothly in every theme.',
        'The PIN and the text on phones no longer shift when the timer starts or ends.',
        'The change from the scoreboard to the stage results is smoother.',
        'The curtain no longer plays twice when moving to a question with its own theme.',
        'Typing a search in the studio and clicking a card right away now always opens it.',
      ],
    },
  },
  {
    version: '2026.12.16',
    codename: 'Cetvel',
    date: '2026-12-25',
    items: {
      tr: [
        'Canlı demo: hazır bir oyunu tek başınıza baştan sona yönetin. Kumanda ve yarışma ekranı yan yana durur, dört sahte grup kendiliğinden cevap verir. Demo listelerinize girmez, çıkınca silinir. Anasayfadaki “Canlı demo” ile açılır.',
        'Stüdyoya girince bir kez kısa bir rehber açılır; hesap menüsündeki “Kısa rehber” ile yeniden açabilirsiniz.',
        'Yeni yardım sayfası bütün özellikleri anlatır; her konunun resmi ve kısa, seslendirmeli videosu vardır. Stüdyodan ve ana sayfadan açılır, giriş gerekmez.',
        'Canlı demoyu kendi quizlerinizle ve yarışmalarınızla da açabilirsiniz: kartın menüsünden ya da “Oyna” penceresinden “Demo olarak dene”yi seçin. Quiziniz değişmez, geçmişine kayıt eklenmez.',
        'Demoya kendi telefonunuzla da katılabilirsiniz; girdiğiniz grubun cevabını siz verirsiniz, sahte gruplar oynamayı sürdürür.',
      ],
      en: [
        'Live demo: run a ready-made game from start to finish on your own. Your controls and the big screen sit side by side, and four pretend teams answer by themselves. The demo stays out of your lists and is deleted when you leave. Open it with “Live demo” on the studio home page.',
        'A short guide opens once when you enter the studio; reopen it any time with “Quick guide” in the account menu.',
        'The new help page covers every feature, with a picture and a short narrated video for each topic. Open it from the studio or the front page, no sign-in needed.',
        'You can also run the live demo with your own quizzes and competitions: choose “Try as a demo” from the card menu or the “Play” window. Your quiz stays as it is and nothing is added to its history.',
        'You can join the demo with your own phone too; you answer for the team you join, and the pretend teams keep playing.',
      ],
    },
  },
  {
    version: '2026.12.15',
    codename: 'Cetvel',
    date: '2026-12-25',
    items: {
      tr: [
        'Büyük final: son 3 soruda (10 sorudan kısa oyunda son soruda) puanlar ekranda ve telefonlarda gizlenir. Oyun bitince perde iner; puan yarışı, üçüncü, ikinci ve birinci sizin düğmenizle açılır.',
        'Birinci açılınca ekranı kazanan grubun rengi kaplar, telefonunda “Kazandınız!” yazar. Beklemek istemeyen sunucu “Podyuma geç” ile adımları atlar.',
        'Büyük final var olan ve yeni bütün quizlerde, yarışmalarda açık gelir. Quizin ayarlarından ya da oyun sırasında “Düzelt ve ayarlar”dan kapatılır.',
        'Oyunun sonunda birincilik eşit kalırsa sunucu seçer: yalnız eşit grupların yanıtladığı bir eşitlik turu, ortak birincilik ya da tek birinci. Tur soruları yarışmaya bağlanan eşitlik quizinden gelir.',
        'Yeni hesap açılınca ya da şifre sıfırlanınca size bir bağlantı gönderilir ve şifrenizi kendiniz belirlersiniz. Bağlantı 48 saat geçerlidir ve bir kez kullanılır.',
      ],
      en: [
        'Grand final: scores are hidden on the screen and on phones for the last 3 questions (the last one in games shorter than 10). When the game ends a curtain drops, and your button opens the score race, then third, second and first place.',
        'When first place is revealed, the winning team’s color fills the screen and its phone says “You won!”. Hosts who do not want to wait can use “Skip to podium”.',
        'The grand final is on in all existing and new quizzes and competitions. Turn it off in the quiz settings, or during a game under “Fix and settings”.',
        'If first place is tied at the end, the host decides: a tiebreak round only the tied teams answer, a shared first place, or a single winner. Round questions come from the tiebreak quiz linked to the competition.',
        'When your account is created or your password is reset, you are sent a link and choose the password yourself. The link is valid for 48 hours and works once.',
      ],
    },
  },
  {
    version: '2026.12.14',
    codename: 'Cetvel',
    date: '2026-12-24',
    items: {
      tr: [
        'Oyun sırasında sekmesi kapanan ya da QR’ı yeniden okutan telefon, adını yazmadan aynı gruba ve puana döner.',
        'Yarışmacılar “Oyundan çık” ile ayrılabilir. PIN’le girilen oyunlarda grup sıralamadan düşer, isteyen yeni bir adla yeniden katılır.',
        'Sorla telefonda açıkken okutulan QR artık PIN sormaz.',
        'Telefon ekranları zayıf bağlantıda daha çabuk güncellenir.',
        'Puan durumunda grup adlarındaki ş, ç ve g gibi harflerin altı artık kesilmez.',
        'Telefonu kapanan grup 30 saniye sonra “bağlantı yok” görünür ve cevabı beklenmez. Lobide 2 dakika kopuk kalan grup, PIN’le girilen oyunlarda kendiliğinden çıkar.',
        'Telefon değiştiren grup aynı adı yazıp “Bu grup benim” der; sunucu onaylayınca puanıyla devam eder.',
        '“Oyunu bitir” artık sorar: son sıralama gösterilsin mi, oyun sonuçsuz mu kapansın. Unutulan oyun 12 saat sonra kendiliğinden kapanır.',
        'Bir soruyu puansız iptal edebilir ya da sonra tekrar sorulmak üzere atlayabilirsiniz.',
        'Slaytlar düzenlenirken canlı önizlenir ve her slayta kendi teması seçilebilir.',
        'Videonun başı ve sonu bir barla ayarlanır; süre 1.30 biçiminde de yazılabilir.',
        'Stüdyonun yeni anasayfası açık oyunları, son quizleri ve son sonuçları gösterir; logoya tıklayınca açılır.',
        'Soru ve şık seslerinin başı ve sonu da barla ayarlanır; dinleme düğmeleri Sorla’nın kendi görünümüne geçti.',
        'Sunucu soru sesini ve her şıkkın sesini ayrı ayrı çalıp durdurabilir; ekranda o an hangi sesin çaldığı görünür.',
        '“Şıklar süreyle birlikte gelsin” ayarı: ekranda önce yalnız soru görünür, şıklar süre başlayınca gelir. Quizde seçilir, sunucu oyun sırasında değiştirebilir.',
      ],
      en: [
        'A phone that closes its tab or scans the QR code again during a game returns to the same team and score without typing its name.',
        'Players can leave with “Leave game”. In games joined with a PIN, the team drops out of the standings and can join again with a new name.',
        'Scanning the QR code while Sorla is already open on the phone no longer asks for the PIN.',
        'Phone screens update faster on a weak connection.',
        'Letters such as ş, ç and g are no longer cut off at the bottom in team names on the scoreboard.',
        'A team whose phone goes silent shows as “not connected” after 30 seconds and is no longer waited for. In games joined with a PIN, a team that stays disconnected in the lobby for 2 minutes is removed.',
        'A team that changes phones can type the same name and choose “This is my team”; once the host approves, it continues with its score.',
        '“End game” now asks whether to show the final ranking or close without results. A forgotten game closes by itself after 12 hours.',
        'You can void a question without points, or skip it and ask it again later.',
        'Slides have a live preview while you edit them, and each slide can have its own theme.',
        'Set the start and end of a video with a trim bar; times can also be typed as 1.30.',
        'The new studio home shows open games, recent quizzes and recent results; click the logo to open it.',
        'Question and option audio can be trimmed with the bar too, and the audio player now matches Sorla’s own look.',
        'The host can play and pause the question audio and each option’s audio separately; the screen shows which one is playing.',
        'New setting, “Show the options with the timer”: the screen shows only the question first and the options appear when the timer starts. Choose it in the quiz; the host can change it during the game.',
      ],
    },
  },
  {
    version: '2026.12.13',
    codename: 'Cetvel',
    date: '2026-12-24',
    items: {
      tr: [
        'Stüdyonun sade görünümü artık sunucu ekranında, giriş sayfasında ve telefonda katılırken de var. Telefon, oyunun temasına ilk soruyla geçer.',
        'Minimal tema yenilendi: ince çizgili yumuşak kartlar ve turuncu vurgu. Minimal kullanan quizleriniz kendiliğinden yeni görünüme geçer, sesleri aynı kalır.',
        'Soru sesini artık videodaki gibi yönetirsiniz: sunucu ekranından çalıp durdurun, editörde başlangıç ve bitişini seçin, isterseniz sesi sunucu başlatsın. Ses, süre başlayınca kesilmez.',
      ],
      en: [
        'The studio’s clean look now also covers the host screen, the home page and joining on a phone. Phones switch to the game’s theme with the first question.',
        'The Minimal theme has a new look: soft cards with thin lines and an orange accent. Quizzes that use Minimal switch to it automatically and keep their sounds.',
        'You can now control question audio like video: play and pause it from the host screen, set its start and end in the editor, and choose to have the host start it. Audio no longer stops when the timer starts.',
      ],
    },
  },
  {
    version: '2026.12.12',
    codename: 'Cetvel',
    date: '2026-12-23',
    items: {
      tr: [
        'Tema önizlemesi artık boş kalmaz; sayfayı yenilemeniz gerekmez.',
        'Lobide “Katılımı kapat” ile yeni grup girişini durdurun, “Grupları çıkar” ile istemediğiniz grupları tek seferde çıkarın.',
        'Her hesabın 500 MB medya alanı var. Alan dolunca yalnız yeni yükleme durur; medya kütüphanesinden kullanmadığınız dosyaları silerek yer açarsınız.',
        'Güvenlik güncellemeleri yapıldı.',
      ],
      en: [
        'The theme preview no longer stays blank, so you don’t need to refresh the page.',
        'In the lobby, stop new teams from entering with “Close joining” and remove unwanted teams in one go with “Remove teams”.',
        'Each account has 500 MB of media storage. When it is full only new uploads stop; free up space by deleting files you don’t use from the media library.',
        'Security updates.',
      ],
    },
  },
  {
    version: '2026.12.11',
    codename: 'Cetvel',
    date: '2026-12-22',
    items: {
      tr: [
        'Artık her sorunun kendi teması olabilir: soru editöründeki “Tema” düğmesinden seçin, isterseniz bir soru aralığına birden uygulayın. Ekran ve telefonlar soruyla birlikte değişir.',
        'Stüdyo yenilendi: daha sade bir görünüm, koyu tema, simgeli ve küçülebilen menü. Telefonda menü altta durur.',
        'Quiz kartlarında ilk soru, yarışma kartlarında etaplar kendi temasıyla görünür. Açık oyununuz varsa Quizler’in üstündeki “Oyuna dön” ile kaldığınız yerden sürdürürsünüz.',
        'Soru editöründe bütün ayarlar altta tek çubukta. Süreyi (1 saate kadar) ve puanı elle yazabilir, bir soru aralığına birden uygulayabilirsiniz.',
        'Word, WhatsApp ya da PDF’ten kopyaladığınız soruları “Metin yapıştır” ile ekleyin; doğru şıkkı işaretleyip kontrol edersiniz.',
        'Yanlışlıkla sildiğiniz soruyu ya da toplu değişikliği “Geri al” ile geri getirirsiniz.',
        '“Oyna” penceresi eksik soruları gösterir ve sizi doğrudan o soruya götürür.',
        'Medya kütüphanesi resimli kartlara geçti; telefonda da düzgün görünür.',
      ],
      en: [
        'Each question can now have its own theme: pick it with the “Theme” button in the question editor, or apply it to a range of questions at once. The big screen and phones change along with the question.',
        'The studio has a new look: cleaner pages, a dark theme, and a menu with icons that you can collapse. On phones the menu sits at the bottom.',
        'Quiz cards show the first question and competition cards show the stages, each in its own theme. If a game is open, pick up where you left off with “Back to the game” at the top of Quizzes.',
        'All question settings are now in one bar at the bottom of the editor. Type the time (up to 1 hour) and points, or apply them to a range of questions at once.',
        'Add questions copied from Word, WhatsApp or a PDF with “Paste text”; mark the right answers and check them before adding.',
        'Bring back a question you deleted by mistake, or undo a bulk change, with “Undo”.',
        'The “Play” window lists incomplete questions and takes you straight to them.',
        'The media library now uses picture cards and displays properly on phones.',
      ],
    },
  },
  {
    version: '2026.12.10',
    codename: 'Cetvel',
    date: '2026-12-22',
    items: {
      tr: [
        'Altı yeni tema: Minimal, Kara tahta, Cyberpunk, Retro arcade, TV stüdyosu ve Uzay. Her birinin kendi görünümü, hareketleri ve sesleri var; logonuzu ekleyebilirsiniz.',
        'Temalar ekranı artık bir galeri: bir karta basıp temayı hareketli ve sesli izleyin, “Quiz’de kullan” ile hemen seçin.',
        'Tema düzenleyici sadeleşti: önizleme hep görünür, hazır renklerden birini ya da okulunuzun rengini seçersiniz.',
        'Sayfa geçişleri ve ekrandaki hareketler daha akıcı.',
        'Süre başlarken ve biterken soru ve şıklar artık büyüyüp küçülmez; okuma parçalı sorularda son şık ekranın altında kalmaz.',
      ],
      en: [
        'Six new themes: Minimal, Chalkboard, Cyberpunk, Retro arcade, TV studio and Space. Each has its own look, motion and sounds, and you can add your logo.',
        'The Themes screen is now a gallery: open a card to watch the theme with motion and sound, then pick it with “Use in a quiz”.',
        'The theme editor is simpler: the preview stays in view, and you pick a ready-made color or your school’s own.',
        'Page transitions and on-screen motion are smoother.',
        'Questions and options no longer grow and shrink when the timer starts or ends, and the last option of reading-passage questions no longer falls below the screen.',
      ],
    },
  },
  {
    version: '2026.12.9',
    codename: 'Cetvel',
    date: '2026-12-21',
    items: {
      tr: ['Ana sayfada “Tanıtımı izle”: Sorla’yı bir dakikada anlatan seslendirmeli video. Telefonda dikey, bilgisayarda yatay sürüm açılır; dil sitenin diline uyar.', 'Ana sayfanın altında üyelik ve iletişim adresi: sorla@msheker.dev.'],
      en: ['“Watch the intro” on the home page: a narrated video that shows Sorla in about a minute. Phones get the vertical version, computers the wide one, in the site’s language.', 'The bottom of the home page now shows an address for accounts and contact: sorla@msheker.dev.'],
    },
  },
  {
    version: '2026.12.8',
    codename: 'Cetvel',
    date: '2026-12-19',
    items: {
      tr: [
        'Yeni soru tipi “O mu bu mu”: 2–16 giriş ikişer ikişer eşleşir, gruplar oylar, kazanan tur atlar ve sonunda şampiyon belli olur. Puan vermez, sıralamayı değiştirmez.',
        'Ekranda eşleşme tablosu, iki büyük kart, oy çubukları ve şampiyon görünür. Oylar sürerken sayım gizlidir; istersen soru ayarından açabilirsin.',
        'Gruplar telefondan A ya da B’ye basarak oy verir; cevap modu uygunsa yönetici de grup adına oy girebilir.',
        'Beraberlikte yönetici kura çeker, eşleşmeyi bir kez yeniden oylatır ya da kazananı kendisi seçer.',
        'Oyun geçmişindeki özette oylamanın kazananı, Excel sonuç dosyasında bütün eşleşmelerin yer aldığı “Oylamalar” sayfası var.',
        'Oyun geçmişinde bitmiş oyunlar için “Özet”: en zor ve en kolay soru, genel başarı, en hızlı grup, en uzun doğru serisi ve grup grup istatistikler.',
        'Oyun bitince yönetici “Özeti göster” ile ekranda sırayla en zor soruyu (kaç grup hangi şıkkı seçti), en hızlı grubu (“Şimşek”) ve en uzun doğru serisini (“Durdurulamayanlar”) açabilir.',
        'Oyun bitince telefonda grubun kendi özeti: doğru sayısı, ortalama süre, en uzun seri ve en zor soruyu bildiyse kutlama.',
        'Sonuç kartı: oyun bitince gruplar telefondan kendi kartını paylaşabilir ya da indirebilir; oyun geçmişinden oyunun ve her grubun kartı indirilir. Kart oyunun temasıyla hazırlanan bir görseldir.',
        'Oyun geçmişinde etap numaraları artık 0 yerine 1’den başlar.',
        'Fredoka’da bulunmayan ğ, ş ve İ harfleri artık ona benzeyen yuvarlak bir yazı tipiyle ve yakın kalınlıkta görünür.',
      ],
      en: [
        'New question type “This or that”: 2–16 entries face off in pairs, teams vote, winners move on and a champion is crowned. It gives no points and does not change the ranking.',
        'The screen shows the bracket, two big cards, vote bars and the champion. Counts stay hidden while voting; you can turn them on in the question settings.',
        'Teams vote by tapping A or B on their phones; if the answer mode allows it, the host can also enter votes for teams.',
        'On a tie, the host can toss a coin, have the match voted on once more or pick the winner.',
        'The summary in game history shows the winner of the vote, and the Excel results file has a “Votes” sheet with every match.',
        'Game history now has a “Summary” for finished games: hardest and easiest question, overall success, fastest team, longest correct streak and stats for each team.',
        'When a game ends, the host can press “Show summary” to reveal the toughest question (and how many teams picked each option), the fastest team (“Lightning”) and the longest correct streak (“Unstoppable”) on the screen, one by one.',
        'When a game ends, phones show the team’s own summary: correct answers, average time, longest streak and a cheer if they got the toughest question.',
        'Result cards: when a game ends, teams can share or download their own card from their phone; game history lets you download a card for the game and for each team. Cards are images in the game’s theme.',
        'Stage numbers in game history now start at 1 instead of 0.',
        'The Turkish letters ğ, ş and İ, which Fredoka does not include, now appear in a similar rounded font at a matching weight.',
      ],
    },
  },
  {
    version: '2026.12.7',
    codename: 'Cetvel',
    date: '2026-12-19',
    items: {
      tr: [
        'Fredoka yazı tipinde ğ, ş, ı ve İ harfleri artık diğer harflerle aynı görünür.',
        'Sınırı aşan bir dosya yüklendiğinde artık “Beklenmeyen bir hata oluştu” yerine verinin çok büyük olduğu yazar.',
      ],
      en: [
        'In the Fredoka font, the Turkish letters ğ, ş, ı and İ now match the rest of the text.',
        'Uploading a file over the limit now says the data is too large instead of “Something unexpected went wrong”.',
      ],
    },
  },
  {
    version: '2026.12.6',
    codename: 'Cetvel',
    date: '2026-12-18',
    items: {
      tr: ['Soru yazarken kalın, italik ve seçtiğiniz yazı tipi artık yazdığınız kutunun içinde de görünür.'],
      en: ['Bold, italic and the font you pick now show inside the box as you type a question.'],
    },
  },
  {
    version: '2026.12.5',
    codename: 'Cetvel',
    date: '2026-12-18',
    items: {
      tr: [
        'Sunucu ekranı yenilendi: süre, cevap sayısı ve sıradaki adımın düğmesi altta hep aynı yerde durur; Boşluk tuşu her zaman o düğmeye basar.',
        'Hızlı cevap girişi: grupların sözlü cevabını A–F tuşlarıyla art arda yazın; ekran sıradaki gruba kendiliğinden geçer. Değer tahmininde sayıyı yazıp Enter’a basın.',
        'Yanlış girilen cevap tek dokunuşla düzeltilir ve “Geri al” ile eski haline döner. Bağlantı koparsa girilen cevap kaybolmaz, yeniden denenir.',
        'Yansıtma ekranı başka bir cihazda da açılabilir: “Ekranı aç” penceresinden bağlantı ya da QR oluşturun.',
        'Puan verme, cevap anahtarı ve oyun ayarları “Düzelt ve ayarlar” panelinde toplandı; grup adına dokununca o grubun işlemleri açılır.',
        'Projeksiyonda cevap açılınca her şıkkın altında ilk cevap veren grupların adı yazar (en çok 5); kalanlar “+7” gibi gösterilir.',
        'Etap sonunda özet: birinci grup ve her soruyu kaç grubun doğru bildiği.',
        'Telefondan yönetirken doğru sekme kendiliğinden öne gelir.',
        'Sunucu kısayolları sadeleşti: rakamla grup seçme ile S, T, D, Z, F, R ve X tuşları kalktı. “?” yalnız o an çalışan tuşları gösterir.',
      ],
      en: [
        'Redesigned host screen: the timer, answer count and the button for the next step always stay in the same place at the bottom, and Space always presses that button.',
        'Fast answer entry: type spoken answers one after another with the A–F keys; the screen moves to the next team by itself. For estimates, type the number and press Enter.',
        'Fix a wrongly entered answer with one tap, or bring the old one back with “Undo”. If the connection drops, the entered answer is kept and can be retried.',
        'The projection display can be opened on another device too: create a link or QR code from “Open display”.',
        'Points, answer key and game settings are now together in “Fix and settings”; tap a team name for that team’s actions.',
        'When the answer is revealed, the display shows the names of the first teams to pick each option (up to 5), with the rest as “+7”.',
        'A summary at the end of each stage: the winning team and how many teams got each question right.',
        'When hosting from a phone, the right tab comes forward by itself.',
        'Simpler host shortcuts: selecting teams with number keys and the S, T, D, Z, F, R and X keys are gone. “?” shows only the keys that work right now.',
      ],
    },
  },
  {
    version: '2026.12.4',
    codename: 'Cetvel',
    date: '2026-12-18',
    items: {
      tr: [
        'Kalın ve italik: soru, şık, okuma parçası ve açıklamada kelimeleri seçip K / İ düğmesiyle (ya da Ctrl+B, Ctrl+I) vurgulayın.',
        'Dört hazır yazı tipi: Nunito, Lexend, Lora ve Fredoka. Temadan seçilir; istenen soruda ayrıca değiştirilebilir.',
        'Stüdyoda sağ tık menüsü: soru, quiz, yarışma, tema ve medya kartlarında sık kullanılan işlemler; boş alanda yeni quiz ve yarışma.',
        'Temalar çoğaltılabilir: hazır bir temanın kopyasını alıp kendinize göre düzenleyin.',
        'Sorular Excel ile eklenir: her dil için ayrı sayfası ve açıklaması olan şablonu indirip doldurun, geri yükleyin. Çoktan seçmeli, doğru/yanlış ve değer tahmini soruları desteklenir; CSV de çalışmaya devam eder.',
        'Yarışmanın hazır grupları da Excel ile eklenir: her satıra bir grup adı yazın; renk, şekil ve katılım kodu otomatik verilir.',
        'Oyun sonuçları tek Excel dosyasında: sıralama, soru analizi, grup grup cevaplar ve puan hareketleri (eski CSV indirmelerinin yerine).',
        'Quiz yedeği: sorular, slaytlar, ayarlar, görseller ve sesler tek .zip dosyasında iner; “Yedekten yükle” ile yeni quiz olarak açılır.',
        'Büyük soru dosyalarının (64 KB üstü) yayındaki sitede yüklenmemesi düzeltildi.',
      ],
      en: [
        'Bold and italic: select words in a question, option, passage or explanation and use the B / I buttons (or Ctrl+B, Ctrl+I).',
        'Four ready-made fonts: Nunito, Lexend, Lora and Fredoka. Pick one in the theme, or change it for a single question.',
        'Right-click menu in the studio: common actions on question, quiz, competition, theme and media cards; new quiz and competition on empty space.',
        'Themes can be duplicated: copy a ready-made theme and make it your own.',
        'Add questions with Excel: download the template (one sheet per language, with instructions), fill it in and upload it. Multiple choice, true/false and estimate questions are supported; CSV still works.',
        'Add a competition’s prepared teams with Excel too: write one team name per row; color, shape and join code are assigned automatically.',
        'Game results in a single Excel file: ranking, question analysis, answers by team and score changes (replaces the old CSV downloads).',
        'Quiz backup: questions, slides, settings, images and audio download as one .zip; “Restore from backup” opens it as a new quiz.',
        'Fixed large question files (over 64 KB) failing to upload on the live site.',
      ],
    },
  },
  {
    version: '2026.12.3',
    codename: 'Cetvel',
    date: '2026-12-17',
    items: {
      tr: [
        'Uzun sorular: soru metni 500 karaktere kadar yazılabilir; projeksiyonda kendiliğinden küçülür, sığmayacaksa stüdyo önizlemesi uyarır.',
        'Soru boyutu: her soru için Normal, Büyük ya da Kocaman seçilebilir.',
        'Yeni görsel yeri “Medya önde”: görsel ya da video büyük gösterilir, şıklar yanında durur.',
        'Sunucu, soruyu ya da görseli/videoyu projeksiyonda tek dokunuşla büyütebilir; ara slaytlarda da medya büyütülür. Süre başlayınca büyütme kapanır, video kaldığı yerden sürer.',
        'Açık kalan oyun tek adımda kapanır: “Bitir” süren oturumu da kapatır; “Oyna” penceresinde “Açık oyunu bitir ve yenisini başlat” seçeneği var.',
        'Yarışma düzenleyicisi sekmelere ayrıldı (Genel, Etaplar, Eşitlik soruları, Hazır gruplar); seyrek kullanılan ayarlar “Diğer ayarlar” altında.',
        'Bazı görsel ve seslerin yayındaki sitede yüklenmemesi düzeltildi.',
        'Daha büyük oyunlar: PIN ile açık girişte 100 gruba, hazır gruplarda etap başına 40 gruba kadar.',
        'Grup renkleri ve şekilleri artık tek başına tekrar edebilir; her grup renk, şekil ve dolgu birleşimiyle ayrılır.',
        'Aynı okul ağından çok sayıda telefon aynı anda katılabilir; kalabalık salonda “biraz sonra dene” uyarısı çıkmaz.',
        'Projeksiyon ekranı kalabalık oyunlara uyum sağlar: lobide gruplar pul ızgarası ve son katılanlarla, puan tablosunda ilk 20 sıra gösterilir; tablo ve final ekranı artık 1080p ekrana taşmadan sığar.',
        'Temadaki arka plan görseli artık projeksiyonda lobi ve final ekranının zemininde görünür.',
        'Sunucu, hazır gruplarda “Eylemler → Grup cihazları” ile bir gruba bağlı telefonları görüp yanlış telefonu çıkarabilir.',
        'Yarışmacı ekranı: bağlantı kurulamazsa uyarı çıkar; puan tablosu başlığı düzeldi; “Başka oyuna katıl” oturumu sunucuda da kapatır.',
      ],
      en: [
        'Long questions: question text can be up to 500 characters; it shrinks on the projector by itself, and the studio preview warns if it will not fit.',
        'Question size: choose Normal, Large or Huge for each question.',
        'New image placement “Media first”: the image or video is shown large, with the options beside it.',
        'The host can enlarge the question or the image/video on the projector with one tap; slide media can be enlarged too. Enlarging turns off when the timer starts, and video continues where it was.',
        'An open game closes in one step: “Finish” also ends a running session, and the “Play” dialog offers “Finish the open game and start a new one”.',
        'The competition editor is split into tabs (General, Stages, Tiebreak questions, Prepared teams); rarely used settings sit under “More settings”.',
        'Fixed some images and sounds not loading on the live site.',
        'Bigger games: up to 100 teams with open PIN join, and up to 40 teams per stage with prepared teams.',
        'Team colors and shapes may now repeat on their own; each team is told apart by its color, shape and fill together.',
        'Many phones on the same school network can join at once; a crowded hall no longer sees “try again shortly”.',
        'The projector screen adapts to crowded games: the lobby shows a grid of team marks plus the latest arrivals, the scoreboard shows the top 20; the scoreboard and final screen now fit a 1080p screen without overflowing.',
        'The theme’s background image now appears behind the projector lobby and final screens.',
        'With prepared teams, the host can open “Actions → Team devices” to see each team’s phones and remove a wrong one.',
        'Team phone screen: shows a warning when it cannot connect; the scoreboard title is fixed; “Join another game” also closes the session on the server.',
      ],
    },
  },
  {
    version: '2026.12.2',
    codename: 'Cetvel',
    date: '2026-12-14',
    items: {
      tr: [
        'Yeni Yarışmalar menüsü: birden çok quiz’i sıralı etaplara dizin, her etaptan kaç grubun geçeceğini seçin.',
        'Hazır gruplar ve basılı grup kartları artık yarışmaya ait; mevcut kartlarınız aynı kodlarla çalışmaya devam eder.',
        'Quiz’in “Oyna” düğmesi artık tek turluk hızlı oyun açar; gruplar PIN ya da QR koduyla katılır.',
        'Güncellemeden sonra açık kalan sayfa yüklenemezse kendini bir kez yeniler; önbellek temizlemek gerekmez.',
        'Eşitlik turu: etap sonunda ilerleme sınırında eşitlik olursa sunucu, yarışmaya bağlı eşitlik quiz’inden tek soruluk turlar açabilir; yalnız eşit gruplar cevap verir, diğerleri izler.',
      ],
      en: [
        'New Competitions menu: line up several quizzes as ordered stages and choose how many teams advance from each.',
        'Fixed teams and printed team cards now belong to a competition; your existing cards keep working with the same codes.',
        'A quiz’s “Play” button now opens a single-round quick game; teams join with a PIN or QR code.',
        'If a page left open across an update fails to load, it now reloads itself once; no need to clear the cache.',
        'Tiebreak rounds: if a stage ends tied at the advance cutoff, the host can run one-question rounds from the competition’s tiebreak quiz; only the tied teams answer, the rest watch.',
      ],
    },
  },
  {
    version: '2026.12.1',
    codename: 'Cetvel',
    date: '2026-12-13',
    items: {
      tr: [
        'İlk açık beta: stüdyo, salon ekranı, sunucu masası ve grup ekranı birlikte çalışıyor.',
        'Açık giriş (oyun PIN’i/QR) ve hazır gruplarla çok etaplı eleme.',
        'Sorulara görsel, video ve ses; soru aralarına ara slaytlar.',
        'Temalar ve ses paketleri; sade soru editörü ve canlı önizleme.',
        'Sürüm notları sayfası ve beta işareti.',
      ],
      en: [
        'First open beta: studio, hall display, host desk and team screen work together.',
        'Open join (game PIN/QR) and prepared teams with multi-stage elimination.',
        'Images, video and audio on questions; interstitial slides between questions.',
        'Themes and sound packs; simpler question editor with live preview.',
        'Release notes page and beta label.',
      ],
    },
  },
]

// RELEASES boş bırakılmaz; ilk girdi her zaman vardır.
export const CURRENT = RELEASES[0] as Release

/** `2026.12.1 “Tebeşir”` biçimli sürüm adı. */
export function releaseName(r: Release): string {
  return `${r.version} “${r.codename}”`
}

export const LAST_SEEN_KEY = 'sorla.lastSeenVersion'

/** Stüdyoda "Neler yeni" penceresi: son görülen sürüm güncel değilse açılır. */
export function shouldShowWhatsNew(lastSeen: string | null, current: string = CURRENT.version): boolean {
  return lastSeen !== current
}
