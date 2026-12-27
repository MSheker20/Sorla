import { hostContentLocales } from '@/lib/contentLocale'
import { currentMatch, isFinalMatch } from '@/lib/versus'
import type { FinalView, HostOption, HostQuestion, HostState, HostTeam, LocalizedText, QuestionKind, StageTeam, Text, VersusMatch } from '@/api/types'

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
  /** Etapsız oyunda `end_stage` + `finalize` tek adımda; birincilik eşitse sonuç ekranında durur. */
  | 'end_game'
  | 'reopen_stage'
  | 'finalize'
  | 'reopen'
  | 'start_tiebreak'
  | 'set_final_view'
  | 'skip_to_podium'
  | 'resolve_tie'
  | 'next_match'

export interface ControlSpec {
  id: ControlId
  /** Durum makinesinin önerdiği sonraki geçiş (DESIGN §5.2: her an tek birincil). */
  primary: boolean
}

/** "O mu bu mu": oylanan eşleşme, beraberlik ve final bilgisi; başka soruda null. */
export function versusOf(state: HostState): { match: VersusMatch; final: boolean; tie: boolean } | null {
  const versus = state.session?.status === 'lobby' ? undefined : state.question?.versus
  const match = versus === undefined ? undefined : currentMatch(versus)
  if (versus === undefined || match === undefined) return null
  return { match, final: isFinalMatch(match, versus.matches), tie: state.session?.status === 'revealed' && match.winner_entry_id === null }
}

/** Cevapların ait olduğu birim: oylamada eşleşmenin o oylaması, diğerlerinde soru. Değişince yereldeki seçimler geçersizdir. */
export function answerScope(question: HostQuestion | undefined): string | undefined {
  const versus = question?.versus
  if (versus === undefined) return question?.sq_id
  return `${versus.match_id}:${currentMatch(versus)?.revote_used === true ? '2' : '1'}`
}

/** Etapsız (tek etaplı) oyun: host "etap" sözünü ve adımlarını görmez. */
export function isSingleStage(state: HostState): boolean {
  return state.session?.stage_count === 1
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
  const end: ControlId = isSingleStage(state) ? 'end_game' : 'end_stage'
  const versus = versusOf(state)
  if (versus !== null) {
    // Kilitleme ara adımı önerilmez: birincil düğme oylamadan doğrudan kazanana geçer.
    if (session.status === 'answering') return [c('reveal', true), c('close'), c('pause')]
    if (session.status === 'revealed') {
      if (versus.tie) return [c('resolve_tie', true)]
      if (!versus.final) return [c('next_match', true)]
      // Oylama puansızdır: puan tablosu birincil adım değildir.
      const rest = [c('show_scoreboard'), c(end, !hasSlide && !hasNext)]
      return [...slide, ...(hasNext ? [c('show_question', !hasSlide)] : []), ...rest]
    }
  }
  switch (session.status) {
    case 'lobby':
      return hasSlide ? [...slide, c('show_question')] : [c('show_question', true)]
    case 'question_shown':
      return [c('start_timer', true)]
    case 'answering':
      return [c('close', true), c('pause'), c('reveal')]
    case 'paused':
      return [c('resume', true), c('close'), c('reveal')]
    case 'locked':
      return [c('reveal', true), c('reopen')]
    case 'revealed':
      // Eşitlik turu sorusundan yalnız sonuçlara dönülür (PC §4.3).
      if (inTiebreakRound(state)) return [c('end_stage', true)]
      // Etapsız oyunun son sorusu: puan tablosu atlanabilir, sıradaki adım bitiştir.
      if (end === 'end_game' && !hasSlide && !hasNext) return [c(end, true), c('show_scoreboard')]
      return [
        c('show_scoreboard', true),
        ...(hasSlide ? [c('show_slide')] : []),
        ...(hasNext ? [c('show_question')] : []),
        c(end),
      ]
    case 'scoreboard':
    case 'slide_shown':
      if (hasSlide) return [...slide, ...(hasNext ? [c('show_question')] : []), c(end)]
      return hasNext
        ? [c('show_question', true), c(end)]
        : [c(end, true)]
    case 'stage_results': {
      const results = state.results
      const canTiebreak = results?.tie != null && (results.tiebreak?.questions_left ?? 0) > 0
      // Tur oynandıysa etap yeniden açılamaz (tiebreak_started); elle karar her zaman geri düşüştür.
      const reopen = (results?.tiebreak?.rounds_played ?? 0) > 0 ? [] : [c('reopen_stage')]
      return canTiebreak
        ? [c('start_tiebreak', true), c('finalize'), ...reopen]
        : [c('finalize', true), ...reopen]
    }
    case 'finished':
      // Büyük final: adımlar yalnız ileri gider; sıradakini sunucu söyler.
      if (session.next_final_view !== undefined) return [c('set_final_view', true), ...(session.next_final_view === 'podium' ? [] : [c('skip_to_podium')])]
      return (state.summary?.views.length ?? 0) > 0 ? [c('set_final_view', true)] : []
    default:
      return []
  }
}

