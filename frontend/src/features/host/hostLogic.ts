import { hostContentLocales } from '@/lib/contentLocale'
import type { HostState, LocalizedText, StageTeam, Text } from '@/api/types'

/** Host'un tetikleyebildiği durum geçişleri (PC §4.3). Parametreli yardımcı eylemler (add_time vb.) ayrıdır. */
export type ControlId =
  | 'show_question'
  | 'show_slide'
  | 'start_timer'
  | 'pause'
  | 'resume'
  | 'close'
  | 'reveal'
  | 'show_scoreboard'
  | 'end_stage'
  | 'reopen_stage'
  | 'finalize'
  | 'skip'
  | 'reopen'
  | 'abort'
  | 'start_tiebreak'

export interface ControlSpec {
  id: ControlId
  /** Durum makinesinin önerdiği sonraki geçiş (DESIGN §5.2: her an tek birincil). */
  primary: boolean
}

/** `HostState` izinli eylem listesi vermez; liste PC §4.3 geçiş tablosundan türetilir. */
export function availableControls(state: HostState): ControlSpec[] {
  const session = state.session
  if (session === null) return []
  const c = (id: ControlId, primary = false): ControlSpec => ({ id, primary })
  const hasNext = state.next_question !== undefined
  // Sıradaki ara slayt varsa "İleri" önce onu açar; "Soruyu göster" slaytı atlar.
  const hasSlide = state.next_slide !== undefined
  const slide = hasSlide ? [c('show_slide', true)] : []
  switch (session.status) {
    case 'lobby':
      return hasSlide ? [...slide, c('show_question'), c('abort')] : [c('show_question', true), c('abort')]
    case 'question_shown':
      return [c('start_timer', true), c('skip'), c('abort')]
    case 'answering':
      return [c('close', true), c('pause'), c('reveal'), c('skip'), c('abort')]
    case 'paused':
      return [c('resume', true), c('close'), c('reveal'), c('skip'), c('abort')]
    case 'locked':
      return [c('reveal', true), c('reopen'), c('skip'), c('abort')]
    case 'revealed':
      // Eşitlik turu sorusundan yalnız sonuçlara dönülür (PC §4.3).
      if (inTiebreakRound(state)) return [c('end_stage', true), c('abort')]
      return [
        c('show_scoreboard', true),
        ...(hasSlide ? [c('show_slide')] : []),
        ...(hasNext ? [c('show_question')] : []),
        c('end_stage'),
        c('abort'),
      ]
    case 'scoreboard':
    case 'slide_shown':
      if (hasSlide) return [...slide, ...(hasNext ? [c('show_question')] : []), c('end_stage'), c('abort')]
      return hasNext
        ? [c('show_question', true), c('end_stage'), c('abort')]
        : [c('end_stage', true), c('abort')]
    case 'stage_results': {
      const results = state.results
      const canTiebreak = results?.tie != null && (results.tiebreak?.questions_left ?? 0) > 0
      // Tur oynandıysa etap yeniden açılamaz (tiebreak_started); elle karar her zaman geri düşüştür.
      const reopen = (results?.tiebreak?.rounds_played ?? 0) > 0 ? [] : [c('reopen_stage')]
      return canTiebreak
        ? [c('start_tiebreak', true), c('finalize'), ...reopen, c('abort')]
        : [c('finalize', true), ...reopen, c('abort')]
    }
    default:
      return []
  }
}

/** Geçerli soru eşitlik turu sorusu mu (PC §3.12). */
export function inTiebreakRound(state: HostState): boolean {
  return state.question?.tiebreak_team_ids != null
}

export function isTerminalStatus(status: string): boolean {
  return status === 'finished' || status === 'aborted'
}

/** Açık (sonlanmamış) oturum var mı. */
export function hasLiveSession(state: HostState | undefined): boolean {
  return state?.session != null && !isTerminalStatus(state.session.status)
}

export function canAddTime(status: string): boolean {
  return status === 'answering' || status === 'paused'
}

/** Cevap yazma/override penceresi (PC §4.1, §4.7): `question_shown` ve sonrası dışlanır. */
export function canEditAnswers(status: string): boolean {
  return status === 'answering' || status === 'paused' || status === 'locked'
}

export const MAX_EXTENSION_SEC = 300

/** İstenen dillerden ilk dolu olanı, yoksa herhangi bir dolu değeri döner. */
export function pickText(text: LocalizedText | null | undefined, locales: readonly string[]): string {
  if (!text) return ''
  for (const l of locales) {
    const v = text[l]
    if (typeof v === 'string' && v !== '') return v
  }
  return Object.values(text).find((v) => v !== '') ?? ''
}

