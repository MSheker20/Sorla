// backend/internal/dto/{common,play,display,host}.go ile birebir JSON şekilleri.
// Go `omitempty` / işaretçi alanları: anahtar yoksa `?`, null gelebiliyorsa `| null`.
// Doğru cevap alanları (correct_option_id, explanation) play/display'de yalnızca revealed iken gelir.

import type { QuestionFont } from '@/lib/fonts'

export type Uuid = string
/** ISO-8601 zaman damgası (RFC 3339). */
export type Timestamp = string
export type Locale = string

/** Çözümlenmiş çok dilli metin (PC §3.1). */
export interface Text {
  text: string
  locale: Locale
}

/** Ham çok dilli metin; yalnızca host görür. */
export type LocalizedText = Record<Locale, string>

export interface Theme {
  /** Sunucuda json.RawMessage; şekli tema şemasına bağlıdır, tüketici daraltır. */
  colors: Record<string, unknown> | null
  font_family: string
  /** Görünüm katmanı (`themes/`); bilinmeyen değer `stamp` sayılır. */
  style: string
  assets: Record<string, string>
}

// ---- Ortak ----

export interface ScoreRow {
  team_id: Uuid
  number: number
  name: Text
  color: string
  shape: string
  fill: string
  total: number
  rank: number
}

// ---- Play ----

export interface PlayTeam {
  id: Uuid
  number?: number
  name: Text
  color: string
  shape: string
  fill: string
  logo_url?: string
}

/** Etap adı, sırası ve toplam etap sayısı; açık oturum yokken (`no_session`) alan gelmez. */
export interface PlayStage {
  name: Text
  ordinal: number
  stage_count: number
}

export interface PlaySession {
  status: string
  version: number
  rev: number
  deadline_at: Timestamp | null
  remaining_ms: number | null
  host_connected: boolean
  players_disabled?: boolean
  content_locale: Locale
  ordinal: number
  total_questions: number
  /** Sorunun süre sınırı (ms); soru yokken null. */
  time_limit_ms: number | null
  /** Büyük final: puan ve sıra kapalı; oyun bitince birinci açılana dek sürer. */
  scores_closed?: boolean
}

/** Play şıkkı yalnız kimlik + harf taşır; metin/medya alanı yoktur (K3, PC §5.1). */
export interface PlayOption {
  id: Uuid
  label: string
}

/** Soru tipi; değer tahmininde (`numeric`) şık yoktur, grup sayı girer. */
export type QuestionKind = 'multiple_choice' | 'true_false' | 'numeric' | 'versus'

export interface PlayQuestion {
  sq_id: Uuid
  ordinal: number
  total: number
  type: QuestionKind
  options: PlayOption[]
  can_answer: boolean
  /** Yalnızca revealed. */
  correct_option_id?: Uuid
  /** Yalnızca revealed: tüm doğru şıklar (birden çok olabilir; herhangi biri doğrudur). */
  correct_option_ids?: Uuid[]
  /** Yalnızca revealed, değer tahmini. */
  correct_value?: number
  /** Yalnız `versus`; kazanan yalnızca revealed (beraberlikte yok). */
  versus?: { match_id: Uuid; winner_entry_id?: Uuid }
}

export interface PlayGame {
  title: Text
  join_mode: JoinMode
  /** Host yeni katılımı kapattı: çıkan grup yeniden giremez. */
  join_closed?: boolean
}

export interface PlayAnswer {
  option_id?: Uuid
  /** Değer tahmini cevabı. */
  value?: number
  accepted_at: Timestamp
  /** Yalnızca revealed. */
  correct?: boolean
}

/** Oyun bitince grubun kendi bulguları; soru yalnız sıra numarasıyla anılır (PC §5.1). */
export interface PlaySummary {
  rank: number | null
  team_count: number
  total: number
  finished_at: Timestamp | null
  correct: number
  questions: number
  avg_ms: number | null
  longest_streak: number
  /** Yalnız grup en zor soruyu bildiyse. */
  hardest: { ordinal: number; correct: number } | null
}

export interface PlayState {
  server_now: Timestamp
  team: PlayTeam
  game?: PlayGame
  session: PlaySession | null
  stage?: PlayStage
  question?: PlayQuestion
  my_answer: PlayAnswer | null
  /** Yalnızca revealed. */
  my_delta?: number
  scoreboard: ScoreRow[]
  /** Eşitlik sorusunda ve eşitlik bekleyen stage_results'ta (PC §5.1). */
  tie?: PublicTie
  /** Yalnız oyun bitince. */
  summary?: PlaySummary
  /** Büyük finalli oyunun birincisi; birinci ekranda açılınca. */
  won?: boolean
  available_locales: Locale[]
  theme?: Theme
}

/** Display ve play'e açık eşit küme; `round` oynanmış/oynanan eşitlik turu sayısı. */
export interface PublicTie {
  team_ids: Uuid[]
  round: number
}

export interface PlayAnswerResponse {
  option_id?: Uuid
  value?: number
  accepted_at: Timestamp
}

export interface PlayJoinResponse {
  player_token: string
  team: {
    id: Uuid
    name: Text | LocalizedText
    color: string
    shape: string
    fill: string
    logo_url?: string
  }
  game: { id: Uuid; title: Text | LocalizedText | string }
}

/** `POST /play/pin` yanıtı: oyun kimliği, başlık ve tema (ad sormadan önce temayı uygulamak için). */
export interface PlayPinResponse {
  game_id: Uuid
  title: Text | string
  theme?: Theme
}

/** `POST /display/claim` yanıtı. */
export interface DisplayClaimResponse {
  display_token: string
  game_id: Uuid
}

// ---- Display ----

export interface DisplaySession {
  status: string
  version: number
  rev: number
  deadline_at: Timestamp | null
  remaining_ms: number | null
  host_connected: boolean
  content_locale: Locale
  ordinal: number
  total_questions: number
  time_limit_ms: number | null
  /** Büyük final: puan ve sıra kapalı; oyun bitince birinci açılana dek sürer. */
  scores_closed?: boolean
}

