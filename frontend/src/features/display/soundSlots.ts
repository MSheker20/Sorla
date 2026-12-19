import { correctIdsOf } from '@/lib/correctOptions'
import type { DisplayState } from '@/api/types'

import { currentMatch, isFinalMatch } from '@/lib/versus'

import { stageOf } from './derive'

/** DESIGN §7.1: 13 ses yuvası. Anahtardaki `-` tema varlığında `_` olur (`sound_tick_end`). */
export const SOUND_SLOTS = [
  'join',
  'question',
  'start',
  'tick',
  'tick-end',
  'lock',
  'answer',
  'correct',
  'wrong',
  'board',
  'stage',
  'final',
  'offline',
] as const
export type SoundSlot = (typeof SOUND_SLOTS)[number]

/** Yuva → `theme.assets` anahtarı. */
export function slotAssetKey(slot: SoundSlot): string {
  return `sound_${slot.replace('-', '_')}`
}

/** Geçişleri karşılaştırmak için durumdan çıkarılan hafif özet. */
export interface SoundSnapshot {
  status: string
  version: number
  stageOrdinal: number | null
  connectedCount: number
  answeredCount: number
  /** `revealed`'da en az bir grup doğru şıkkı seçti mi. */
  anyCorrect: boolean
  finalStage: boolean
  /** "O mu bu mu": geçerli eşleşmenin kazananı (beraberlikte null); başka soruda alan yoktur. */
  winner?: string | null
  champion?: boolean
}

export function snapshotOf(state: DisplayState): SoundSnapshot | null {
  const session = state.session
  if (session === null) return null
  const correctIds = correctIdsOf(state.question)
  const stage = stageOf(state)
  const versus = state.question?.versus
  const match = versus === undefined ? undefined : currentMatch(versus)
  return {
    status: session.status,
    version: session.version,
    stageOrdinal: stage?.ordinal ?? null,
    connectedCount: state.teams.filter((team) => team.connected === true).length,
    answeredCount: state.teams.filter((team) => team.answered === true).length,
    anyCorrect: state.teams.some((team) => team.option_id !== undefined && correctIds.includes(team.option_id)),
    finalStage: stage?.isLast === true,
    ...(versus !== undefined && match !== undefined ? { winner: match.winner_entry_id, champion: match.winner_entry_id !== null && isFinalMatch(match, versus.matches) } : {}),
    ...(state.champion !== undefined ? { champion: true } : {}),
  }
}

/**
 * İki özet arasındaki geçişin çalacağı yuvalar. Yalnızca ileri geçişlerde (daha yeni `version`)
 * ve durum/sayı gerçekten değiştiğinde çalar; yeniden bağlanmada geriye dönük ses yoktur (DESIGN §7.2).
 * `paused`, `aborted` ve `host_connected: false` için ses yoktur.
 */
export function detectSlots(prev: SoundSnapshot | null, next: SoundSnapshot | null): SoundSlot[] {
  if (prev === null || next === null) return []
  if (next.version < prev.version) return []
  const out: SoundSlot[] = []
  const entered = next.status !== prev.status

  if (next.status === 'lobby' && next.connectedCount > prev.connectedCount && prev.status === 'lobby') {
    out.push('join')
  }
  if (next.status === 'lobby' && entered && prev.stageOrdinal !== null && next.stageOrdinal !== prev.stageOrdinal) {
    out.push('stage')
  }
  // Oylamada ses kazanan belli olunca çalar: açılışta ya da beraberlik karara bağlanınca.
  if (next.status === 'revealed' && next.winner !== undefined) {
    return next.winner !== null && (entered || prev.winner === null) ? [next.champion === true ? 'final' : 'correct'] : []
  }
  if (!entered) {
    if (next.status === 'answering' && next.answeredCount > prev.answeredCount) out.push('answer')
    return out
  }
  switch (next.status) {
    case 'question_shown':
      out.push('question')
      break
    case 'answering':
      out.push('start')
      break
    case 'locked':
      out.push('lock')
      break
    case 'revealed':
      out.push(next.anyCorrect ? 'correct' : 'wrong')
      break
    case 'scoreboard':
    case 'stage_results':
      // Şampiyon ekranda kalıyorsa tablo açılmaz, sesi de çalmaz.
      if (next.champion !== true) out.push('board')
      break
    case 'finished':
      out.push(next.finalStage ? 'final' : 'stage')
      break
    default:
      break
  }
  return out
}