/** `skip`: cevabı açılmamış soru ya da yarıdaki oylama bırakılabilir. */
export function canCancelQuestion(state: HostState): boolean {
  const status = state.session?.status ?? ''
  const versus = versusOf(state)
  return ['question_shown', 'answering', 'paused', 'locked'].includes(status) || (status === 'revealed' && versus !== null && (versus.tie || !versus.final))
}

/** Oyun bitince sıradaki display görünümü: (varsa) tören adımı, sonra podyum → bulgular → yine podyum. */
export function nextFinalView(state: HostState): FinalView {
  if (state.session?.next_final_view !== undefined) return state.session.next_final_view
  const order: FinalView[] = ['podium', ...(state.summary?.views ?? [])]
  return order[order.indexOf(state.session?.final_view ?? 'podium') + 1] ?? 'podium'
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

/** `set_video_playing` ve (slayt dışında) `set_audio_playing`: soru (question_shown … revealed) ya da ara slayt ekrandayken. */
export function canSetVideoPlaying(status: string): boolean {
  return ['question_shown', 'slide_shown', 'answering', 'paused', 'locked', 'revealed'].includes(status)
}

/** Şıklar display'de henüz gizli mi: "şıklar süreyle gelsin" açık, süre başlamadı ve sorunun şıkkı var. */
export function optionsHidden(state: HostState): boolean {
  const type = state.question?.type
  return state.session?.options_with_timer === true && state.session.status === 'question_shown' && (type === 'multiple_choice' || type === 'true_false')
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
  if (s === null || q === undefined || q.type === 'versus') return false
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

// ---- Kumanda çubuğu ve klavye kısayolları (DESIGN §5.2) ----

/** Birincil eylem her zaman Boşluk'tur; diğer harfler burada. Tehlikeli eylemler (atla, kesinleştir, iptal) harfsizdir; oyunu bitirme harfle de onay ister. */
export const CONTROL_KEYS: Partial<Record<ControlId, string>> = {
  pause: 'P',
  resume: 'P',
  close: 'L',
  reopen: 'O',
  show_question: 'N',
  end_stage: 'E',
  end_game: 'E',
  reopen_stage: 'G',
}
export const SHORTCUT_ADD_SECONDS = 10

export type ShortcutAction = { kind: 'primary' } | { kind: 'control'; id: ControlId } | { kind: 'add_time'; seconds: number }

/** Tuş → eylem; yalnızca o an izinli geçişler döner. `key`: KeyboardEvent.key. */
export function shortcutFor(state: HostState, key: string): ShortcutAction | null {
  const controls = availableControls(state)
  if (key === ' ') return controls.some((c) => c.primary) ? { kind: 'primary' } : null
  if (key === '+') return state.session !== null && canAddTime(state.session.status) ? { kind: 'add_time', seconds: SHORTCUT_ADD_SECONDS } : null
  const id = controls.find((c) => CONTROL_KEYS[c.id] === key.toUpperCase())?.id
  return id === undefined ? null : { kind: 'control', id }
}

export interface SecondaryAction {
  id: ControlId | 'add_time'
  seconds?: number
  /** Çubukta düğme olarak görünebilir (PC'de en çok 2, telefonda 1); diğerleri "⋯" menüsünde. */
  prominent: boolean
}

const PROMINENT: Record<string, readonly ControlId[]> = {
  lobby: ['show_question'],
  answering: ['pause'],
  paused: ['close'],
  locked: ['reopen'],
  revealed: ['show_slide', 'show_question'],
  scoreboard: ['show_question', 'end_stage', 'end_game'],
  slide_shown: ['show_question', 'end_stage', 'end_game'],
  stage_results: ['finalize', 'reopen_stage'],
  finished: ['skip_to_podium'],
}

/** Birincil dışındaki geçerli eylemler, görünme sırasıyla. */
export function secondaryActions(state: HostState): SecondaryAction[] {
  const status = state.session?.status ?? ''
  const controls = availableControls(state)
  // Son soruda birincil düğme oyunu bitirir; puan tablosu yanında görünür kalır (oylama puansızdır).
  const lastScores = versusOf(state) === null && controls.some((c) => c.primary && c.id === 'end_game')
  const list: SecondaryAction[] = controls
    .filter((c) => !c.primary)
    .map((c) => ({ id: c.id, prominent: PROMINENT[status]?.includes(c.id) === true || (lastScores && c.id === 'show_scoreboard') }))
  if (canAddTime(status)) list.splice(1, 0, ...[10, 30, 60].map((seconds) => ({ id: 'add_time' as const, seconds, prominent: seconds === 10 })))
  return list
}

// ---- Cevap durumu ----

/** Grup bu soruya cevap verebilir mi: çekilmemiş ve (eşitlik turunda) eşit kümede (PC §4.7). */
export function canTeamAnswer(state: HostState, team: HostTeam): boolean {
  const tie = state.session?.status === 'stage_results' ? null : (state.question?.tiebreak_team_ids ?? null)
  return team.status !== 'withdrawn' && (tie === null || tie.includes(team.id))
}

export function answerProgress(state: HostState): { answered: number; total: number } {
  // Telefonu kopan grup beklenmez; cevabı host giriyorsa telefonun önemi yok.
  const byPhone = state.question?.answer_mode !== 'host'
  const teams = state.teams.filter((tm) => canTeamAnswer(state, tm) && !(byPhone && tm.offline === true && tm.answer === null))
  return { answered: teams.filter((tm) => tm.answer !== null).length, total: teams.length }
}

/** Açılmış soruda grubun cevabı doğru mu; değer tahmininde puan alan (en yakın) cevap doğrudur. */
export function isAnswerCorrect(question: HostQuestion, team: HostTeam): boolean {
  if (question.type === 'numeric') return team.question_delta > 0
  return question.options.some((o) => o.is_correct && o.id === team.answer?.option_id)
}

/** Kipli pencere açıkken (odak dışına kaçsa da) arkadaki ekranın kısayolları çalışmaz. */
function isModalOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null
}

/** Tuş basışı bir etkileşimli öğeye (ya da düzenlenebilir alana) geldiyse kısayol çalışmaz. */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  if (isModalOpen()) return true
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.closest('input, textarea, select, button, a[href], summary, [role="button"], [role="switch"], [role="dialog"], [role="alertdialog"]') !== null
}