export interface DisplayStage {
  name: LocalizedText | Text | string
  ordinal: number
  stage_count: number
  advance_count: number | null
  carry_in: boolean
  is_last: boolean
  tie_pending: boolean
}

export interface DisplayOption {
  id: Uuid
  label: string
  text: Text
  audio_url?: string
  audio_start_sec?: number
  audio_end_sec?: number
}

export interface DisplayQuestion {
  sq_id: Uuid
  ordinal: number
  total: number
  type: QuestionKind
  text: Text
  passage?: Text
  image_url?: string
  /** Görselin yeri; yoksa side. */
  image_layout?: ImageLayout
  /** Soru cümlesinin başlangıç boyutu; yoksa normal. */
  text_size?: TextSize
  /** Sorunun yazı tipi; yoksa ya da theme ise temanınki. */
  font?: QuestionFont
  /** Host'un canlı büyütmesi; yoksa none. */
  zoom?: Zoom
  /** YouTube videosu (görselle birlikte olmaz); playing host'un oynat/durdur durumu. */
  video?: DisplayVideo
  audio_url?: string
  /** Soruda ya da şıklarda ses varsa: soru sesinin aralığı ve host'un çal/durdur durumu. */
  audio?: QuestionAudio
  options: DisplayOption[]
  /** Şıklar süre başlayınca gelecek (`options` boş). */
  options_hidden?: boolean
  /** Yalnızca revealed. */
  correct_option_id?: Uuid
  /** Yalnızca revealed: tüm doğru şıklar (birden çok olabilir; herhangi biri doğrudur). */
  correct_option_ids?: Uuid[]
  /** Yalnızca revealed, değer tahmini. */
  correct_value?: number
  /** Yalnızca revealed. */
  explanation?: Text
  /** Yalnız `versus`. */
  versus?: DisplayVersus
}

/** "O mu bu mu" eleme tablosunun bir eşleşmesi; bay'de `entry_b_id` boştur (PC §5.1). */
export interface VersusMatch {
  id: Uuid
  round: number
  slot: number
  entry_a_id: Uuid | null
  entry_b_id: Uuid | null
  winner_entry_id: Uuid | null
  decided_by: 'votes' | 'coin' | 'host' | 'bye' | null
  revote_used: boolean
}

export interface DisplayEntry {
  id: Uuid
  text: Text
  image_url?: string
}

/** `match_id` geçerli eşleşmedir; iki girişi `question.options`'tadır. */
export interface DisplayVersus {
  match_id: Uuid
  entries: DisplayEntry[]
  matches: VersusMatch[]
}

export interface DisplayChampion {
  question: Text
  text: Text
  image_url?: string
}

export interface DisplaySlide {
  id: Uuid
  title?: Text
  image_url?: string
  video?: DisplayVideo
  /** Host'un medya büyütmesi; yoksa none. */
  zoom?: Zoom
}

export interface DisplayVideo {
  id: string
  start_sec?: number
  end_sec?: number
  playing: boolean
}

export interface DisplayTeam {
  id: Uuid
  number: number
  name: Text
  color: string
  shape: string
  fill: string
  logo_url?: string
  /** Puan ve sıra büyük finalde kapalıyken gelmez (`session.scores_closed`). */
  total?: number
  rank?: number
  /** Yalnızca lobby. */
  connected?: boolean
  /** Yalnızca answering/paused/locked/revealed. */
  answered?: boolean
  /** Telefonundan bir süredir haber yok: beklenen cevaplara girmez. */
  offline?: boolean
  /** Yalnızca revealed: kaçıncı cevap verdi (1…). */
  answer_order?: number
  /** Yalnızca revealed. */
  option_id?: Uuid
  /** Yalnızca revealed, değer tahmini. */
  value?: number
  /** Yalnızca revealed: grup soruyu bildi (puan kapalıyken de gelir). */
  correct?: boolean
  question_delta?: number
}

/** Açık girişte lobi QR kartı ve köşe PIN çipi (PC §8.11). */
export interface DisplayJoin {
  pin: string
  url: string
}

export interface DisplayState {
  server_now: Timestamp
  session: DisplaySession | null
  join?: DisplayJoin
  /** Açık girişte host yeni katılımı kapattı; `join` (PIN ve QR) o sırada gelmez. */
  join_closed?: boolean
  stage?: DisplayStage
  question?: DisplayQuestion
  /** Yalnız slide_shown: ekrandaki ara slayt. */
  slide?: DisplaySlide
  teams: DisplayTeam[]
  /** Yalnızca revealed; `versus`'ta canlı sayım açıksa öncesinde de. */
  option_counts?: Record<string, number>
  /** Eşitlik sorusunda ve eşitlik bekleyen stage_results'ta (PC §5.1). */
  tie?: PublicTie
  /** Yalnız oyun bitince: host'un seçtiği görünüm ve (podyum dışında) ekrandaki bulgu. */
  final_view?: FinalView
  /** Yalnız `final_view: "race"` iken: puan yarışının kareleri. */
  race?: DisplayRace
  summary?: DisplayFinding
  /** Yalnız oylamadan oluşan oyunda: etap sonucu tablosunun ve podyumun yerine. */
  champion?: DisplayChampion
  theme?: Theme
}

/** Oyun bitince display görünümü: podyum ya da özet bulgusu (PC §4.3 `set_final_view`). */
export type FinalView = 'podium' | SummaryView | CeremonyView
export type SummaryView = 'hardest' | 'fastest' | 'streak'
/** Büyük final adımları: perde, puan yarışı ve sıraların açılışı (PC §5.1). */
export type CeremonyView = 'curtain' | 'race' | 'third' | 'second' | 'first'

/** Puan yarışı: her kare bir sorudan sonraki ilk 8; ilk kare başlangıçtır (`ordinal` 0). */
export interface DisplayRace {
  /** Sunucu saati; `server_now` ile farkı yarışın kaldığı yerdir. */
  started_at: Timestamp
  teams: { id: Uuid; name: Text; color: string; shape: string; fill: string }[]
  frames: { ordinal: number; bars: { team_id: Uuid; total: number }[] }[]
}