/** `Text | LocalizedText | string` biçimli başlıkları çözer. */
export function resolveTitle(title: Text | LocalizedText | string, locales: readonly string[]): string {
  if (typeof title === 'string') return title
  if (typeof title.text === 'string' && typeof title.locale === 'string') return title.text
  return pickText(title as LocalizedText, locales)
}

/** mm:ss; kalan saniye yukarı yuvarlanır. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

// ---- Ayar / düzeltme eylemleri (PC §4.3) ----

/** `set_players_enabled`: lobby, slide_shown, revealed, scoreboard. */
export function canSetPlayersEnabled(status: string): boolean {
  return status === 'lobby' || status === 'slide_shown' || status === 'revealed' || status === 'scoreboard'
}

/** `set_video_playing`: soru (question_shown … revealed) ya da ara slayt ekrandayken. */
export function canSetVideoPlaying(status: string): boolean {
  return ['question_shown', 'slide_shown', 'answering', 'paused', 'locked', 'revealed'].includes(status)
}

/** `set_zoom`: soru (question_shown … revealed) ya da ara slayt ekrandayken. */
export function canSetZoom(status: string): boolean {
  return ['question_shown', 'slide_shown', 'answering', 'paused', 'locked', 'revealed'].includes(status)
}

/** `set_locale`: answering/paused/locked iken 409 `not_allowed_during_answering`. */
export function canSetLocale(status: string): boolean {
  return ['lobby', 'question_shown', 'slide_shown', 'revealed', 'scoreboard', 'stage_results'].includes(status)
}

/** `void_question` ve `rekey`: revealed bir soru; revealed, scoreboard, stage_results. */
export function canCorrectQuestion(state: HostState): boolean {
  const s = state.session
  const q = state.question
  if (s === null || q === undefined) return false
  return ['revealed', 'scoreboard', 'stage_results'].includes(s.status) && q.status === 'revealed'
}

/** HostState içerik dili listesi taşımaz; soru/şık metinlerinde dolu olan dillerden türetilir. */
export function contentLocalesOf(state: HostState): string[] {
  const out = new Set<string>()
  const add = (t: LocalizedText | null | undefined): void => {
    if (!t) return
    for (const [k, v] of Object.entries(t)) if (typeof v === 'string' && v !== '') out.add(k)
  }
  add(state.question?.text)
  for (const o of state.question?.options ?? []) add(o.text)
  for (const tm of state.teams) add(tm.name)
  if (state.session) out.add(state.session.content_locale)
  return [...out].sort()
}

// ---- Klavye kısayolları (DESIGN §5.2) ----

export type ShortcutAction = { kind: 'control'; id: ControlId } | { kind: 'add_time'; seconds: number }

export const SHORTCUT_ADD_SECONDS = 10

/**
 * Tuş → eylem. Yalnızca o an izinli geçişler döner. Tehlikeli eylemler (reveal, abort, skip, finalize)
 * ve onay isteyenler kısayolsuzdur. `key`: KeyboardEvent.key (küçük harfe çevrilir).
 */
export function shortcutFor(state: HostState, key: string): ShortcutAction | null {
  const session = state.session
  if (session === null) return null
  const k = key.length === 1 ? key.toLowerCase() : key
  const allowed = new Set(availableControls(state).map((c) => c.id))
  const control = (id: ControlId): ShortcutAction | null => (allowed.has(id) ? { kind: 'control', id } : null)
  switch (k) {
    case ' ':
      switch (session.status) {
        case 'lobby':
          return control('show_slide') ?? control('show_question')
        case 'question_shown':
          return control('start_timer')
        case 'answering':
          return control('pause')
        case 'paused':
          return control('resume')
        case 'revealed':
          return control('show_scoreboard')
        case 'scoreboard':
        case 'slide_shown':
          return control('show_slide') ?? control('show_question') ?? control('end_stage')
        default:
          return null
      }
    case 'l':
      return control('close')
    case 'n':
      return control('show_question')
    case 's':
      return control('show_scoreboard')
    case 't':
      return canAddTime(session.status) ? { kind: 'add_time', seconds: SHORTCUT_ADD_SECONDS } : null
    default:
      return null
  }
}

/** Tuş basışı bir etkileşimli öğeye (ya da düzenlenebilir alana) geldiyse kısayol çalışmaz. */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.closest('input, textarea, select, button, a[href], summary, [role="button"], [role="switch"], [role="dialog"], [role="alertdialog"]') !== null
}

