import { useState } from 'react'

import type { PlayState } from '@/api/types'
import { trackTimerAnnouncement } from '@/lib/announce'
import { useCountdown } from '@/hooks/useLiveState'

import { findOwnRow, isVoteOnly } from './own'

export const QUESTION_STATUSES = new Set(['question_shown', 'answering', 'paused', 'locked', 'revealed'])
const STANDINGS_STATUSES = new Set(['scoreboard', 'stage_results', 'finished'])

/** Duyuru kararına giren, değişimi izlenen özet (saat kararı yalnız duyuru içindir). */
export interface PlaySnap {
  sqId: string | null
  status: string | null
  /** Tam kalan saniye; yalnız `answering` iken. */
  secs: number | null
  /** Bu soru için "Süre doldu" söylendi mi (kilit durumuyla çift duyuruyu önler). */
  timeUpSaid: boolean
  /** Bu soru için söylenmiş süre eşikleri (aynı eşik, yeniden çekim zıplamasında tekrar okunmaz). */
  spoken: readonly number[]
  /** "O mu bu mu": oylanan eşleşme ve sonucu; soru ve durum aynı kalırken değişebilir. */
  match?: string | null
  /** Büyük final: puanlar kapalı; oyun bittikten sonra birinci açılınca düşer. */
  closed?: boolean
  winner?: string | null
}

export type AnnounceKey =
  | 'announce.new_question'
  | 'announce.timer_started'
  | 'announce.remaining'
  | 'announce.time_up'
  | 'announce.result_correct'
  | 'announce.result_correct_no_points'
  | 'announce.result_correct_closed'
  | 'banner.no_answer'
  | 'closed.title'
  | 'closed.won'
  | 'announce.result_wrong'
  | 'announce.result_wrong_penalty'
  | 'announce.result_no_answer'
  | 'announce.result_no_points'
  | 'announce.standings'
  | 'versus.waiting'
  | 'versus.won'
  | 'versus.lost'
  | 'versus.tie'
  | 'versus.winner'
  | 'waiting.slide'
  | 'stage.competition_finished'

export interface Announcement {
  key: AnnounceKey
  options?: Record<string, number | string>
}

function snapOf(state: PlayState, secs: number | null, prev: PlaySnap | null): PlaySnap {
  const status = state.session?.status ?? null
  const sqId = status !== null && QUESTION_STATUSES.has(status) ? (state.question?.sq_id ?? null) : null
  const same = prev !== null && prev.sqId === sqId
  const reopens = prev !== null && reopened(prev.status, status)
  return {
    sqId,
    status,
    match: state.question?.versus?.match_id ?? null,
    winner: state.question?.versus?.winner_entry_id ?? null,
    closed: state.session?.scores_closed === true,
    secs: status === 'answering' ? secs : null,
    timeUpSaid: prev !== null && same && !reopens ? prev.timeUpSaid : false,
    spoken: prev !== null && same && !reopens ? prev.spoken : [],
  }
}

/** Süre yeniden başladı mı (kilit/cevap sonrası tekrar açıldı)? Duraklatmadan devam eden süre sayılmaz. */
function reopened(from: string | null, to: string | null): boolean {
  return to === 'answering' && from !== 'answering' && from !== 'paused'
}

function resultAnnouncement(state: PlayState): Announcement {
  const versus = state.question?.versus
  if (versus !== undefined) {
    const winner = state.question?.options.find((o) => o.id === versus.winner_entry_id)
    if (winner === undefined) return { key: 'versus.tie' }
    if (state.my_answer === null) return { key: 'versus.winner', options: { letter: winner.label } }
    return { key: state.my_answer.option_id === winner.id ? 'versus.won' : 'versus.lost' }
  }
  const answer = state.my_answer
  const delta = state.my_delta ?? 0
  if (state.session?.scores_closed === true) {
    return { key: answer === null ? 'banner.no_answer' : answer.correct === true ? 'announce.result_correct_closed' : 'announce.result_wrong' }
  }
  if (answer === null) return { key: 'announce.result_no_answer' }
  if (answer.correct === true) {
    return delta > 0
      ? { key: 'announce.result_correct', options: { count: delta } }
      : { key: 'announce.result_correct_no_points' }
  }
  if (answer.correct === false) {
    return delta < 0
      ? { key: 'announce.result_wrong_penalty', options: { count: Math.abs(delta) } }
      : { key: 'announce.result_wrong' }
  }
  return { key: 'announce.result_no_points' }
}

function standingsAnnouncement(state: PlayState): Announcement | null {
  if (state.session?.scores_closed === true) return { key: state.session.status === 'finished' ? 'waiting.slide' : 'closed.title' }
  if (state.won === true) return { key: 'closed.won' }
  if (isVoteOnly(state)) return { key: state.session?.status === 'finished' ? 'stage.competition_finished' : 'waiting.slide' }
  const own = findOwnRow(state)
  if (own === undefined) return null
  return {
    key: 'announce.standings',
    options: { rank: own.rank, teams: state.scoreboard.length, count: own.total },
  }
}