export interface DisplayFindingQuestion {
  text: Text
  options: { label: string; text: Text; count: number; correct: boolean }[]
  correct_value?: number
  correct: number
  teams: number
  top_wrong: { option: string; count: number } | null
}

/** Ekrandaki bulgu: hardest'ta `question`, fastest/streak'te `teams`. */
export interface DisplayFinding {
  question?: DisplayFindingQuestion
  teams?: { id: Uuid; name: Text; color: string; shape: string; fill: string }[]
  avg_ms?: number
  length?: number
}

// ---- Host ----

export interface HostTransition {
  action: string
  at: Timestamp
  actor_type?: string
  /** Eylemi yapan host cihazının adı (çakışma notu için). */
  host_session_label?: string
}

export interface HostSession {
  id: Uuid
  stage_id: Uuid
  /** Oyunun etap sayısı (backend her zaman yazar; eski test fikstürleri için isteğe bağlı). */
  stage_count?: number
  status: string
  version: number
  rev: number
  content_locale: Locale
  /** Yarışmanın varsayılan içerik dili (backend her zaman yazar; eski test fikstürleri için isteğe bağlı). */
  default_locale?: Locale
  /** Yarışmanın izinli içerik dilleri; `set_locale` seçenekleri buradan gelir. */
  content_locales?: Locale[]
  players_enabled: boolean
  /** Şıklar display'e süreyle birlikte gelir (`set_options_with_timer`). */
  options_with_timer: boolean
  /** Display'de büyütülen parça; eski fikstürler için isteğe bağlı. */
  zoom?: Zoom
  /** Oyun bitince display görünümü; eski fikstürler için isteğe bağlı. */
  final_view?: FinalView
  /** Büyük final ayarı; `_locked`: puanlar kapandıktan sonra kapatıldı, yeniden açılamaz. */
  grand_final?: boolean
  grand_final_locked?: boolean
  /** Puanlar şu an salona kapalı. */
  scores_closed?: boolean
  /** Törenin sıradaki adımı; tören dışında yok. */
  next_final_view?: Exclude<CeremonyView, 'curtain'> | 'podium'
  deadline_at: Timestamp | null
  remaining_ms: number | null
  host_connected: boolean
  last_transition: HostTransition | null
}

export interface HostOption {
  id: Uuid
  label: string
  text: LocalizedText
  is_correct: boolean
  /** Şıkkın sesi var; host display'de çalabilir. */
  has_audio?: boolean
}

export interface HostQuestion {
  sq_id: Uuid
  game_question_id: Uuid
  type: QuestionKind
  ordinal: number
  total: number
  status: string
  answer_mode: string
  points: number
  time_limit_sec: number
  text: LocalizedText
  passage: LocalizedText
  image_url?: string
  video?: HostVideo
  /** Ses adresi gelmez (S25); yalnız durum. */
  audio?: QuestionAudio
  /** Sorunun kendi sesi var (`audio` yalnız şık sesleriyle de dolar). */
  has_audio?: boolean
  explanation: LocalizedText
  options: HostOption[]
  /** Değer tahmininde null. */
  correct_option_id: Uuid | null
  correct_value?: number
  extension_seconds_used: number
  /** Eşitlik turu sorusunda cevap verebilecek eşit küme; normal soruda null (PC §8.9). */
  tiebreak_team_ids: Uuid[] | null
  /** Yalnız `versus`. */
  versus?: HostVersus
}

/** Geçerli eşleşmenin iki girişi `question.options`'tadır; görseller burada. */
export interface HostVersus {
  match_id: Uuid
  entries: { id: Uuid; text: LocalizedText; image_url?: string }[]
  matches: VersusMatch[]
}

export interface QuestionAudio {
  start_sec?: number
  end_sec?: number
  playing: boolean
  /** Çalan ses: yok = soru, sonra şıklar sırayla; 0 = soru; 1-6 = şık. */
  track?: number
}

export interface HostVideo {
  id: string
  start_sec?: number
  end_sec?: number
  autoplay: boolean
  playing: boolean
}

export interface HostSlide {
  id: Uuid
  title: LocalizedText
  image_url?: string
  video?: HostVideo
}

export interface HostNext {
  game_question_id: Uuid
  type: QuestionKind
  text: LocalizedText
  options: HostOption[]
  correct_option_id: Uuid | null
  /** Yalnız `versus`. */
  entry_count?: number
}

export interface HostAnswer {
  option_id: Uuid | null
  value?: number
  source: string
  accepted_at: Timestamp
  response_ms: number | null
}

export interface HostTeam {
  id: Uuid
  number: number
  name: LocalizedText
  color: string
  shape: string
  fill: string
  logo_url?: string
  status: string
  connected_devices: number
  /** Telefonundan bir süredir haber yok. */
  offline?: boolean
  answer: HostAnswer | null
  total: number
  question_delta: number
  rank: number
}

export interface HostRank {
  team_id: Uuid
  total: number
  correct_count: number
  tiebreak_points: number
  rank: number
}

export interface HostTie {
  rank: number
  team_ids: Uuid[]
  slots: number
  /** Son etapta birincilik eşitliği: tur, ortak birincilik ya da elle seçim. */
  final?: boolean
}

/** Eşitlik havuzu durumu; oyunun havuzu yoksa null. */
export interface HostTiebreak {
  rounds_played: number
  questions_left: number
}

export interface HostResults {
  ranking: HostRank[]
  tie: HostTie | null
  tiebreak: HostTiebreak | null
  /** Açılmış sorular sorulma sırasıyla; payda `ranking` uzunluğu. */
  questions: { text: LocalizedText; correct_count: number }[]
}

/** HostState.game: PIN ve katılım adresi yalnız açık girişte ve oyun açıkken gelir. */
export interface HostGame {
  id: Uuid
  join_mode: JoinMode
  status: GameStatus
  pin?: string
  join_url?: string
  /** Host yeni grup katılımını kapattı (yalnız açık giriş). */
  join_closed: boolean
}