// ---- Geçiş ekranları: display'in o an gösterdiği ekran (istemci türetmesi; PC §4) ----

export type DisplayScreenId = 'stage_intro' | 'question' | 'reveal' | 'between' | 'slide' | 'stage_results' | 'stage_end'

/** Oturum durumuna karşılık gelen display ekranı; host `HostState`'te `is_last` olmadığından finali ayırmaz. */
export function displayScreenOf(status: string): DisplayScreenId | null {
  switch (status) {
    case 'lobby':
      return 'stage_intro'
    case 'question_shown':
    case 'answering':
    case 'paused':
    case 'locked':
      return 'question'
    case 'revealed':
      return 'reveal'
    case 'scoreboard':
      return 'between'
    case 'slide_shown':
      return 'slide'
    case 'stage_results':
      return 'stage_results'
    case 'finished':
      return 'stage_end'
    default:
      return null
  }
}

/** Birincil eylem uygulanınca display'in geçeceği ekran; ekranı değiştirmeyen eylemlerde null. */
export function screenAfter(id: ControlId): DisplayScreenId | null {
  switch (id) {
    case 'show_question':
    case 'start_tiebreak':
      return 'question'
    case 'show_slide':
      return 'slide'
    case 'reveal':
      return 'reveal'
    case 'show_scoreboard':
    case 'reopen_stage':
      return 'between'
    case 'end_stage':
      return 'stage_results'
    case 'finalize':
      return 'stage_end'
    case 'start_timer':
    case 'pause':
    case 'resume':
    case 'close':
    case 'skip':
    case 'reopen':
    case 'abort':
      return null
  }
}

/** `set_locale` seçenekleri: yarışmanın içerik dilleri (eksik çeviri olsa da sunucu varsayılana düşer). */
export function localeOptions(state: HostState): string[] {
  return state.session === null ? [] : hostContentLocales(state.session, contentLocalesOf(state))
}

/** Sıradaki dil (D kısayolu): listede dairesel ilerler. */
export function nextLocale(options: readonly string[], current: string): string | null {
  if (options.length < 2) return null
  return options[(options.indexOf(current) + 1) % options.length] ?? null
}

/** Rakam tuşu → grup sırası (1–9 → 0–8, 0 → 9); değilse null. Üst sıra ve sayısal tuş takımı. */
export function teamIndexOfKey(code: string): number | null {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(code)
  if (m === null) return null
  const n = Number(m[1])
  return n === 0 ? 9 : n - 1
}

/** A–F harf tuşu → şık etiketi; değilse null. */
export function optionLabelOfKey(code: string): string | null {
  return /^Key[A-F]$/.test(code) ? code.slice(3) : null
}

/** Değiştiricisiz tuş basışı mı (Ctrl/⌘/Alt/Shift yok, tekrar değil). */
export function isPlainKey(e: KeyboardEvent): boolean {
  return !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
}

// ---- Etap grupları (PC §8.4) ----

/** Hazır gruplu etap sınırı (PC §3.7; sunucuda maxTeamsPerStage). */
export const MAX_STAGE_TEAMS = 40

/** `replace`: `pending` etapta tam değiştirme; `append`: açık oturumda lobby/revealed/scoreboard iken yalnız ekleme. */
export type StageEditMode = 'replace' | 'append' | 'none'

export function stageEditMode(stage: { id: string; status: string }, session: HostState['session']): StageEditMode {
  if (stage.status === 'pending') return 'replace'
  const open = session !== null && session.stage_id === stage.id && canSetPlayersEnabled(session.status)
  return open ? 'append' : 'none'
}

/**
 * PUT gövdesi: çekilmiş kayıtlar listede olamaz; `advanced` kayıtlar ve (append'de) mevcutlar kalır;
 * yeni işaretliler oyun sırasıyla sona eklenir.
 */
export function nextStageTeamIds(rows: StageTeam[], gameTeamIds: readonly string[], checked: ReadonlySet<string>, mode: StageEditMode): string[] {
  const live = rows.filter((r) => r.status !== 'withdrawn').sort((a, b) => a.position - b.position)
  const keep = live.filter((r) => mode === 'append' || r.entry === 'advanced' || checked.has(r.team_id)).map((r) => r.team_id)
  const known = new Set(rows.map((r) => r.team_id))
  return [...keep, ...gameTeamIds.filter((id) => checked.has(id) && !known.has(id))]
}
