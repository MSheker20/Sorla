/**
 * Sürüm notları: tek kaynak. Sitedeki sürüm, dizinin ilk (en yeni) girdisidir.
 * Sürüm biçimi `YYYY.AA.N` (N: o aydaki sıra). Kod adı okul/kırtasiye temalı tek kelimedir ve aya aittir:
 * aynı ayın bütün sürümleri aynı adı taşır (2026.12.* = Cetvel), yeni ay yeni ad alır.
 * Kullanıcının fark edeceği her değişiklik PR öncesi buraya yazılır (CODING_RULES §9).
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
    version: '2026.12.10',
    codename: 'Cetvel',
    date: '2026-12-22',
    items: {
      tr: [
        'Temalara stil geldi: Minimal, Kara tahta, Cyberpunk, Retro arcade, TV stüdyosu ve Uzay. Stil; kartların biçimini, başlık yazısını, hareketleri, arka planı ve şıkların şekil ile renklerini değiştirir. Temalar ekranındaki hazır temalardan seçin.',
        'Altı yeni temanın görünümü bütündür: rengi, yazısı ve sesi değişmez, siz logonuzu ve kapak görselinizi eklersiniz. Renk, yazı ve sesi kendiniz seçmek için Sorla temasını kullanın.',
        'Altı yeni temanın her birinin kendi sesleri var: Minimal’de piyano ve ahşap, Kara tahta’da tebeşir, Cyberpunk’ta synth ve elektronik davul, Retro arcade’de 8-bit, TV stüdyosu’nda sahne çalgıları, Uzay’da havadar sinyaller.',
        'Temalar ekranı artık bir galeri: her tema gerçek soru ekranıyla görünür. Bir karta basınca lobi, soru, cevap ve final sahnelerini hareketli, isterseniz sesli izlersiniz. Kendi temalarınız üstte, kaç yerde kullanıldıklarıyla birlikte durur.',
        'Tema düzenleyici sadeleşti: ayarlar Renk, Yazı, Görseller ve Ses sekmelerinde; önizleme ve Kaydet düğmesi hep görünür. Yedi hazır renkten birini seçin ya da okulunuzun rengini girin.',
        'Quiz ve yarışma ayarında tema artık görerek seçiliyor: “Temayı değiştir” galeriyi açar. Temalar ekranındaki “Quiz’de kullan” ile de bir temayı doğrudan quiz’inize ya da yarışmanıza verirsiniz.',
        'Sayfalar arasında yumuşak geçişler: ana sayfadan stüdyoya, telefonda bir adımdan ötekine. Stüdyoda menü yerinde kalır, quiz kartının başlığı açılan sayfaya taşınır.',
        'Ekrandaki süre halkası kesintisiz akar; şıklar ve puan tablosu daha doğal bir yaylanmayla yerine oturur.',
        'Belleği az cihazlarda ekrandaki süs hareketleri kendiliğinden azalır. Cihazınızda “Hareketi azalt” açıksa geçişler oynamaz.',
        'Ekranda soru ve şıklar artık süre başlarken, biterken ve cevap açılırken büyüyüp küçülmez; “Hazır”, “Durdu” ve “Süre doldu” yazıları süre halkasının üstünde çıkar.',
        'Okuma parçalı sorularda son şık artık ekranın altında kalmaz.',
        'Koyu temalarda doğru cevap, uyarı ve şık renkleri artık koyu zemine uygun, daha okunur tonlarda.',
      ],
      en: [
        'Themes now have styles: Minimal, Chalkboard, Cyberpunk, Retro arcade, TV studio and Space. A style changes the card shapes, title lettering, motion, backdrop and the shapes and colors of the answer options. Pick one from the ready-made themes on the Themes screen.',
        'Each of the six new themes is a complete look: its colors, font and sounds stay as they are, and you add your logo and cover image. To choose your own colors, font and sounds, use the Sorla theme.',
        'Each of the six new themes has its own sounds: piano and wood in Minimal, chalk in Chalkboard, synths and electronic drums in Cyberpunk, 8-bit in Retro arcade, stage instruments in TV studio and airy signals in Space.',
        'The Themes screen is now a gallery: every theme is shown with the real question screen. Open a card to watch the lobby, question, answer and final scenes in motion, with sound if you like. Your own themes are at the top, with how many places use them.',
        'The theme editor is simpler: settings are in the Color, Font, Images and Sound tabs, and the preview and the Save button stay in view. Pick one of seven ready-made colors or enter your school’s color.',
        'You now choose a theme by sight in quiz and competition settings: “Change theme” opens the gallery. On the Themes screen, “Use in a quiz” gives a theme straight to your quiz or competition.',
        'Smooth transitions between pages: from the home page to the studio and from step to step on phones. In the studio the menu stays put and a quiz card’s title moves into the page it opens.',
        'The timer ring on the screen now flows without steps; options and the scoreboard settle with a more natural spring.',
        'Decorative motion on the screen is reduced automatically on devices with little memory. If “Reduce motion” is on for your device, transitions do not play.',
        'Questions and options on the screen no longer grow and shrink when the timer starts, when it ends or when the answer is revealed; “Ready”, “Paused” and “Time’s up” now appear on the timer ring.',
        'In questions with a reading passage, the last option no longer falls below the screen.',
        'On dark themes, the correct-answer, warning and option colors now use lighter tones that are easier to read.',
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