/** Oyunun geçerli host cihazlarından biri (`is_self`: bu cihaz). */
export interface HostDevice {
  id: Uuid
  label: string
  origin: string
  connected: boolean
  is_self: boolean
}

export interface HostState {
  server_now: Timestamp
  game: HostGame
  host_devices: HostDevice[]
  /** Başka telefondan gruba dönmek için onay bekleyenler. */
  rejoins?: { id: Uuid; team_id: Uuid }[]
  display_connected: boolean
  session: HostSession | null
  question?: HostQuestion
  next_question?: HostNext
  /** Ekrandaki ara slayt (slide_shown) ve "İleri"nin açacağı sıradaki slayt. */
  slide?: HostSlide
  next_slide?: HostSlide
  teams: HostTeam[]
  option_counts: Record<string, number>
  results?: HostResults
  /** Yalnız oyun bitince. */
  summary?: GameSummary
  /** Yalnız oylamadan oluşan oyun bitince. */
  champion?: { question: LocalizedText; text: LocalizedText; image_url?: string }
  theme?: Theme
}

export interface HostActionResponse {
  /** false: eylem zaten yapılmıştı (başka cihaz); hata değildir. */
  applied: boolean
  last_transition?: HostTransition | null
  state: HostState
}

export interface HostAnswerResponse {
  id: Uuid
  sq_id: Uuid
  team_id: Uuid
  option_id: Uuid | null
  value?: number
  source: string
  accepted_at: Timestamp
  response_ms: number | null
}

export interface ScoreEvent {
  id: Uuid
  seq: number
  team_id: Uuid
  sq_id: Uuid | null
  kind: string
  delta: number
  reverses_event_id: Uuid | null
  reason: string | null
  actor_type: string
  created_at: Timestamp
}

/** GET/PUT /host/game/stages/:id/teams satırı (PC §8.4). */
export interface StageTeam {
  id: Uuid
  stage_id: Uuid
  team_id: Uuid
  position: number
  status: string
  entry: string
  final_rank: number | null
  team: { id: Uuid; name: LocalizedText; color: string; shape: string; fill: string }
}

/** GET /host/game (PC §8.9): etap listesi ve grup özeti; metinler varsayılan dile çözülmüş gelir. */
export interface HostGameOverview {
  game: {
    id: Uuid
    title: Text | string
    join_mode: JoinMode
    status: GameStatus
    default_locale: Locale
    content_locales: Locale[]
    answer_mode: AnswerMode
    pin?: string
    join_url?: string
  }
  stages: {
    id: Uuid
    title: Text | string
    status: string
    advance_count: number | null
    carry_points: boolean
    question_count: number
  }[]
  teams: { id: Uuid; number: number; name: Text | string; color: string; shape: string; fill: string; logo_url?: string }[]
  open_session_id: Uuid | null
}

/** POST /host/pair. */
export interface HostPairResponse {
  host_token: string
  expires_at: Timestamp
  game_id: Uuid
}

/** POST /host/pairing-tickets. */
export interface PairingTicket {
  ticket: string
  pair_url: string
  expires_at: Timestamp
}

/** POST /host/display-tickets. */
export interface DisplayTicket {
  ticket: string
  display_url: string
  expires_at: Timestamp
}

/** GET /host/game/teams/:teamId/devices (PC §8.4): grubun etkin cihazları. */
export interface TeamDevice {
  id: Uuid
  label: string | null
  last_seen_at: Timestamp
}

export interface HostDeviceInfo extends HostDevice {
  last_seen_at: Timestamp
}

export interface DisplaySessionInfo {
  id: Uuid
  label: string | null
  connected: boolean
  last_seen_at: Timestamp | null
}

// ---- Zarf ----

export interface ApiSuccess<T> {
  success: true
  data: T
}
export interface ApiFailure {
  success: false
  error: string
}
export type ApiEnvelope<T> = ApiSuccess<T> | ApiFailure

// ---- Stüdyo / yönetici (backend/internal/controllers/{admin,studio_dto}.go) ----

export type AnswerMode = 'players' | 'host' | 'both'

export interface AdminUser {
  id: Uuid
  email: string
  name: string
  ui_locale: string | null
  last_login_at?: Timestamp | null
  /** Yalnız `GET /me` döner (S50). */
  is_platform_owner?: boolean
  plan?: AccountPlan
  capabilities?: AccountCapabilities
  /** Kullanılan depolama; sunucu göndermiyorsa yalnız sınır gösterilir. */
  media_bytes?: number
  duty?: AccountDuty
  /** Geçerli istisnalar; `reason` hesabın sahibine de görünür. */
  overrides?: (Pick<AccountOverride, 'capability' | 'value' | 'expires_at'> & { reason?: string | null })[]
}

/** Stüdyo zilinin bildirimi. `data` türe göre değişir; bilinmeyen tür ya da eksik alan ekranı bozmamalıdır. */
export interface AccountNotification {
  id: number
  kind: string
  data: Record<string, unknown>
  created_at: Timestamp
  read_at: Timestamp | null
}

export interface NotificationPage {
  items: AccountNotification[]
  next_cursor: string | null
  unread: number
}

export type AccountDuty = 'member' | 'moderator'
export type AccountPlan = 'limited' | 'standard' | 'trusted' | 'institution'
export type Capability = 'explore' | 'share' | 'media_quota_mb' | 'open_games' | 'teams_per_game'

/** Etkin yetkiler; `open_games` null ise sınırsızdır. */
export interface AccountCapabilities {
  explore: boolean
  share: boolean
  media_quota_mb: number
  open_games: number | null
  teams_per_game: number
}

/** Geçerli istisna; `expires_at` null ise kalıcıdır. Aç/kapa yetkilerinde `value` 0 ya da 1'dir. */
export interface AccountOverride {
  capability: Capability
  value: number | null
  expires_at: Timestamp | null
  reason: string | null
  created_at: Timestamp
}

