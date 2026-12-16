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
/**
 * Görünür olma / `online` anında açık akış ancak bundan uzun süredir bayt (ping dahil, 20 sn'de bir)
 * görmediyse şüpheli sayılıp yeniden kurulur; aksi hâlde yalnızca durum yenilenir.
 */
export const SSE_SUSPECT_IDLE_MS = SSE_IDLE_TIMEOUT_MS / 2
/** Bundan uzun gizli kalan sekmenin akışı (bayt görse de) görünür olunca yeniden kurulur (PC E11). */
export const SSE_LONG_HIDDEN_MS = SSE_IDLE_TIMEOUT_MS
/**
 * Görünürlük olayının geri çekilme beklemesini erken bitirebilmesi için son denemeden bu yana
 * geçmesi gereken alt sınır: sekmeyi açıp kapatmak kapalı sunucuya art arda deneme yaptırmaz.
 */
export const SSE_KICK_MIN_INTERVAL_MS = 2_000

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
  /**
   * Akış (yeniden) açıldığında; çağıran durum ucunu çekerek kaçırılan olayı telafi eder. Sağlıklı
   * akış korunurken sekme görünür olduğunda ya da `online` geldiğinde de (durum yenileme) çağrılır;
   * bu yüzden idempotent olmalıdır.
   */
  onOpen?: () => void
  /** Akış kopunca / bağlanma denemesi sürerken. */
  onDisconnect?: () => void
  /** `revoked`, 401 ya da 403: oturum silinmiştir, yeniden bağlanılmaz. */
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
  /** Süren bekleme 503 `stream_limit` beklemesi mi (görünürlük/ağ olayları kısaltmaz). */
  let waitIsLimit = false
  /** Şüpheli akış görünürlük/ağ olayıyla kesildi: geri çekilmesiz hemen yeniden bağlan (PC E11). */
  let kicked = false
  /** Son bağlanma denemesinin başlangıcı (görünürlük alt sınırı için). */
  let lastAttemptAt = 0
  /** Akış açık (yanıt başlıkları geldi) mı ve son bayt ne zaman görüldü. */
  let streamOpen = false
  let lastByteAt = 0

  function wait(ms: number, isLimit = false): Promise<void> {
    waitIsLimit = isLimit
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
   * Sekme yeniden görünür olunca ya da ağ geri gelince (PC E11). Telefon kilitliyken akış sessizce
   * ölmüş olabilir; ama sağlıklı akışı koparmak her sekme dönüşünde "yeniden bağlanıyor" gösterir.
   * - Geri çekilme beklemesi sürüyorsa: `online` sayaçları sıfırlayıp hemen uyandırır; görünürlük
   *   yalnızca son denemeden `SSE_KICK_MIN_INTERVAL_MS` geçtiyse uyandırır ve sayacı sıfırlamaz
   *   (kapalı sunucuya art arda deneme olmaz). `stream_limit` beklemesi kısaltılmaz.
   * - Akış açık ve şüpheliyse (uzun sessizlik ya da uzun gizlilik) kesilip hemen yeniden kurulur.
   * - Akış açık ve sağlıklıysa korunur; yalnızca onOpen ile durum yenilenir.
   * - Bağlanma denemesi sürüyorsa bir şey yapılmaz (boşta sayacı onu sınırlar).
   */
  function kick(source: 'visible' | 'online', hiddenMs: number): void {
    if (root.signal.aborted) return
    const now = Date.now()
    if (wakeWait !== null) {
      if (waitIsLimit) return
      if (source === 'online') {
        attempt = 0
        limitAttempt = 0
        wakeWait()
      } else if (now - lastAttemptAt >= SSE_KICK_MIN_INTERVAL_MS) {
        wakeWait()
      }
      return
    }
    if (!streamOpen || abortCurrent === null) return
    if (now - lastByteAt > SSE_SUSPECT_IDLE_MS || hiddenMs >= SSE_LONG_HIDDEN_MS) {
      kicked = true
      abortCurrent()
      return
    }
    opts.onOpen?.()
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
    lastAttemptAt = startedAt
    let openedAt = null as number | null
    try {
      armIdle()
      const res = await doFetch(url, {
        method: 'GET',
        headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: conn.signal,
      })
      // 403: belirteç bu akışın rolüne ait değil; yeniden denemek düzeltmez.
      if (res.status === 401 || res.status === 403) {
        revoke(res.status === 401 ? 'unauthorized' : 'forbidden')
        return { kind: 'revoked' }
      }
      if (res.status === 503 && (await readErrorCode(res)) === 'stream_limit') return { kind: 'stream_limit' }
      if (!res.ok || res.body === null) return { kind: 'error' }

      openedAt = Date.now()
      lastByteAt = openedAt
      streamOpen = true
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
        lastByteAt = Date.now()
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
      streamOpen = false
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
        await wait(streamLimitDelay(limitAttempt++, random), true)
      } else {
        await wait(backoffDelay(attempt++, random))
      }
      kicked = false
    }
  }

  const visibility =
    opts.visibilityTarget !== undefined ? opts.visibilityTarget : typeof document === 'undefined' ? null : document
  const network = opts.networkTarget !== undefined ? opts.networkTarget : typeof window === 'undefined' ? null : window
  /** Sekmenin gizlendiği an; görünürse null. Başlangıçta gizliyse süresi bilinmez, uzun sayılır. */
  let hiddenAt = visibility?.visibilityState === 'hidden' ? -Infinity : null
  const onVisibility = (): void => {
    if (visibility === null) return
    if (visibility.visibilityState === 'hidden') {
      hiddenAt ??= Date.now()
      return
    }
    if (hiddenAt !== null) {
      const hiddenMs = Date.now() - hiddenAt
      hiddenAt = null
      kick('visible', hiddenMs)
    }
  }
  const onOnline = (): void => {
    kick('online', 0)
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
