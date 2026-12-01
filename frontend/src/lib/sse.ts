// fetch + ReadableStream tabanlı SSE okuyucu (EventSource Authorization başlığı gönderemez; PC §7).
// Yalnızca `changed {"v":n}` ve `revoked {"reason"}` olayları anlamlıdır; `: ping` yok sayılır.
import { clearSession, getToken, type SessionRole } from '@/api/session'

export const SSE_PATHS: Record<SessionRole, string> = {
  host: '/api/v1/host/game/events',
  display: '/api/v1/display/events',
  play: '/api/v1/play/events',
}

/** İstemci akışı 45 sn bayt görmezse kendisi yeniden kurar (PC §7.4). */
export const SSE_IDLE_TIMEOUT_MS = 45_000
export const BACKOFF_BASE_MS = 500
export const BACKOFF_MAX_MS = 8_000
export const STREAM_LIMIT_BASE_MS = 10_000
export const STREAM_LIMIT_MAX_MS = 60_000
const JITTER = 0.2
/** Bundan kısa yaşayan temiz kapanış "ömür sonu" sayılmaz; geri çekilme uygulanır. */
const MIN_HEALTHY_STREAM_MS = 1_000

export interface SseMessage {
  event: string
  data: string
  id: string | null
}

export interface SseParser {
  push(chunk: string): void
  /** Akış bitince yarım kalan olay atılır (boş satırla bitmemiş olay tamamlanmış sayılmaz). */
  reset(): void
}

/** SSE metin akışı ayrıştırıcısı: parça sınırından bağımsız; \n, \r\n, \r; çok satırlı data; yorumlar yok sayılır. */
export function createSseParser(onMessage: (msg: SseMessage) => void): SseParser {
  let buffer = ''
  let event = ''
  let data: string[] = []
  let id: string | null = null
  let skipLf = false

  function dispatch(): void {
    if (data.length > 0) {
      onMessage({ event: event === '' ? 'message' : event, data: data.join('\n'), id })
    }
    event = ''
    data = []
    id = null
  }

  function line(l: string): void {
    if (l === '') {
      dispatch()
      return
    }
    if (l.startsWith(':')) return
    const idx = l.indexOf(':')
    const field = idx === -1 ? l : l.slice(0, idx)
    let value = idx === -1 ? '' : l.slice(idx + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') event = value
    else if (field === 'data') data.push(value)
    else if (field === 'id') id = value
  }

  return {
    push(chunk: string): void {
      let text = chunk
      if (skipLf && text.startsWith('\n')) text = text.slice(1)
      skipLf = false
      buffer += text
      let start = 0
      for (let i = 0; i < buffer.length; i++) {
        const ch = buffer[i]
        if (ch !== '\n' && ch !== '\r') continue
        line(buffer.slice(start, i))
        if (ch === '\r') {
          if (buffer[i + 1] === '\n') i++
          else if (i + 1 === buffer.length) skipLf = true
        }
        start = i + 1
      }
      buffer = buffer.slice(start)
    },
    reset(): void {
      buffer = ''
      event = ''
      data = []
      id = null
      skipLf = false
    },
  }
}

/** 0,5s → 8s tavan, ±%20 sapma (PC §7.4). attempt 0'dan başlar. */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const exp = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.min(attempt, 16))
  return Math.min(BACKOFF_MAX_MS, Math.round(exp * (1 + (random() * 2 - 1) * JITTER)))
}

/** 503 stream_limit için daha uzun bekleme: 10s → 60s tavan. */
export function streamLimitDelay(attempt: number, random: () => number = Math.random): number {
  const exp = Math.min(STREAM_LIMIT_MAX_MS, STREAM_LIMIT_BASE_MS * 2 ** Math.min(attempt, 16))
  return Math.min(STREAM_LIMIT_MAX_MS, Math.round(exp * (1 + (random() * 2 - 1) * JITTER)))
}