export interface AdminLoginResponse {
  token: string
  expires_at: Timestamp
  user: AdminUser
}

/** `PUT /me/password` ve `POST /me/sessions/revoke-all` yanıtı: yeni `tv` ile yeni token. */
export interface AdminTokenResponse {
  token: string
  expires_at: Timestamp
}

/** `GET /me/sessions` satırı: oturumu açık tutulan cihaz. `label` boş olabilir (tanınmayan tarayıcı). */
export interface RememberedDevice {
  id: string
  label: string
  created_at: Timestamp
  last_used_at: Timestamp
  expires_at: Timestamp
  current: boolean
}

// ---- Quiz (PC §8.3) ----

export type JoinMode = 'open' | 'teams'

export type QuizCategory = 'history' | 'science' | 'music' | 'film' | 'sports' | 'general' | 'geography' | 'literature' | 'math' | 'technology' | 'art' | 'language' | 'other'
export type QuizAudience = 'child' | 'middle_school' | 'high_school' | 'adult' | 'everyone'
/** Bildirme, kaldırma ve silme sebebi. */
export type ReportReason = 'wrong_info' | 'inappropriate' | 'copyright' | 'personal_info' | 'spam' | 'other'

/** Quizin Keşfet durumu. `hidden`: paylaşılmış ama hesabın paylaşma yetkisi kapalı; `removed`: kaldırılmış ve kilitli. */
export interface QuizSharing {
  status: 'private' | 'public' | 'hidden' | 'removed'
  category: QuizCategory | null
  audience: QuizAudience | null
  shared_at: Timestamp | null
  copy_count: number
  removed_at: Timestamp | null
  removed_reason: ReportReason | null
  removed_note: string | null
}

export type SharingInput = { visibility: 'private' } | { visibility: 'public'; category: QuizCategory; audience: QuizAudience }

export interface QuizListItem {
  id: Uuid
  title: LocalizedText
  cover_url: string | null
  theme_id: Uuid | null
  /** Sorularda geçen farklı tema sayısı. */
  theme_count: number
  question_count: number
  /** Oynanmaya engel eksiği olan soru sayısı. */
  incomplete_count: number
  /** Kapak çizimi için ilk soru; doğru şık bilgisi yoktur. */
  first_question: { theme_id: Uuid | null; text: LocalizedText; options: LocalizedText[] } | null
  last_played_at: Timestamp | null
  open_game_id: Uuid | null
  updated_at: Timestamp
  sharing?: QuizSharing
}

/** Keşfet kartı: hesap kimliği ve e-posta taşımaz. Sahibinin özel teması `theme_id: null` olarak gelir. */
export interface ExploreCard {
  id: Uuid
  title: LocalizedText
  account_name: string
  category: QuizCategory
  audience: QuizAudience
  content_locales: Locale[]
  default_locale: Locale
  question_count: number
  copy_count: number
  cover_url: string | null
  first_question: QuizListItem['first_question']
  theme_id: Uuid | null
  shared_at: Timestamp
  mine: boolean
}

export type ExplorePage = CursorPage<ExploreCard>

export interface ExploreVideo {
  id: string
  start_sec: number | null
  end_sec: number | null
  autoplay: boolean
}

/** Önizlemedeki soru; doğru cevap ve açıklama yoktur, onlar `/answers` ile istenir. */
export interface ExploreQuestion {
  id: Uuid
  position: number
  type: string
  text: LocalizedText
  passage: LocalizedText
  time_limit_sec: number
  points: number
  image_url: string | null
  theme_id: Uuid | null
  audio_url: string | null
  video: ExploreVideo | null
  options: { id: Uuid; position: number; text: LocalizedText; audio_url: string | null }[]
  entries?: { id: Uuid; position: number; text: LocalizedText; image_url: string | null }[]
}

export interface ExploreSlide {
  id: Uuid
  after_question_id: Uuid | null
  position: number
  title: LocalizedText
  image_url: string | null
  video: ExploreVideo | null
}

export interface ExploreQuiz extends ExploreCard {
  description: LocalizedText
  questions: ExploreQuestion[]
  slides: ExploreSlide[]
  /** Tam kopyanın bakan hesaba ekleyeceği bayt; hesapta zaten olan dosya sayılmaz. */
  media_bytes: number
  /** Eklenecek dosyalar ve kullanıldıkları yer; ikisi de boşsa yalnız ara slayttadır. */
  added_media: { bytes: number; cover: boolean; question_ids: Uuid[] }[]
  has_custom_theme: boolean
}

/** `versus` sorusu listede yer almaz; `correct_value` yalnız değer tahmininde doludur. */
export interface ExploreAnswer {
  question_id: Uuid
  correct_option_ids: Uuid[]
  correct_value: number | null
  explanation: LocalizedText
}

export interface QuizReport {
  reason: ReportReason
  note: string | null
  created_at: Timestamp
  outcome: 'dismissed' | 'removed' | null
  /** Yalnız site sahibine gelir (X25). */
  reporter_name?: string
}

/** Bildirilen quiz; `title` son bildirim anındaki başlıktır, `reports` en yeni 50 kayıttır. */
export interface ReportedQuiz {
  quiz_id: Uuid
  title: LocalizedText
  default_locale: Locale
  /** Silme onayının beklediği güncel ad; yalnız site sahibine ve quiz silinebiliyorsa gelir. */
  confirm_title?: string
  share_suspended_until: Timestamp | null
  /** Bakan kişinin kendi quizi. */
  mine: boolean
  account_name: string
  visible: boolean
  locked: boolean
  report_count: number
  reports: QuizReport[]
}

export interface RemovedQuiz {
  quiz_id: Uuid
  title: LocalizedText
  default_locale: Locale
  confirm_title: string
  account_name: string
  removed_at: Timestamp
  removed_by_name: string | null
  reason: ReportReason
  note: string | null
}

export interface CursorPage<T> {
  items: T[]
  next_cursor: string | null
}

