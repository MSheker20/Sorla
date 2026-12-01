import { useState } from 'react'

import type { HostState } from '@/api/types'
import { useCountdown } from '@/hooks/useLiveState'
import { timerAnnouncement } from '@/lib/announce'

/** Duyurulan durumlar (h2 başlığı durum değişince yeniden kurulur; ekran okuyucu söylemez). */
const ANNOUNCED = new Set(['question_shown', 'answering', 'paused', 'locked', 'revealed', 'scoreboard', 'stage_results'])

export interface HostSnap {
  sessionId: string | null
  status: string | null
  secs: number | null
  timeUpSaid: boolean
}

export type HostAnnouncement =
  | { kind: 'state'; status: string }
  | { kind: 'remaining'; seconds: number }
  | { kind: 'time_up' }

/** Tek duyuru üretir. İlk yükleme ve oturum değişimi sessizdir; yalnız geçişler söylenir. */
export function hostAnnouncement(
  prev: HostSnap | null,
  next: HostSnap,
): { announcement: HostAnnouncement | null; timeUpSaid: boolean } {
  const timeUpSaid = next.timeUpSaid
  if (prev === null || prev.sessionId !== next.sessionId || next.status === null) {
    return { announcement: null, timeUpSaid }
  }
  if (prev.status !== next.status) {
    if (!ANNOUNCED.has(next.status)) return { announcement: null, timeUpSaid }
    // Süre bitişi zaten "Süre doldu" diye söylendiyse "Kilitli" duyurusu çift konuşma olur.
    if (next.status === 'locked' && prev.status === 'answering' && timeUpSaid) {
      return { announcement: null, timeUpSaid }
    }
    return { announcement: { kind: 'state', status: next.status }, timeUpSaid }
  }
  const tick = timerAnnouncement(prev.secs, next.secs)
  if (tick?.kind === 'time_up') return { announcement: { kind: 'time_up' }, timeUpSaid: true }
  if (tick?.kind === 'remaining') return { announcement: { kind: 'remaining', seconds: tick.seconds }, timeUpSaid }
  return { announcement: null, timeUpSaid }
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
  const next: HostSnap = {
    sessionId,
    status,
    secs: status === 'answering' && ms !== null ? Math.ceil(ms / 1000) : null,
    timeUpSaid: prev !== null && prev.sessionId === sessionId && status !== 'answering' ? prev.timeUpSaid : false,
  }
  // Yeni "answering" turunda bayrak sıfırlanır (yeniden açılan süre).
  if (prev !== null && prev.status !== 'answering' && status === 'answering') next.timeUpSaid = false
  else if (prev !== null && status === 'answering') next.timeUpSaid = prev.timeUpSaid

  if (prev === null || prev.sessionId !== next.sessionId || prev.status !== next.status || prev.secs !== next.secs) {
    const { announcement, timeUpSaid } = hostAnnouncement(prev, next)
    setHeld({
      snap: { ...next, timeUpSaid },
      announcement: announcement ?? held.announcement,
      nonce: announcement === null ? held.nonce : held.nonce + 1,
    })
  }
  return held
}
