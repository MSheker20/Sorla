// backend/internal/dto/{common,play,display,host}.go ile birebir JSON şekilleri.
// Go `omitempty` / işaretçi alanları: anahtar yoksa `?`, null gelebiliyorsa `| null`.
// Doğru cevap alanları (correct_option_id, explanation) play/display'de yalnızca revealed iken gelir.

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
}

export interface PlayOption {
  id: Uuid
  label: string
  text: Text
}

export interface PlayQuestion {
  sq_id: Uuid
  ordinal: number
  total: number
  text: Text
  passage?: Text
  image_url?: string
  options: PlayOption[]
  can_answer: boolean
  /** Yalnızca revealed. */
  correct_option_id?: Uuid
  /** Yalnızca revealed. */
  explanation?: Text
}

export interface PlayAnswer {
  option_id: Uuid
  accepted_at: Timestamp
  /** Yalnızca revealed. */
  correct?: boolean
}

export interface PlayState {
  server_now: Timestamp
  team: PlayTeam
  session: PlaySession | null
  stage?: PlayStage
  question?: PlayQuestion
  my_answer: PlayAnswer | null
  /** Yalnızca revealed. */
  my_delta?: number
  scoreboard: ScoreRow[]
  available_locales: Locale[]
  theme?: Theme
}

export interface PlayAnswerResponse {
  option_id: Uuid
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
  competition: { id: Uuid; title: Text | LocalizedText | string }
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
}

export interface DisplayQuestion {
  sq_id: Uuid
  ordinal: number
  total: number
  text: Text
  passage?: Text
  image_url?: string
  audio_url?: string
  options: DisplayOption[]
  /** Yalnızca revealed. */
  correct_option_id?: Uuid
  /** Yalnızca revealed. */
  explanation?: Text
}

export interface DisplayTeam {
  id: Uuid
  number: number
  name: Text
  color: string
  shape: string
  fill: string
  logo_url?: string
  total: number
  rank: number
  /** Yalnızca lobby. */
  connected?: boolean
  /** Yalnızca answering/paused/locked/revealed. */
  answered?: boolean
  /** Yalnızca revealed. */
  option_id?: Uuid
  question_delta?: number
}

export interface DisplayState {
  server_now: Timestamp
  session: DisplaySession | null
  stage?: DisplayStage
  question?: DisplayQuestion
  teams: DisplayTeam[]
  /** Yalnızca revealed. */
  option_counts?: Record<string, number>
  theme?: Theme
}

// ---- Host ----

export interface HostTransition {
  action: string
  at: Timestamp
  actor_type?: string
}

export interface HostSession {
  id: Uuid
  stage_id: Uuid
  status: string
  version: number
  rev: number
  content_locale: Locale
  /** Yarışmanın varsayılan içerik dili (backend her zaman yazar; eski test fikstürleri için isteğe bağlı). */
  default_locale?: Locale
  /** Yarışmanın izinli içerik dilleri; `set_locale` seçenekleri buradan gelir. */
  content_locales?: Locale[]
  players_enabled: boolean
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
}

export interface HostQuestion {
  sq_id: Uuid
  question_id: Uuid
  ordinal: number
  total: number
  status: string
  answer_mode: string
  points: number
  time_limit_sec: number
  text: LocalizedText
  passage: LocalizedText
  image_url?: string
  explanation: LocalizedText
  options: HostOption[]
  correct_option_id: Uuid
  extension_seconds_used: number
}

export interface HostNext {
  question_id: Uuid
  text: LocalizedText
  correct_option_id: Uuid | null
}

export interface HostAnswer {
  option_id: Uuid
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
  answer: HostAnswer | null
  total: number
  question_delta: number
  rank: number
}

export interface HostRank {
  team_id: Uuid
  total: number
  correct_count: number
  rank: number
}

export interface HostTie {
  rank: number
  team_ids: Uuid[]
  slots: number
}

