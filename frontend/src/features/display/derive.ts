import type { DisplayState, DisplayTeam } from '@/api/types'

/** Soru sayfasını çizen sunucu durumları (PC §4.1). */
export const QUESTION_STATUSES = ['question_shown', 'answering', 'paused', 'locked', 'revealed'] as const
export type QuestionStatus = (typeof QUESTION_STATUSES)[number]

/** Sıralama sayfasını çizen sunucu durumları. */
export const SCORE_STATUSES = ['scoreboard', 'stage_results', 'finished'] as const
export type ScoreStatus = (typeof SCORE_STATUSES)[number]

/** Cevap kabul edilmeden önceki durumlar: sıralama değişimi için "önceki" sıra buradan alınır. */
export const PRE_REVEAL_STATUSES: readonly string[] = ['question_shown', 'answering', 'paused', 'locked']

/** `answering` içinde kalan süre bu değerin altına düşünce görünüm `closing` olur (DESIGN §5.0). */
export const CLOSING_MS = 5_000

export type ViewKind = 'empty' | 'lobby' | 'question' | 'slide' | 'scores' | 'aborted'

export function isQuestionStatus(status: string): status is QuestionStatus {
  return (QUESTION_STATUSES as readonly string[]).includes(status)
}

export function isScoreStatus(status: string): status is ScoreStatus {
  return (SCORE_STATUSES as readonly string[]).includes(status)
}

/** Sunucu durumundan ekran görünümü. Bilinmeyen durum güvenli biçimde boş lobi olur. */
export function deriveView(state: DisplayState): ViewKind {
  const status = state.session?.status
  if (status === undefined) return 'empty'
  if (status === 'lobby') return 'lobby'
  if (status === 'aborted') return 'aborted'
  if (status === 'slide_shown') return state.slide !== undefined ? 'slide' : 'empty'
  if (isQuestionStatus(status)) return 'question'
  if (isScoreStatus(status)) return 'scores'
  return 'empty'
}

export function isClosing(status: string, remainingMs: number | null | undefined): boolean {
  return status === 'answering' && remainingMs !== null && remainingMs !== undefined && remainingMs <= CLOSING_MS
}

/** Puanı ve sırası salona açık grup; büyük finalde kapalıyken ikisi de gelmez. */
export type RankedTeam = DisplayTeam & { rank: number; total: number }

/** Sıra (artan), eşitte grup numarası (artan). Sırası kapalı grup listeye girmez; girdiyi değiştirmez. */
export function sortByRank(teams: readonly DisplayTeam[]): RankedTeam[] {
  return teams.filter((team): team is RankedTeam => team.rank !== undefined && team.total !== undefined).sort((a, b) => a.rank - b.rank || a.number - b.number)
}

/** Cevabı beklenen gruplar: telefonu kopan ve cevap vermemiş grup sayılmaz. */
export function expectedTeams(teams: readonly DisplayTeam[]): DisplayTeam[] {
  return teams.filter((team) => team.offline !== true || team.answered === true)
}

export function sortByNumber(teams: readonly DisplayTeam[]): DisplayTeam[] {
  return [...teams].sort((a, b) => a.number - b.number)
}

/** Geri sayım saniyesi: yukarı yuvarlanır (0,2 sn kalan = 1; PC §10.4). */
export function ceilSeconds(ms: number): number {
  return Math.max(0, Math.ceil(ms / 1000))
}