/** Yazı alanı, menü ya da diyalog: harf kısayolları burada çalışmaz (düğme odaktayken çalışır; Boşluk/Enter düğmenindir). */
export function ownsLetterKeys(target: EventTarget | null): boolean {
  if (isModalOpen()) return true
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target.closest('input, textarea, select, [role="menu"], [role="dialog"], [role="alertdialog"]') !== null
}

/** `set_locale` seçenekleri: yarışmanın içerik dilleri (eksik çeviri olsa da sunucu varsayılana düşer). */
export function localeOptions(state: HostState): string[] {
  return state.session === null ? [] : hostContentLocales(state.session, contentLocalesOf(state))
}

/** A–F harf tuşu (`KeyboardEvent.key`) → şık etiketi; değilse null. */
export function optionLabelOfKey(key: string): string | null {
  return /^[a-f]$/i.test(key) ? key.toUpperCase() : null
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

const STATE_KEYS = ['lobby', 'question_shown', 'slide_shown', 'answering', 'paused', 'locked', 'revealed', 'scoreboard', 'stage_results', 'finished'] as const
export type StateKey = (typeof STATE_KEYS)[number]

/** Durum → `state.*` çeviri anahtarı; etapsız oyunda sonuç ekranı "Etap sonucu" değildir. */
export function stateKey(status: string, single = false): StateKey | 'results' | 'unknown' {
  if (single && status === 'stage_results') return 'results'
  return STATE_KEYS.find((k) => k === status) ?? 'unknown'
}

/** Şıkkın satır düğmesi ve dar yerlerdeki kısa adı: doğru/yanlışta sözcük, diğerlerinde harf. */
export function shortOptionLabel(type: QuestionKind, option: HostOption, locales: readonly string[]): string {
  return type === 'true_false' ? pickText(option.text, locales) : option.label
}
