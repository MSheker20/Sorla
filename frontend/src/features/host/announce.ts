import { useState } from 'react'

import type { HostState } from '@/api/types'
import { useCountdown } from '@/hooks/useLiveState'
import { trackTimerAnnouncement } from '@/lib/announce'

import { versusOf } from './hostLogic'

/** Duyurulan durumlar (h2 başlığı durum değişince yeniden kurulur; ekran okuyucu söylemez). */
const ANNOUNCED = new Set(['question_shown', 'answering', 'paused', 'locked', 'revealed', 'scoreboard', 'stage_results'])

export interface HostSnap {
  sessionId: string | null
  status: string | null
  secs: number | null
  timeUpSaid: boolean
  /** Bu tur için söylenmiş süre eşikleri (yeniden çekim zıplamasında aynı eşik tekrar okunmaz). */
  spoken: readonly number[]
  /** "O mu bu mu" sonucu: 'tie' ya da kazanan girişin kimliği; durum değişmeden de değişebilir (kura). */
  outcome?: string | null
}

export type HostAnnouncement =
  | { kind: 'state'; status: string }
  | { kind: 'remaining'; seconds: number }
  | { kind: 'time_up' }
  | { kind: 'versus'; outcome: string }

/** Tek duyuru üretir. İlk yükleme ve oturum değişimi sessizdir; yalnız geçişler söylenir. */
export function hostAnnouncement(
  prev: HostSnap | null,
  next: HostSnap,
): { announcement: HostAnnouncement | null; timeUpSaid: boolean; spoken: readonly number[] } {
  const timeUpSaid = next.timeUpSaid
  const spoken = next.spoken
  if (prev === null || prev.sessionId !== next.sessionId || next.status === null) {
    return { announcement: null, timeUpSaid, spoken }
  }
  if (next.outcome != null && (prev.status !== next.status || prev.outcome !== next.outcome)) {
    return { announcement: { kind: 'versus', outcome: next.outcome }, timeUpSaid, spoken }
  }
  if (prev.status !== next.status) {
    if (!ANNOUNCED.has(next.status)) return { announcement: null, timeUpSaid, spoken }
    // Süre bitişi zaten "Süre doldu" diye söylendiyse "Kilitli" duyurusu çift konuşma olur.
    if (next.status === 'locked' && prev.status === 'answering' && timeUpSaid) {
      return { announcement: null, timeUpSaid, spoken }
    }
    return { announcement: { kind: 'state', status: next.status }, timeUpSaid, spoken }
  }
  const tracked = trackTimerAnnouncement(spoken, prev.secs, next.secs)
  const tick = tracked.announcement
  if (tick?.kind === 'time_up') return { announcement: { kind: 'time_up' }, timeUpSaid: true, spoken: tracked.spoken }
  if (tick?.kind === 'remaining') {
    return { announcement: { kind: 'remaining', seconds: tick.seconds }, timeUpSaid, spoken: tracked.spoken }
  }
  return { announcement: null, timeUpSaid, spoken: tracked.spoken }
}

export interface HostAnnouncerState {
  snap: HostSnap | null
  announcement: HostAnnouncement | null
  nonce: number
}

/** HostPanel'de (kalıcı) çağrılır; önceki özet render sırasında karşılaştırılır. */
export function useHostAnnouncement(state: HostState | undefined, receivedAt: number): HostAnnouncerState {
  const session = state?.session ?? null
  const ms = useCountdown(session?.status === 'answering' ? session.remaining_ms : null, receivedAt)
  const [held, setHeld] = useState<HostAnnouncerState>({ snap: null, announcement: null, nonce: 0 })

  const prev = held.snap
  const sessionId = session?.id ?? null
  const status = session?.status ?? null
  const versus = state === undefined || status !== 'revealed' ? null : versusOf(state)
  const next: HostSnap = {
    outcome: versus === null ? null : (versus.match.winner_entry_id ?? 'tie'),
    sessionId,
    status,
    secs: status === 'answering' && ms !== null ? Math.ceil(ms / 1000) : null,
    timeUpSaid: prev !== null && prev.sessionId === sessionId && status !== 'answering' ? prev.timeUpSaid : false,
    spoken: prev !== null && prev.sessionId === sessionId ? prev.spoken : [],
  }
  // Yeni "answering" turunda bayrak ve söylenmiş eşikler sıfırlanır (yeniden açılan süre).
  if (prev !== null && prev.status !== 'answering' && status === 'answering') {
    next.timeUpSaid = false
    // Duraklatmadan devam eden süre aynı turdur: eşikler korunur.
    if (prev.status !== 'paused') next.spoken = []
  } else if (prev !== null && status === 'answering') next.timeUpSaid = prev.timeUpSaid

  if (prev === null || prev.sessionId !== next.sessionId || prev.status !== next.status || prev.secs !== next.secs || prev.outcome !== next.outcome) {
    const { announcement, timeUpSaid, spoken } = hostAnnouncement(prev, next)
    setHeld({
      snap: { ...next, timeUpSaid, spoken },
      announcement: announcement ?? held.announcement,
      nonce: announcement === null ? held.nonce : held.nonce + 1,
    })
  }
  return held
}