/** 100 sn ve üstü `m:ss`, altı düz saniye (DESIGN §5.1.2). */
export function formatClock(seconds: number): string {
  if (seconds < 100) return String(seconds)
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(m)}:${String(s).padStart(2, '0')}`
}

/** Metin uzunluğuna göre kademeli küçülme (DESIGN §8.6); taşma olmasın diye sınırlı basamak. */
export function textTier(length: number, limits: readonly [number, number, number]): 0 | 1 | 2 | 3 {
  if (length <= limits[0]) return 0
  if (length <= limits[1]) return 1
  if (length <= limits[2]) return 2
  return 3
}

/** Seçilen şık → o şıkkı seçen gruplar, ilk cevap veren önde. Yalnız `revealed` yanıtında `option_id` vardır. */
export function groupByOption(teams: readonly DisplayTeam[]): Map<string, DisplayTeam[]> {
  const map = new Map<string, DisplayTeam[]>()
  const byAnswer = sortByNumber(teams).sort((a, b) => (a.answer_order ?? 0) - (b.answer_order ?? 0))
  for (const team of byAnswer) {
    if (team.option_id === undefined) continue
    const list = map.get(team.option_id)
    if (list === undefined) map.set(team.option_id, [team])
    else list.push(team)
  }
  return map
}

/** Etap bilgisi (PC §8.11 `stage`). Eski/eksik yanıtta null: etap şeridi ve kesme çizgisi çizilmez. */
export interface StageInfo {
  name: string
  ordinal: number
  stageCount: number
  advanceCount: number | null
  carryIn: boolean
  isLast: boolean
  tiePending: boolean
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

/** `state.stage` alanını doğrulayarak okur; şekil bozuksa null. */
export function stageOf(state: DisplayState): StageInfo | null {
  const raw: unknown = Reflect.get(state, 'stage')
  if (!isRecord(raw)) return null
  const { name, ordinal, stage_count: count, advance_count: advance } = raw
  if (typeof ordinal !== 'number' || typeof count !== 'number') return null
  const nameText = isRecord(name) && typeof name.text === 'string' ? name.text : ''
  return {
    name: nameText,
    ordinal,
    stageCount: count,
    advanceCount: typeof advance === 'number' ? advance : null,
    carryIn: raw.carry_in === true,
    isLast: raw.is_last === true,
    tiePending: raw.tie_pending === true,
  }
}

/** Soru süresi (ms); yoksa/geçersizse null (halka eski "en büyük görülen" yedeğine döner). */
export function timeLimitOf(state: DisplayState): number | null {
  const session: unknown = state.session
  if (!isRecord(session)) return null
  const v = session.time_limit_ms
  return typeof v === 'number' && v > 0 ? v : null
}

/**
 * Kesme çizgisi konumu (`sorted` sıra dizisi içinde çizginin ÜSTÜNDE kalan satır sayısı) ve eşitlik bloğu.
 * Eşitlik kesme noktasındaysa çizgi eşit bloğun üstüne çekilir; hangi grubun geçeceği hiç belirtilmez.
 */
export interface CutInfo {
  /** Çizginin üstündeki (geçen) satır sayısı. */
  above: number
  /** Eşit blok [start, end) ya da null. */
  tie: { start: number; end: number; slots: number } | null
}

export function cutInfo(sorted: readonly RankedTeam[], advance: number | null, tiePending: boolean): CutInfo | null {
  if (advance === null || advance <= 0 || advance >= sorted.length) return null
  const edge = sorted[advance - 1]
  const next = sorted[advance]
  if (edge === undefined || next === undefined) return null
  if (tiePending && edge.rank === next.rank) {
    let start = advance - 1
    while (start > 0 && sorted[start - 1]?.rank === edge.rank) start -= 1
    let end = advance
    while (end < sorted.length && sorted[end]?.rank === edge.rank) end += 1
    return { above: start, tie: { start, end, slots: advance - start } }
  }
  return { above: advance, tie: null }
}

/** Projeksiyonda okunur sığan en çok satır (2 sütun × 10; DESIGN §5.1.6). */
export const BOARD_MAX_ROWS = 20

/**
 * Tabloda gösterilecek [start, end) aralığı. `max`'a kadar herkes görünür; fazlasında ilk `max` sıra,
 * kesme çizgisi (ya da eşit blok) bu aralığın dışında kalıyorsa kesmenin çevresi gösterilir.
 */
export function boardWindow(count: number, cut: CutInfo | null, max = BOARD_MAX_ROWS): { start: number; end: number } {
  if (count <= max) return { start: 0, end: count }
  if (cut === null) return { start: 0, end: max }
  const lo = cut.tie?.start ?? cut.above
  const hi = cut.tie?.end ?? cut.above + 1 // çizginin altında en az bir satır kalsın
  if (hi <= max) return { start: 0, end: max }
  const center = hi - lo >= max ? lo + max / 2 : Math.floor((lo + hi) / 2)
  const start = Math.min(Math.max(0, center - max / 2), count - max)
  return { start, end: start + max }
}

/** Display'in o an gösterdiği geçiş ekranı (istemci türetmesi; yeni sunucu durumu yoktur, PC §4). */
export type DisplayScreen = 'idle' | 'stage_intro' | 'question' | 'reveal' | 'between' | 'stage_results' | 'stage_end' | 'final'

export function displayScreenOf(status: string, stage: StageInfo | null): DisplayScreen {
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
    case 'slide_shown':
      return 'between'
    case 'stage_results':
      return 'stage_results'
    case 'finished':
      return stage?.isLast === true ? 'final' : 'stage_end'
    default:
      return 'idle'
  }
}