export interface LockedQuiz extends ExploreQuiz {
  answers: ExploreAnswer[]
}

export interface CopyInput {
  request_id: string
  question_ids?: Uuid[]
  target_quiz_id?: Uuid
  /** Yalnız seçilen sorulardan yeni quiz açılırken; kaynağın varsayılan dilindeki ad. */
  title?: string
}

export interface CopyResult {
  quiz_id: Uuid
  question_count: number
  missing_media: number
  theme_reset: boolean
}

export interface QuizPage {
  items: QuizListItem[]
  next_cursor: string | null
  /** En son başlatılan açık oyun; yalnız aramasız ilk sayfada. `question` 0 ise oyun lobidedir. */
  resume: { quiz: QuizListItem; question: number; team_count: number } | null
}

export interface Quiz {
  id: Uuid
  title: LocalizedText
  description: LocalizedText
  content_locales: Locale[]
  default_locale: Locale
  answer_mode: AnswerMode
  players_enabled: boolean
  options_with_timer: boolean
  grand_final: boolean
  theme_id: Uuid | null
  cover_asset_id: Uuid | null
  question_count: number
  open_game_id: Uuid | null
  last_played_at: Timestamp | null
  missing_default_count: number
  created_at: Timestamp
  updated_at: Timestamp
  sharing?: QuizSharing
}

export interface QuizInput {
  title: LocalizedText
  description?: LocalizedText
  content_locales: Locale[]
  default_locale: Locale
  answer_mode?: AnswerMode
  players_enabled?: boolean
  options_with_timer?: boolean
  grand_final?: boolean
  /** PATCH'te `null` temayı (yerleşik), `cover_asset_id: null` kapağı temizler. */
  theme_id?: Uuid | null
  cover_asset_id?: Uuid | null
}

export type QuizPatchInput = Partial<QuizInput>

export type ReadinessRefType = 'quiz' | 'question' | 'option' | 'team'

export interface ReadinessIssue {
  code: string
  ref_type: ReadinessRefType
  ref_id: Uuid
  locale?: Locale
}

export interface ReadinessReport {
  ready: boolean
  problems: ReadinessIssue[]
  warnings: ReadinessIssue[]
}

// ---- Hazır gruplar ve sorular (PC §8.4, §8.5) ----

/** Yönetici ucundaki hazır grup: `join_code` yalnız stüdyoda görünür (PC §3.6). */
export interface QuizTeam {
  id: Uuid
  quiz_id: Uuid
  position: number
  name: LocalizedText
  color: string
  shape: string
  fill: string
  logo_asset_id: Uuid | null
  join_code: string
  join_code_rotated_at: Timestamp
  created_at: Timestamp
  updated_at: Timestamp
}

export interface TeamInput {
  name: LocalizedText
  color?: string
  shape?: string
  fill?: string
}

export type TeamPatchInput = Partial<TeamInput>

export interface QuestionOption {
  id: Uuid
  position: number
  text: LocalizedText
  /** Yalnız yönetici ucunda görünür; play/display/host tiplerinde yoktur. */
  is_correct: boolean
  audio_asset_id: Uuid | null
  audio_start_sec: number | null
  audio_end_sec: number | null
}

/** "O mu bu mu" girişi. */
export interface QuestionEntry {
  id: Uuid
  text: LocalizedText
  image_asset_id: Uuid | null
}

export interface Question {
  id: Uuid
  quiz_id: Uuid
  position: number
  type: string
  text: LocalizedText
  passage: LocalizedText
  explanation: LocalizedText
  time_limit_sec: number
  points: number
  answer_mode: AnswerMode | null
  audio_asset_id: Uuid | null
  image_asset_id: Uuid | null
  image_layout: ImageLayout
  text_size: TextSize
  font: QuestionFont
  /** Sorunun kendi teması; null ise quiz'in teması. */
  theme_id: Uuid | null
  video_id: string | null
  video_start_sec: number | null
  video_end_sec: number | null
  video_autoplay: boolean
  audio_start_sec: number | null
  audio_end_sec: number | null
  /** true: sesi host başlatır; false: soru gösterilince çalar. */
  audio_manual: boolean
  /** Yalnız değer tahmini: doğru sayı. */
  correct_value?: number
  options: QuestionOption[]
  /** Yalnız `versus`: girişler, konum sırasıyla. */
  entries?: QuestionEntry[]
  shuffle_entries?: boolean
  live_tally?: boolean
  created_at: Timestamp
  updated_at: Timestamp
}

/** Display'de soru görselinin yeri: sorunun yanında ya da soru tam genişlik üstte, görsel altta. */
export type ImageLayout = 'side' | 'below' | 'media'
/** Soru cümlesinin display'deki başlangıç boyutu. */
export type TextSize = 'normal' | 'large' | 'huge'
/** Host'un canlı büyütmesi (PC §3.11). */
export type Zoom = 'none' | 'text' | 'media'

export interface QuestionOptionInput {
  id?: Uuid
  text: LocalizedText
  is_correct: boolean
  audio_asset_id?: Uuid | null
  audio_start_sec?: number | null
  audio_end_sec?: number | null
}

/** Sorular arasındaki ara slayt; `after_question_id` null ise ilk sorudan önce. */
export interface QuizSlide {
  id: Uuid
  quiz_id: Uuid
  after_question_id: Uuid | null
  position: number
  title: LocalizedText
  image_asset_id: Uuid | null
  video_id: string | null
  video_start_sec: number | null
  video_end_sec: number | null
  video_autoplay: boolean
  /** null: quiz'in teması. */
  theme_id: Uuid | null
  created_at: string
  updated_at: string
}

/** PUT tam değiştirmedir; `position` verilmezse yeni grupta sona eklenir. */
export interface SlideInput {
  after_question_id: Uuid | null
  position?: number
  title: LocalizedText
  image_asset_id: Uuid | null
  video_url: string
  video_start_sec: number | null
  video_end_sec: number | null
  video_autoplay: boolean
  /** null: quiz'in teması. */
  theme_id: Uuid | null
}