export interface HostResults {
  ranking: HostRank[]
  tie: HostTie | null
}

export interface HostState {
  server_now: Timestamp
  session: HostSession | null
  question?: HostQuestion
  next_question?: HostNext
  teams: HostTeam[]
  option_counts: Record<string, number>
  results?: HostResults
  theme?: Theme
}

export interface HostActionResponse {
  applied: boolean
  state: HostState
}

export interface HostAnswerResponse {
  id: Uuid
  sq_id: Uuid
  team_id: Uuid
  option_id: Uuid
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

export interface HostLoginResponse {
  host_token: string
  expires_at: Timestamp
}

/** GET /host/competitions/:id/public (PIN ekranı). */
export interface HostPublicInfo {
  title: Text | LocalizedText | string
  theme: Theme | null
  host_pin_set: boolean
}

/** GET /host/competition (PC §8.9 özeti). Ayrıntılı şekil host özelliği yazılırken daraltılır. */
export interface HostCompetition {
  competition: { id: Uuid } & Record<string, unknown>
  stages: {
    id: Uuid
    title: Text | LocalizedText | string
    status: string
    advance_count: number | null
    carry_points: boolean
    question_count: number
  }[]
  teams: HostTeam[]
  open_session_id?: Uuid
}

/** GET /host/team-cards (PC §8.9): yazdırma kartı verisi. `join_code` yalnız kart sayfasında gösterilir. */
export interface HostTeamCard {
  id: Uuid
  number: number
  name: Text | string
  color: string
  shape: string
  fill: string
  join_code: string
}

// ---- Display anahtarları (PC §8.9) ----

export interface DisplayKeyInfo {
  id: Uuid
  label: string | null
  created_at: string
  last_seen_at: string | null
}

/** Ham `key` yalnız oluşturma yanıtında döner; saklanmaz. */
export interface DisplayKeyCreated {
  id: Uuid
  key: string
  display_url: string
}

// ---- Stüdyo: oturumlar, host oturumları, cihazlar (PC §8.3, §8.4, §8.8) ----

export interface SessionSummary {
  id: Uuid
  stage_id: Uuid
  status: string
  started_at: Timestamp
  ended_at: Timestamp | null
  question_count: number
}

export interface HostSessionInfo {
  id: Uuid
  label: string | null
  created_at: Timestamp
  last_seen_at: Timestamp
  expires_at: Timestamp
}

export interface TeamDevice {
  id: Uuid
  label: string | null
  last_seen_at: Timestamp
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
export type CompetitionStatus = 'draft' | 'ready' | 'live' | 'finished' | 'archived'

export interface AdminUser {
  id: Uuid
  email: string
  name: string
  ui_locale: string | null
  last_login_at?: Timestamp | null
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

export interface CompetitionListItem {
  id: Uuid
  title: LocalizedText
  status: CompetitionStatus
  updated_at: Timestamp
  stage_count: number
  team_count: number
}

export interface CompetitionPage {
  items: CompetitionListItem[]
  next_cursor: string | null
}

export interface Competition {
  id: Uuid
  title: LocalizedText
  description: LocalizedText
  status: CompetitionStatus
  content_locales: Locale[]
  default_locale: Locale
  answer_mode: AnswerMode
  players_enabled: boolean
  theme_id: Uuid | null
  host_pin_set: boolean
  host_pin_set_at: Timestamp | null
  created_by: Uuid | null
  created_at: Timestamp
  updated_at: Timestamp
  /** Yalnız PATCH yanıtında. */
  missing_default_count?: number
}

export interface CompetitionInput {
  /** `null` yerleşik temaya döner; yalnız değişince gönderilir. */
  theme_id?: Uuid | null
  title: LocalizedText
  description?: LocalizedText
  content_locales: Locale[]
  default_locale: Locale
  answer_mode?: AnswerMode
  players_enabled?: boolean
}

export type CompetitionPatchInput = Partial<CompetitionInput>

export type ReadinessRefType = 'competition' | 'stage' | 'team' | 'question' | 'option'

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

// ---- Stüdyo içerik: etap, grup, soru (backend/internal/controllers/studio_dto.go) ----

export type StageStatus = 'pending' | 'live' | 'completed'

export interface Stage {
  id: Uuid
  competition_id: Uuid
  position: number
  title: LocalizedText
  /** null: yarışmadan miras. */
  answer_mode: AnswerMode | null
  scoring_rule: string
  /** null: bu etaptan ilerleme yok. */
  advance_count: number | null
  carry_points: boolean
  status: StageStatus
  completed_at: Timestamp | null
  question_count: number
  team_count: number
  created_at: Timestamp
  updated_at: Timestamp
}

export interface StageInput {
  title: LocalizedText
  answer_mode?: AnswerMode | null
  scoring_rule?: string
  advance_count?: number | null
  carry_points?: boolean
}

export type StagePatchInput = Partial<StageInput>

/** Yönetici ucundaki grup: `join_code` yalnız stüdyoda görünür (PC §3.6). */
export interface Team {
  id: Uuid
  competition_id: Uuid
  name: LocalizedText
  color: string
  shape: string
  fill: string
  logo_asset_id: Uuid | null
  join_code: string
  join_code_rotated_at: Timestamp
  /** Yalnız `GET /competitions/:id/teams` ve grup yazma yanıtlarında. */
  device_count?: number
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

export type StageTeamStatus = 'active' | 'withdrawn' | 'advanced' | 'eliminated'

export interface StageTeam {
  id: Uuid
  stage_id: Uuid
  team_id: Uuid
  position: number
  status: StageTeamStatus
  entry: 'manual' | 'advanced'
  final_rank: number | null
  team: Team
}

/** POST /stages/:id/teams/:teamId/withdraw yanıtı: dar DTO (join_code/logo yok; PC §8.4). */
export interface StageTeamWithdrawn {
  id: Uuid
  stage_id: Uuid
  team_id: Uuid
  position: number
  status: StageTeamStatus
  withdrawn_at: Timestamp | null
  withdraw_reason: string | null
  withdrawn_by: string | null
}

export interface QuestionOption {
  id: Uuid
  position: number
  text: LocalizedText
  /** Yalnız yönetici ucunda görünür; play/display/host tiplerinde yoktur. */
  is_correct: boolean
  audio_asset_id: Uuid | null
}

export interface Question {
  id: Uuid
  stage_id: Uuid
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
  played: boolean
  options: QuestionOption[]
  created_at: Timestamp
  updated_at: Timestamp
}

export interface QuestionOptionInput {
  id?: Uuid
  text: LocalizedText
  is_correct: boolean
  audio_asset_id?: Uuid | null
}

/** PUT tam değiştirmedir: medya kimlikleri gönderilmezse temizlenir. */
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
  options: QuestionOptionInput[]
}

// ---- Soru CSV içe aktarma ve sonuçlar (PC §8.5, §8.12) ----

/** `row` 0 = dosya düzeyi; `column` "" = satır düzeyi, `#<sıra>` = adı bilinmeyen sütun. Hücre içeriği gelmez. */
export interface ImportErrorRow {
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

export interface CompetitionResults {
  stages: StageResult[]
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
  assets: Record<string, { media_id: Uuid; url: string }>
  usage_count: number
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

/** POST ve PATCH aynı tam gövdeyi kullanır (`colors` altı anahtar, `assets` tam küme). */
export interface ThemeInput {
  name: string
  colors: ThemeColorsInput
  font_family: string
  assets: Record<string, Uuid>
}

/** 400 `theme_contrast_too_low` `details` öğesi. */
export interface ContrastFailure {
  rule: string
  pair: [string, string]
  ratio: number
  min: number
}
