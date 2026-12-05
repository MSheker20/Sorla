import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { getDisplayState, getHostState, getPlayState } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'
import { getToken, subscribeSession, type SessionRole } from '@/api/session'
import type { DisplayState, HostState, PlayState } from '@/api/types'
import { startSse } from '@/lib/sse'

/** SSE bağlı değilken display/play durum ucunu çekme aralığı (PC §7.4 güvenlik ağı). */
export const FALLBACK_POLL_MS = 5_000

export interface LiveStateOptions<T> {
  role: SessionRole
  queryKey: QueryKey
  queryFn: (signal: AbortSignal) => Promise<T>
  /** false: sorgu ve akış kapalı (ör. token yokken). */
  enabled?: boolean
  /** Bağlı değilken yoklama (varsayılan: host dışı roller için açık). */
  pollWhenDisconnected?: boolean
}

export interface LiveState<T> {
  data: T | undefined
  error: Error | null
  isPending: boolean
  /** SSE akışı şu an açık mı. */
  connected: boolean
  /** `revoked` ya da 401 ile oturum düştü; giriş ekranına dönülmeli. */
  revoked: boolean
  /** server_now - sorgunun alındığı istemci saati (ms). Yalnızca görsel hizalama içindir. */
  serverOffsetMs: number | null
  /** Verinin alındığı istemci zamanı (ms); useCountdown'a çapa. */
  receivedAt: number
}

/** Sunucu saatiyle istemci saati farkı. İstemci saati hiçbir karara girmez. */
export function estimateServerOffset(serverNow: string, receivedAtMs: number): number | null {
  const t = Date.parse(serverNow)
  return Number.isNaN(t) ? null : t - receivedAtMs
}

/** Çapadan itibaren kalan süre; negatif olmaz. `now` çapadan önceyse çapa alınır. */
export function computeRemaining(anchorMs: number, remainingMs: number, nowMs: number): number {
  return Math.max(0, anchorMs + remainingMs - Math.max(nowMs, anchorMs))
}

function hasServerNow(v: unknown): v is { server_now: string } {
  return typeof v === 'object' && v !== null && 'server_now' in v && typeof v.server_now === 'string'
}

/**
 * Durumu TanStack Query ile çeker; SSE `changed` gelince (v aynı olsa da) ve her (yeniden)
 * bağlanmada yeniden çeker. `revoked`'da oturum silinir ve `revoked: true` döner.
 */
export function useLiveState<T>(opts: LiveStateOptions<T>): LiveState<T> {
  const { role, queryKey, queryFn } = opts
  const queryClient = useQueryClient()
  const [connected, setConnected] = useState(false)
  const [revoked, setRevoked] = useState(false)
  const hasToken = useSyncExternalStore(
    (onChange) => subscribeSession(onChange),
    () => getToken(role) !== null,
  )
  const keyRef = useRef(queryKey)
  useEffect(() => {
    keyRef.current = queryKey
  })

  const enabled = (opts.enabled ?? true) && hasToken && !revoked
  const poll = opts.pollWhenDisconnected ?? role !== 'host'

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => queryFn(signal),
    enabled,
    // Akış açıkken de son çekim hatalıysa yoklanır: retry yok, yeni olay gelmezse ekran eski/hata durumunda kalırdı.
    refetchInterval: (q) => (poll && (!connected || q.state.status === 'error') ? FALLBACK_POLL_MS : false),
    retry: false,
  })

  useEffect(() => {
    if (!enabled) return undefined
    const stop = startSse({
      role,
      onChanged: () => {
        void queryClient.invalidateQueries({ queryKey: keyRef.current })
      },
      onOpen: () => {
        setConnected(true)
        void queryClient.invalidateQueries({ queryKey: keyRef.current })
      },
      onDisconnect: () => {
        setConnected(false)
      },
      onRevoked: () => {
        setConnected(false)
        setRevoked(true)
      },
    })
    return () => {
      stop()
      setConnected(false)
    }
  }, [enabled, role, queryClient])

  const receivedAt = query.dataUpdatedAt
  const serverOffsetMs = hasServerNow(query.data) ? estimateServerOffset(query.data.server_now, receivedAt) : null

  return {
    data: query.data,
    error: query.error,
    isPending: query.isPending,
    connected,
    revoked,
    serverOffsetMs,
    receivedAt,
  }
}

export function usePlayState(lang?: string): LiveState<PlayState> {
  return useLiveState<PlayState>({
    role: 'play',
    queryKey: liveKeys.play(lang),
    queryFn: (signal) => getPlayState(lang, signal),
  })
}

export function useDisplayState(): LiveState<DisplayState> {
  return useLiveState<DisplayState>({
    role: 'display',
    queryKey: liveKeys.display(),
    queryFn: (signal) => getDisplayState(signal),
  })
}

export function useHostState(): LiveState<HostState> {
  return useLiveState<HostState>({
    role: 'host',
    queryKey: liveKeys.host(),
    queryFn: (signal) => getHostState(signal),
  })
}

/**
 * Sunucunun verdiği `remaining_ms` değerinden görsel geri sayım. Çapa = verinin alındığı an;
 * istemci saati yalnızca çizim içindir, hiçbir karar vermez (kesin karar sunucudadır).
 * `remainingMs` null/undefined ise null döner.
 */
export function useCountdown(
  remainingMs: number | null | undefined,
  receivedAt: number,
  tickMs = 250,
): number | null {
  const [now, setNow] = useState(receivedAt)
  const active = remainingMs !== null && remainingMs !== undefined

  useEffect(() => {
    if (!active) return undefined
    const id = setInterval(() => {
      setNow(Date.now())
    }, tickMs)
    return () => {
      clearInterval(id)
    }
  }, [active, tickMs, receivedAt, remainingMs])

  if (remainingMs === null || remainingMs === undefined) return null
  return computeRemaining(receivedAt, remainingMs, now)
}