/**
 * Önceki ve şimdiki özetten TEK duyuru üretir (yoksa null). Geri sayımın her saniyesi
 * söylenmez; yalnız yeni soru, durum geçişleri, 10/5 sn eşiği ve süre bitişi konuşulur.
 */
export function playAnnouncement(
  prev: PlaySnap | null,
  next: PlaySnap,
  state: PlayState,
): { announcement: Announcement | null; timeUpSaid: boolean; spoken: readonly number[] } {
  const timeUpSaid = next.timeUpSaid
  const spoken = next.spoken
  const status = next.status
  // İlk karede (sayfa yenileme) ve yarışmacı ekranı kapalıyken konuşulmaz; özet yine de izlenir.
  if (status === null || prev === null || state.session?.players_disabled === true) {
    return { announcement: null, timeUpSaid, spoken }
  }

  if (next.sqId !== null && next.sqId !== prev.sqId) {
    if (status === 'revealed') return { announcement: resultAnnouncement(state), timeUpSaid, spoken }
    const q = state.question
    return {
      announcement:
        q === undefined ? null : { key: 'announce.new_question', options: { ordinal: q.ordinal, total: q.total } },
      timeUpSaid,
      spoken,
    }
  }

  if (status === 'revealed' && prev.status === status && (prev.winner ?? null) !== (next.winner ?? null)) {
    return { announcement: resultAnnouncement(state), timeUpSaid, spoken }
  }

  if (prev.status !== status) {
    if (status === 'question_shown' && next.match != null) return { announcement: { key: 'versus.waiting' }, timeUpSaid, spoken }
    if (status === 'answering') return { announcement: { key: 'announce.timer_started' }, timeUpSaid, spoken }
    if (status === 'locked') {
      if (timeUpSaid) return { announcement: null, timeUpSaid, spoken }
      return { announcement: { key: 'announce.time_up' }, timeUpSaid: true, spoken }
    }
    if (status === 'revealed') return { announcement: resultAnnouncement(state), timeUpSaid, spoken }
    if (STANDINGS_STATUSES.has(status)) return { announcement: standingsAnnouncement(state), timeUpSaid, spoken }
    return { announcement: null, timeUpSaid, spoken }
  }

  // Birinci ekranda açıldı: durum aynı kalır, telefon kendi sonucunu gösterir.
  if (status === 'finished' && prev.closed === true && next.closed !== true) return { announcement: standingsAnnouncement(state), timeUpSaid, spoken }

  if (prev.sqId === next.sqId) {
    const tracked = trackTimerAnnouncement(spoken, prev.secs, next.secs)
    const tick = tracked.announcement
    if (tick?.kind === 'time_up') {
      return { announcement: { key: 'announce.time_up' }, timeUpSaid: true, spoken: tracked.spoken }
    }
    if (tick?.kind === 'remaining') {
      return {
        announcement: { key: 'announce.remaining', options: { count: tick.seconds } },
        timeUpSaid,
        spoken: tracked.spoken,
      }
    }
    return { announcement: null, timeUpSaid, spoken: tracked.spoken }
  }
  return { announcement: null, timeUpSaid, spoken }
}

export interface PlayAnnouncerState {
  snap: PlaySnap | null
  announcement: Announcement | null
  nonce: number
}

/**
 * Kalıcı bir bileşende çağrılır (PlayScreen). Önceki özet state'te tutulur ve render sırasında
 * karşılaştırılır (effect + setState yok). Geri sayımı kendisi çizer; yalnız saniyeyi kullanır.
 */
export function usePlayAnnouncement(state: PlayState, receivedAt: number): PlayAnnouncerState {
  const session = state.session
  const ms = useCountdown(session?.status === 'answering' ? session.remaining_ms : null, receivedAt)
  const secs = ms === null ? null : Math.ceil(ms / 1000)
  const [held, setHeld] = useState<PlayAnnouncerState>({ snap: null, announcement: null, nonce: 0 })

  const next = snapOf(state, secs, held.snap)
  const prev = held.snap
  if (
    prev === null ||
    prev.sqId !== next.sqId ||
    prev.status !== next.status ||
    prev.secs !== next.secs ||
    prev.winner !== next.winner ||
    prev.closed !== next.closed
  ) {
    const { announcement, timeUpSaid, spoken } = playAnnouncement(prev, next, state)
    setHeld({
      snap: { ...next, timeUpSaid, spoken },
      announcement: announcement ?? held.announcement,
      nonce: announcement === null ? held.nonce : held.nonce + 1,
    })
  }
  return held
}