export interface SseOptions {
  role: SessionRole
  /** Her `changed` olayında (v aynı olsa bile). */
  onChanged: (v: number) => void
  /** Akış (yeniden) açıldığında; çağıran durum ucunu çekerek kaçırılan olayı telafi eder. */
  onOpen?: () => void
  /** Akış kopunca / bağlanma denemesi sürerken. */
  onDisconnect?: () => void
  /** `revoked` ya da 401: oturum silinmiştir, yeniden bağlanılmaz. */
  onRevoked?: (reason: string) => void
  /** Test enjeksiyonları. */
  fetchImpl?: typeof fetch
  random?: () => number
  url?: string
  /** Görünürlük/ağ olaylarının dinleneceği hedefler (varsayılan: `document`, `window`). */
  visibilityTarget?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'> | null
  networkTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null
}

interface ChangedPayload {
  v: number
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function readChanged(text: string): ChangedPayload | null {
  const j = parseJson(text)
  if (typeof j === 'object' && j !== null && 'v' in j && typeof j.v === 'number') return { v: j.v }
  return null
}

function readReason(text: string): string {
  const j = parseJson(text)
  if (typeof j === 'object' && j !== null && 'reason' in j && typeof j.reason === 'string') return j.reason
  return 'revoked'
}

async function readErrorCode(res: Response): Promise<string | null> {
  try {
    const j: unknown = JSON.parse(await res.text())
    if (typeof j === 'object' && j !== null && 'error' in j && typeof j.error === 'string') return j.error
  } catch {
    // gövde okunamadı
  }
  return null
}

/** Akışı başlatır; dönen işlev AbortController ile her şeyi temizler. */
export function startSse(opts: SseOptions): () => void {
  const doFetch = opts.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init))
  const random = opts.random ?? Math.random
  const url = opts.url ?? SSE_PATHS[opts.role]
  const root = new AbortController()
  let timer = null as ReturnType<typeof setTimeout> | null
  let attempt = 0
  let limitAttempt = 0
  let lastLivedMs = 0
  /** Açık (ya da açılmakta olan) bağlantının iptali; bağlantı yoksa null. */
  let abortCurrent = null as (() => void) | null
  /** Bekleyen geri çekilmeyi hemen bitirir; bekleme yoksa null. */
  let wakeWait = null as (() => void) | null
  /** Görünür olma / ağ geri gelme: geri çekilmesiz hemen yeniden bağlan (PC E11). */
  let kicked = false

  function wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (root.signal.aborted) {
        resolve()
        return
      }
      const done = (): void => {
        if (timer !== null) clearTimeout(timer)
        timer = null
        wakeWait = null
        root.signal.removeEventListener('abort', done)
        resolve()
      }
      timer = setTimeout(done, ms)
      wakeWait = done
      root.signal.addEventListener('abort', done)
    })
  }

  /**
   * Sekme yeniden görünür olunca ya da ağ geri gelince akış yeniden kurulur (PC E11): telefon
   * kilitliyken bağlantı sessizce ölmüş olabilir; 45 sn beklemek yerine hemen bağlanılır ve
   * onOpen ile durum çekilir. Geri çekilme sayaçları sıfırlanır.
   */
  function kick(): void {
    if (root.signal.aborted) return
    kicked = true
    attempt = 0
    limitAttempt = 0
    if (wakeWait !== null) wakeWait()
    else abortCurrent?.()
  }

  function revoke(reason: string): void {
    clearSession(opts.role)
    opts.onRevoked?.(reason)
  }

  type Outcome =
    | { kind: 'ended'; livedMs: number }
    | { kind: 'error' }
    | { kind: 'stream_limit' }
    | { kind: 'revoked' }

  async function connectOnce(): Promise<Outcome> {
    const token = getToken(opts.role)
    if (token === null) {
      revoke('unauthorized')
      return { kind: 'revoked' }
    }
    const conn = new AbortController()
    const abortConn = (): void => {
      conn.abort()
    }
    root.signal.addEventListener('abort', abortConn)
    abortCurrent = abortConn
    let idle = null as ReturnType<typeof setTimeout> | null
    const armIdle = (): void => {
      if (idle !== null) clearTimeout(idle)
      idle = setTimeout(abortConn, SSE_IDLE_TIMEOUT_MS)
    }
    const startedAt = Date.now()
    let openedAt = null as number | null
    try {
      armIdle()
      const res = await doFetch(url, {
        method: 'GET',
        headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: conn.signal,
      })
      if (res.status === 401) {
        revoke('unauthorized')
        return { kind: 'revoked' }
      }
      if (res.status === 503 && (await readErrorCode(res)) === 'stream_limit') return { kind: 'stream_limit' }
      if (!res.ok || res.body === null) return { kind: 'error' }

      openedAt = Date.now()
      opts.onOpen?.()
      const revokedBox: { reason: string | null } = { reason: null }
      const parser = createSseParser((msg) => {
        if (msg.event === 'changed') {
          const payload = readChanged(msg.data)
          if (payload) opts.onChanged(payload.v)
        } else if (msg.event === 'revoked') {
          revokedBox.reason = readReason(msg.data)
        }
      })
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        armIdle()
        parser.push(decoder.decode(value, { stream: true }))
        if (revokedBox.reason !== null) {
          await reader.cancel()
          revoke(revokedBox.reason)
          return { kind: 'revoked' }
        }
      }
      parser.reset()
      lastLivedMs = Date.now() - startedAt
      return { kind: 'ended', livedMs: lastLivedMs }
    } catch {
      lastLivedMs = openedAt === null ? 0 : Date.now() - openedAt
      return { kind: 'error' }
    } finally {
      if (idle !== null) clearTimeout(idle)
      if (abortCurrent === abortConn) abortCurrent = null
      root.signal.removeEventListener('abort', abortConn)
      conn.abort()
    }
  }

  function stopped(): boolean {
    return root.signal.aborted
  }

  async function loop(): Promise<void> {
    while (!stopped()) {
      const outcome = await connectOnce()
      if (stopped() || outcome.kind === 'revoked') return
      opts.onDisconnect?.()
      if (lastLivedMs >= MIN_HEALTHY_STREAM_MS) {
        // Akış sağlıklı yaşadı: geri çekilme sayaçları sıfırlanır.
        attempt = 0
        limitAttempt = 0
      }
      lastLivedMs = 0
      if (kicked) {
        kicked = false
        continue
      }
      if (outcome.kind === 'ended' && outcome.livedMs >= MIN_HEALTHY_STREAM_MS) {
        // Sunucu ömrü (10 dk) doldu: hemen yeniden bağlan.
        continue
      }
      if (outcome.kind === 'stream_limit') {
        await wait(streamLimitDelay(limitAttempt++, random))
      } else {
        await wait(backoffDelay(attempt++, random))
      }
      kicked = false
    }
  }

  const visibility =
    opts.visibilityTarget !== undefined ? opts.visibilityTarget : typeof document === 'undefined' ? null : document
  const network = opts.networkTarget !== undefined ? opts.networkTarget : typeof window === 'undefined' ? null : window
  let wasHidden = visibility?.visibilityState === 'hidden'
  const onVisibility = (): void => {
    if (visibility === null) return
    if (visibility.visibilityState === 'hidden') {
      wasHidden = true
      return
    }
    if (wasHidden) {
      wasHidden = false
      kick()
    }
  }
  const onOnline = (): void => {
    kick()
  }
  visibility?.addEventListener('visibilitychange', onVisibility)
  network?.addEventListener('online', onOnline)

  void loop()
  return () => {
    visibility?.removeEventListener('visibilitychange', onVisibility)
    network?.removeEventListener('online', onOnline)
    root.abort()
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
}