/** PUT tam değiştirmedir: medya kimlikleri gönderilmezse temizlenir. */
/** PATCH /quizzes/:id/questions satırı: yalnız gönderilen değer değişir. */
export interface QuestionValues {
  id: string
  time_limit_sec?: number
  points?: number
  theme_id?: string | null
}

export interface QuestionInput {
  type?: string
  text: LocalizedText
  passage?: LocalizedText
  explanation?: LocalizedText
  time_limit_sec?: number
  points?: number
  answer_mode?: AnswerMode | null
  audio_asset_id?: Uuid | null
  image_asset_id?: Uuid | null
  image_layout?: ImageLayout
  text_size?: TextSize
  font?: QuestionFont
  /** YouTube adresi ya da kimliği; boş = video yok. Görselle birlikte gönderilemez. */
  video_url?: string
  video_start_sec?: number | null
  video_end_sec?: number | null
  video_autoplay?: boolean
  audio_start_sec?: number | null
  audio_end_sec?: number | null
  audio_manual?: boolean
  /** Değer tahmininde zorunlu doğru sayı. */
  correct_value?: number
  options: QuestionOptionInput[]
  entries?: Omit<QuestionEntry, 'id'>[]
  shuffle_entries?: boolean
  live_tally?: boolean
  /** Yalnız POST: verilirse o sorunun hemen arkasına eklenir. */
  after_question_id?: Uuid
}

// ---- Oyun (PC §8.3) ----

export type GameStatus = 'open' | 'finished'

export interface GameListItem {
  id: Uuid
  /** Kaynak: ikisinden biri doludur. */
  quiz_id: Uuid | null
  competition_id: Uuid | null
  title: LocalizedText
  join_mode: JoinMode
  status: GameStatus
  started_at: Timestamp
  finished_at: Timestamp | null
  team_count: number
  stage_count: number
  winner: { name: LocalizedText } | null
}

/** GET /games (stüdyo anasayfası). */
export interface AccountGames {
  open: GameListItem[]
  finished: GameListItem[]
}

export interface Game {
  id: Uuid
  quiz_id: Uuid
  join_mode: JoinMode
  status: GameStatus
  pin: string | null
  title: LocalizedText
  started_at: Timestamp
  finished_at: Timestamp | null
}

export interface OpenGameInput {
  host_label?: string
  request_id: string
}

/** `host_token` yalnız ilk yanıtta döner; aynı `request_id` tekrarında null. */
export interface OpenGameResult {
  game: Game
  host_token: string | null
  host_expires_at: Timestamp
}

export interface HostSessionCreated {
  host_token: string
  expires_at: Timestamp
}

export interface HostSessionInfo {
  id: Uuid
  label: string | null
  origin: string
  created_at: Timestamp
  last_seen_at: Timestamp
  expires_at: Timestamp
  connected: boolean
}

export interface SessionSummary {
  id: Uuid
  stage_id: Uuid
  status: string
  started_at: Timestamp
  ended_at: Timestamp | null
  question_count: number
}

// ---- Soru içe aktarma, sonuçlar ve quiz yedeği (PC §8.5, §8.12) ----

/** `row` 0 = dosya düzeyi; `column` "" = satır düzeyi, `#<sıra>` = adı bilinmeyen sütun. Hücre içeriği gelmez. */
export interface ImportErrorRow {
  /** Excel sayfası; CSV'de gelmez. */
  sheet?: string
  row: number
  column: string
  code: string
}

export interface ImportReport {
  valid_count: number
  error_count: number
  errors: ImportErrorRow[]
  /** Yalnız başarılı `commit` yanıtında. */
  imported_count?: number
  question_ids?: Uuid[]
}

/** `POST /quizzes/restore` yanıtı. */
export interface RestoreReport {
  quiz_id: Uuid
  /** Yedekte dosyası bulunmayan medya sayısı. */
  missing_media: number
  /** Bu hesapta olmayan tema adı; boşsa sorun yok. */
  missing_theme: string
}

export interface ResultRow {
  team_id: Uuid
  name: LocalizedText
  total: number
  correct_count: number
  rank: number | null
  status: string
}

export interface StageResult {
  stage_id: Uuid
  position: number
  title: LocalizedText
  status: string
  ranking: ResultRow[]
  tie_resolution: unknown
}

export interface GameResults {
  stages: StageResult[]
}

export interface QuestionFinding {
  stage_id: Uuid
  stage_position: number
  ordinal: number
  text: LocalizedText
  correct_letters: string
  correct_value: number | null
  correct: number
  /** Soruda cevap hakkı olan grup. */
  teams: number
  avg_ms: number | null
  top_wrong: { option: string; count: number } | null
}

export interface TeamFinding {
  team_id: Uuid
  name: LocalizedText
  color: string
  shape: string
  fill: string
  rank: number | null
  total: number
  correct: number
  questions: number
  avg_ms: number | null
  longest_streak: number
  knew_hardest: boolean
  status: string
}

/** Bitmiş oyunun özeti (PC §8.12). */
export interface GameSummary {
  team_count: number
  correct: number
  possible: number
  hardest: QuestionFinding | null
  easiest: QuestionFinding | null
  fastest: { team_id: Uuid; avg_ms: number } | null
  streak: { team_ids: Uuid[]; length: number } | null
  /** Display'de gösterilebilecek bulgular, gösterim sırasıyla. */
  views: SummaryView[]
  teams: TeamFinding[]
  /** Tamamlanmış "O mu bu mu" oylamaları. */
  versus_winners: { stage_id: Uuid; stage_position: number; ordinal: number; text: LocalizedText; winner: LocalizedText }[]
}

/** GET /games/:id/summary; ad ve tema sonuç kartı içindir. */
export interface GameSummaryResponse {
  summary: GameSummary | null
  title: LocalizedText
  theme: Theme | null
}

// ---- Medya ve tema (PC §8.6, §8.7) ----

export type MediaKind = 'image' | 'audio' | 'font'

