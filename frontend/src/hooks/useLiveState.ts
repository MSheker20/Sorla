import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { getDisplayState, getHostState, getPlayState, isApiError } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'
import { getToken, subscribeSession, type SessionRole } from '@/api/session'
import type { DisplayState, HostState, PlayState } from '@/api/types'
import { startSse } from '@/lib/sse'

/** SSE bağlı değilken display/play durum ucunu çekme aralığı (PC §7.4 güvenlik ağı). */
export const FALLBACK_POLL_MS = 5_000
/** Yanıtsız kalan durum isteği kesilip yinelenir: telefon ölü bağlantıda süresiz beklemesin. */
export const STATE_TIMEOUT_MS = 4_000
const STATE_RETRIES = 2
/** Verinin varış anı ile ölçümün aynı isteğe ait sayıldığı en büyük fark. */
const SAME_FETCH_MS = 100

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

/** Ağ hatası, zaman aşımı ve 5xx hemen yinelenir; diğer 4xx yanıtları kesindir. */
export function shouldRetryState(failures: number, err: Error): boolean {
  return failures < STATE_RETRIES && (!isApiError(err) || err.status === 0 || err.status >= 500)
}

/**
 * Arka arkaya gelen olayları tek sıraya dizer: süren istek iptal edilmez, bitince bir kez daha çekilir.
 * İptal edilseydi, her cevapta olay gelirken gidiş dönüşü olay aralığından uzun telefon hiç yanıt alamazdı.
 */
export function createRefresher(fetchOnce: () => Promise<unknown>): () => void {
  let running = false
  let again = false
  return () => {
    again = true
    if (running) return
    running = true
    void (async () => {
      while (again) {
        again = false
        await fetchOnce().catch(() => undefined)
      }
      running = false
    })()
  }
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

  const [timing, setTiming] = useState({ at: 0, rtt: 0 })

  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const ctl = new AbortController()
      const abort = (): void => {
        ctl.abort()
      }
      signal.addEventListener('abort', abort)
      const timer = setTimeout(abort, STATE_TIMEOUT_MS)
      const sentAt = Date.now()
      try {
        const data = await queryFn(ctl.signal)
        const at = Date.now()
        setTiming({ at, rtt: at - sentAt })
        return data
      } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
      }
    },
    enabled,
    // Akış açıkken de son çekim hatalıysa yoklanır: yeni olay gelmezse ekran eski/hata durumunda kalırdı.
    refetchInterval: (q) => (poll && (!connected || q.state.status === 'error') ? FALLBACK_POLL_MS : false),
    retry: shouldRetryState,
    retryDelay: (n) => 300 * 2 ** n * (0.8 + Math.random() * 0.4),
  })

  useEffect(() => {
    if (!enabled) return undefined
    const refresh = createRefresher(() => queryClient.invalidateQueries({ queryKey: keyRef.current }))
    const stop = startSse({
      role,
      onChanged: refresh,
      onOpen: () => {
        setConnected(true)
        refresh()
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

  // `remaining_ms` yanıt yola çıkarken doğruydu: çapa, gidiş dönüşün yarısı kadar geriye alınır.
  const lag = Math.abs(query.dataUpdatedAt - timing.at) < SAME_FETCH_MS ? timing.rtt / 2 : 0
  const receivedAt = query.dataUpdatedAt - lag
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