export interface MediaAsset {
  id: Uuid
  kind: MediaKind
  mime: string
  /** `/uploads/<ön ek>/<anahtar>`; kullanmadan önce `safeAssetUrl`'dan geçirilir. */
  url: string
  size_bytes: number
  width?: number
  height?: number
  sha256: string
  original_name: string
  label: string | null
  usage_count: number
  created_at: Timestamp
}

export interface MediaPage {
  items: MediaAsset[]
  next_cursor: string | null
}

/** Yönetici ucundaki tema: varlıklar `{media_id, url}`; durum yanıtındaki `Theme`'den farklıdır. */
export interface StudioTheme {
  id: Uuid
  name: string
  colors: Record<string, string>
  font_family: string
  style: string
  assets: Record<string, { media_id: Uuid; url: string }>
  usage_count: number
  /** Hazır (sistem) tema: her hesap seçer, kimse düzenleyemez/silemez (S42). */
  system: boolean
  created_at: Timestamp
  updated_at: Timestamp
}

export interface ThemeColorsInput {
  background: string
  surface: string
  text: string
  primary: string
  on_primary: string
  accent: string
}

/** POST ve PATCH aynı gövdeyi kullanır (`colors` altı anahtar, `assets` tam küme). Güçlü stilde renk ve yazı tipi gönderilmez. */
export interface ThemeInput {
  name: string
  colors?: ThemeColorsInput
  font_family?: string
  style: string
  assets: Record<string, Uuid>
}

/** 400 `theme_contrast_too_low` `details` öğesi. */
export interface ContrastFailure {
  rule: string
  pair: [string, string]
  ratio: number
  min: number
}

// ---- Yönetim paneli (PC §8.2a) ----

export type AccountRequestPlace = 'school' | 'club' | 'organization' | 'personal'

/** POST /auth/account-request gövdesi (PC §8.2). */
export interface AccountRequestInput {
  name: string
  email: string
  place: AccountRequestPlace
  note: string
  locale: 'tr' | 'en'
}

/** Bekleyen hesap isteği (GET /admin/account-requests). `email_taken`: adresin zaten hesabı var. */
export interface AccountRequest extends AccountRequestInput {
  id: Uuid
  created_at: Timestamp
  email_taken: boolean
}

export type FeedbackKind = 'bug' | 'idea' | 'other'

/** POST /feedback ve /host/feedback gövdesi (S75). `page` yalnız yoldur; `error` hata sayfası dışında boştur. */
export interface FeedbackInput {
  kind: FeedbackKind
  message: string
  page: string
  version: string
  error: string
}

/** GET /admin/feedback satırı; `resolved_at` boşsa bekliyordur. */
export interface FeedbackMessage extends FeedbackInput {
  id: Uuid
  account_name: string
  device: string
  created_at: Timestamp
  resolved_at: Timestamp | null
}

export interface AdminAccount {
  id: Uuid
  name: string
  email: string
  status: 'active' | 'password_pending' | 'disabled'
  created_at: Timestamp
  last_login_at: Timestamp | null
  quiz_count: number
  media_bytes: number
  open_game_count: number
  duty: AccountDuty
  plan: AccountPlan
  overrides: AccountOverride[]
  capabilities: AccountCapabilities
}

export interface AccountPatch {
  name?: string
  duty?: AccountDuty
  plan?: AccountPlan
}

/** `expires_in_days` yoksa istisna kalıcıdır. */
export interface OverrideInput {
  value: number | null
  expires_in_days?: number
  reason?: string
}

/** Tek kullanımlık şifre bağlantısı; `url` yalnız bu yanıtta bulunur. */
export interface PasswordLink {
  account_id: Uuid
  url: string
  expires_at: Timestamp
}

export interface PlatformEvent {
  id: number
  source: 'panel' | 'command' | 'link'
  action:
    | 'account_created'
    | 'password_link_created'
    | 'password_set'
    | 'password_reset'
    | 'account_disabled'
    | 'account_enabled'
    | 'owner_set'
    | 'name_changed'
    | 'own_name_changed'
    | 'duty_changed'
    | 'plan_changed'
    | 'override_set'
    | 'override_removed'
    | 'quiz_removed'
    | 'quiz_unlocked'
    | 'quiz_deleted'
    | 'reports_dismissed'
    | 'share_suspended'
    | 'default_quota_changed'
  account_name: string
  account_email: string
  /** İşlemi yapan; sunucu komutunda ve eski kayıtlarda null. */
  actor_name?: string | null
  /** Türe göre değişir: `{from, to}`, istisna uçları ya da quiz işleminin sebebi. */
  detail?: Record<string, unknown> | null
  created_at: Timestamp
}

/** Bir hesabın açık oyunu; içerik (quiz adı, soru, sonuç, PIN) taşımaz. */
export interface LiveGame {
  id: Uuid
  account_name: string
  started_at: Timestamp
  /** Son 30 dakikada işlem gördü. */
  playing: boolean
  /** En son açılan etabın durumu; hiç etap başlamadıysa boş ve `stage` 0'dır. */
  status:
    | ''
    | 'lobby'
    | 'question_shown'
    | 'slide_shown'
    | 'answering'
    | 'paused'
    | 'locked'
    | 'revealed'
    | 'scoreboard'
    | 'stage_results'
    | 'finished'
    | 'aborted'
  stage: number
  stage_count: number
  question: number
  question_count: number
  tiebreak: boolean
  team_count: number
  last_activity_at: Timestamp
  host_connected: boolean
}

/** Site sahibinin ayarları; `media_quota_mb` istisnası olmayan her hesabın depolama sınırıdır. */
export interface SiteSettings {
  media_quota_mb: number
}

export interface SiteStatus {
  version: string
  built_at: string
  disk: { free_bytes: number; total_bytes: number } | null
  /** Boş yer azaldığı için yeni medya dosyası yazılmıyor. */
  uploads_blocked: boolean
  last_backup: { finished_at: Timestamp; verified: boolean; offsite: boolean } | null
  last_backup_success_at: Timestamp | null
  backup_stale: boolean
}
