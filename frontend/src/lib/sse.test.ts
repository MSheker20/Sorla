import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearSession, getToken, setSession } from '@/api/session'

import {
  BACKOFF_MAX_MS,
  backoffDelay,
  createSseParser,
  SSE_IDLE_TIMEOUT_MS,
  startSse,
  streamLimitDelay,
  type SseMessage,
} from './sse'

function parse(chunks: string[]): SseMessage[] {
  const out: SseMessage[] = []
  const p = createSseParser((m) => out.push(m))
  for (const c of chunks) p.push(c)
  return out
}

describe('createSseParser', () => {
  it('parça parça gelen chunk\'ları birleştirir', () => {
    const msgs = parse(['id: 18', '42\nev', 'ent: changed\nda', 'ta: {"v":1842}\n', '\n'])
    expect(msgs).toEqual([{ event: 'changed', data: '{"v":1842}', id: '1842' }])
  })

  it('çok satırlı data \\n ile birleşir', () => {
    expect(parse(['event: x\ndata: a\ndata: b\n\n'])[0]?.data).toBe('a\nb')
  })

  it('ping yorumlarını yok sayar', () => {
    expect(parse([': ping\n\n', 'event: changed\ndata: {"v":2}\n\n'])).toHaveLength(1)
  })

  it('CRLF ve CR satır sonlarını işler, CRLF bölünse de', () => {
    const msgs = parse(['event: changed\r\ndata: 1\r', '\n\r\n', 'event: revoked\rdata: 2\r\r'])
    expect(msgs.map((m) => m.event)).toEqual(['changed', 'revoked'])
  })

  it('boş satırla bitmeyen olayı iletmez', () => {
    expect(parse(['event: changed\ndata: {"v":1}\n'])).toEqual([])
  })
})

describe('geri çekilme', () => {
  it('0,5 sn ile başlar, 8 sn tavanı aşmaz', () => {
    expect(backoffDelay(0, () => 0.5)).toBe(500)
    expect(backoffDelay(1, () => 0.5)).toBe(1000)
    expect(backoffDelay(10, () => 1)).toBe(BACKOFF_MAX_MS)
  })

  it('sapma ±%20 aralığındadır', () => {
    expect(backoffDelay(2, () => 0)).toBe(1600)
    expect(backoffDelay(2, () => 1)).toBe(2400)
  })

  it('stream_limit daha uzun bekler', () => {
    expect(streamLimitDelay(0, () => 0.5)).toBeGreaterThan(backoffDelay(0, () => 0.5))
  })
})

function sseResponse(chunks: string[], keepOpen = false): Response {
  const enc = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c))
      if (!keepOpen) controller.close()
    },
  })
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0)
}

describe('startSse', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    sessionStorage.clear()
    clearSession('play')
    setSession('play', 'spk_t', 'c1')
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('her changed için (v aynı olsa da) callback çağırır, Bearer gönderir', async () => {
    const onChanged = vi.fn()
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      sseResponse([': ping\n\n', 'event: changed\ndata: {"v":5}\n\n', 'event: changed\ndata: {"v":5}\n\n'], true),
    )
    const stop = startSse({ role: 'play', onChanged, fetchImpl })
    await flush()
    expect(onChanged.mock.calls).toEqual([[5], [5]])
    const init = fetchImpl.mock.calls[0]?.[1]
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer spk_t')
    stop()
  })

  it('revoked: oturumu siler, onRevoked çağırır, yeniden bağlanmaz', async () => {
    const onRevoked = vi.fn()
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() =>
      Promise.resolve(sseResponse(['event: revoked\ndata: {"reason":"device_revoked"}\n\n'], true)),
    )
    startSse({ role: 'play', onChanged: vi.fn(), onRevoked, fetchImpl })
    await flush()
    expect(onRevoked).toHaveBeenCalledWith('device_revoked')
    expect(getToken('play')).toBeNull()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('hata sonrası üstel geri çekilmeyle yeniden bağlanır', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('net'))
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, random: () => 0.5 })
    await flush()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(499)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(999)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    stop()
  })

  it('503 stream_limit için 10 sn bekler', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ success: false, error: 'stream_limit' }), { status: 503 })),
    )
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, random: () => 0.5 })
    await flush()
    await vi.advanceTimersByTimeAsync(9_999)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    stop()
  })

  it('10 dk ömür sonunda (sağlıklı kapanış) hemen yeniden bağlanır', async () => {
    let calls = 0
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => {
      calls++
      if (calls === 1) {
        const enc = new TextEncoder()
        let ctl!: ReadableStreamDefaultController<Uint8Array>
        const body = new ReadableStream<Uint8Array>({ start: (c) => (ctl = c) })
        setTimeout(() => {
          ctl.enqueue(enc.encode('event: changed\ndata: {"v":1}\n\n'))
          ctl.close()
        }, 600_000)
        return Promise.resolve(new Response(body, { status: 200 }))
      }
      return Promise.resolve(sseResponse([], true))
    })
    const onOpen = vi.fn()
    const stop = startSse({ role: 'play', onChanged: vi.fn(), onOpen, fetchImpl })
    await flush()
    expect(onOpen).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(onOpen).toHaveBeenCalledTimes(2)
    stop()
  })

  it('45 sn bayt gelmezse bağlantıyı kapatıp yeniden kurar', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          init?.signal?.addEventListener('abort', () => {
            controller.error(new DOMException('aborted', 'AbortError'))
          })
        },
      })
      return Promise.resolve(new Response(body, { status: 200 }))
    })
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, random: () => 0.5 })
    await flush()
    await vi.advanceTimersByTimeAsync(SSE_IDLE_TIMEOUT_MS)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetchImpl.mock.calls.length).toBeGreaterThanOrEqual(2)
    stop()
  })

  it('stop() sonrası yeniden bağlanmaz ve akışı iptal eder', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('net'))
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, random: () => 0.5 })
    await flush()
    stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('401 gelince oturumu silip onRevoked çağırır', async () => {
    const onRevoked = vi.fn()
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 401 }))
    startSse({ role: 'play', onChanged: vi.fn(), onRevoked, fetchImpl })
    await flush()
    expect(onRevoked).toHaveBeenCalledWith('unauthorized')
    expect(getToken('play')).toBeNull()
  })

  it('403 (başka rolün belirteci) de kalıcıdır: yeniden bağlanmaz', async () => {
    const onRevoked = vi.fn()
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 403 }))
    startSse({ role: 'play', onChanged: vi.fn(), onRevoked, fetchImpl })
    await flush()
    expect(onRevoked).toHaveBeenCalledWith('forbidden')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})

/** Abort gelince hata veren, açık kalan gövde; `push` ile parça eklenir. */
function controllableStream(init?: RequestInit): { res: Response; push: (s: string) => void; close: () => void } {
  const enc = new TextEncoder()
  let ctl!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      ctl = controller
      init?.signal?.addEventListener('abort', () => {
        try {
          controller.error(new DOMException('aborted', 'AbortError'))
        } catch {
          // zaten kapalı
        }
      })
    },
  })
  return {
    res: new Response(body, { status: 200 }),
    push: (s) => {
      ctl.enqueue(enc.encode(s))
    },
    close: () => {
      ctl.close()
    },
  }
}

function fakeVisibility(): { target: Document; set: (s: DocumentVisibilityState) => void } {
  const et = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState }
  et.visibilityState = 'visible'
  return {
    target: et as unknown as Document,
    set: (s) => {
      et.visibilityState = s
      et.dispatchEvent(new Event('visibilitychange'))
    },
  }
}

describe('startSse yeniden bağlanma sağlamlığı (PC §7.4)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    sessionStorage.clear()
    clearSession('play')
    setSession('play', 'spk_t', 'c1')
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('geri çekilme 0,5 → 1 → 2 → 4 → 8 → 8 sn dizisini izler', async () => {
    const times: number[] = []
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => {
      times.push(Date.now())
      return Promise.reject(new TypeError('net'))
    })
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, random: () => 0.5 })
    await flush()
    await vi.advanceTimersByTimeAsync(500 + 1000 + 2000 + 4000 + 8000 + 8000)
    const gaps = times.slice(1).map((t, i) => t - (times[i] as number))
    expect(gaps).toEqual([500, 1000, 2000, 4000, 8000, 8000])
    stop()
  })

  it('her yeniden bağlanmada onOpen (tam durum çekme) çağrılır, Last-Event-ID gönderilmez', async () => {
    const streams: ReturnType<typeof controllableStream>[] = []
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_u, init) => {
      const s = controllableStream(init)
      streams.push(s)
      return Promise.resolve(s.res)
    })
    const onOpen = vi.fn()
    const onDisconnect = vi.fn()
    const stop = startSse({ role: 'play', onChanged: vi.fn(), onOpen, onDisconnect, fetchImpl, random: () => 0.5 })
    await flush()
    streams[0]?.push('id: 7\nevent: changed\ndata: {"v":7}\n\n')
    await vi.advanceTimersByTimeAsync(5_000)
    streams[0]?.close() // sağlıklı yaşadı: hemen yeniden bağlanır
    await flush()
    expect(onDisconnect).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(onOpen).toHaveBeenCalledTimes(2)
    for (const call of fetchImpl.mock.calls) {
      const headers = call[1]?.headers as Record<string, string>
      expect(Object.keys(headers).map((k) => k.toLowerCase())).not.toContain('last-event-id')
    }
    stop()
  })

  it('ping baytları boşta sayacını sıfırlar: 20 sn\'lik pinglerle akış 45 sn\'de kapanmaz', async () => {
    let s!: ReturnType<typeof controllableStream>
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_u, init) => {
      s = controllableStream(init)
      return Promise.resolve(s.res)
    })
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl })
    await flush()
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(20_000)
      s.push(': ping\n\n')
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    stop()
  })

  it('yanıt başlıkları hiç gelmezse de 45 sn sonra istek iptal edilip yeniden denenir', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(
      (_u, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'))
          })
        }),
    )
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, random: () => 0.5 })
    await flush()
    await vi.advanceTimersByTimeAsync(SSE_IDLE_TIMEOUT_MS - 1)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1 + 500)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    stop()
  })

  it('boşta kopuştan sonra bir sonraki bağlantı 0,5 sn geri çekilmeyle (sayaç sıfırlanmış) açılır', async () => {
    const streams: ReturnType<typeof controllableStream>[] = []
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_u, init) => {
      const s = controllableStream(init)
      streams.push(s)
      return Promise.resolve(s.res)
    })
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, random: () => 0.5 })
    await flush()
    await vi.advanceTimersByTimeAsync(SSE_IDLE_TIMEOUT_MS)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(499)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    stop()
  })

  it('hemen kapanan (kısa ömürlü) akışlarda sıkı döngüye girmez, geri çekilir', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(sseResponse([])))
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, random: () => 0.5 })
    await flush()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(500 + 1000)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1999)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    stop()
  })

  it('sekme yeniden görünür olunca açık akış kapatılıp hemen yeniden kurulur ve durum çekilir', async () => {
    const vis = fakeVisibility()
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_u, init) => Promise.resolve(controllableStream(init).res))
    const onOpen = vi.fn()
    const stop = startSse({ role: 'play', onChanged: vi.fn(), onOpen, fetchImpl, visibilityTarget: vis.target, networkTarget: null })
    await flush()
    expect(onOpen).toHaveBeenCalledTimes(1)
    vis.set('hidden')
    // Telefon kilitli: akış sessizce ölmüş, bayt gelmiyor (boşta sınırının yarısından fazla).
    await vi.advanceTimersByTimeAsync(SSE_IDLE_TIMEOUT_MS / 2 + 1_000)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    vis.set('visible')
    await flush()
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(onOpen).toHaveBeenCalledTimes(2)
    vis.set('visible') // gizlenmeden gelen olay yeniden bağlatmaz
    await flush()
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    stop()
  })

  it('sağlıklı akışta görünür olma bağlantıyı kesmez, yalnızca durumu yeniler', async () => {
    const vis = fakeVisibility()
    let s!: ReturnType<typeof controllableStream>
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_u, init) => {
      s = controllableStream(init)
      return Promise.resolve(s.res)
    })
    const onOpen = vi.fn()
    const onDisconnect = vi.fn()
    const stop = startSse({ role: 'play', onChanged: vi.fn(), onOpen, onDisconnect, fetchImpl, visibilityTarget: vis.target, networkTarget: null })
    await flush()
    vis.set('hidden')
    await vi.advanceTimersByTimeAsync(10_000)
    s.push(': ping\n\n')
    await vi.advanceTimersByTimeAsync(5_000)
    vis.set('visible')
    await flush()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(onDisconnect).not.toHaveBeenCalled()
    expect(onOpen).toHaveBeenCalledTimes(2)
    stop()
  })

  it('sağlıklı akışta online olayı bağlantıyı kesmez', async () => {
    const net = new EventTarget() as unknown as Window
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_u, init) => Promise.resolve(controllableStream(init).res))
    const onDisconnect = vi.fn()
    const stop = startSse({ role: 'play', onChanged: vi.fn(), onDisconnect, fetchImpl, visibilityTarget: null, networkTarget: net })
    await flush()
    await vi.advanceTimersByTimeAsync(3_000)
    net.dispatchEvent(new Event('online'))
    await flush()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(onDisconnect).not.toHaveBeenCalled()
    stop()
  })

  it('sessiz (şüpheli) akışta online olayı bağlantıyı kesip hemen yeniden kurar', async () => {
    const net = new EventTarget() as unknown as Window
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_u, init) => Promise.resolve(controllableStream(init).res))
    const onDisconnect = vi.fn()
    const stop = startSse({ role: 'play', onChanged: vi.fn(), onDisconnect, fetchImpl, visibilityTarget: null, networkTarget: net })
    await flush()
    await vi.advanceTimersByTimeAsync(SSE_IDLE_TIMEOUT_MS / 2 + 1_000)
    net.dispatchEvent(new Event('online'))
    await flush()
    expect(onDisconnect).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    stop()
  })

  it('pinglerle canlı kalsa da uzun süre gizli kalan sekme görünür olunca akışı yeniden kurar', async () => {
    const vis = fakeVisibility()
    const streams: ReturnType<typeof controllableStream>[] = []
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_u, init) => {
      const s = controllableStream(init)
      streams.push(s)
      return Promise.resolve(s.res)
    })
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, visibilityTarget: vis.target, networkTarget: null })
    await flush()
    vis.set('hidden')
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(20_000)
      streams[0]?.push(': ping\n\n')
    }
    vis.set('visible')
    await flush()
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    stop()
  })

  it('sunucu kapalıyken görünürlük olayları geri çekilmeyi atlatmaz ve art arda deneme üretmez', async () => {
    const vis = fakeVisibility()
    const times: number[] = []
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => {
      times.push(Date.now())
      return Promise.reject(new TypeError('net'))
    })
    const t0 = Date.now()
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, random: () => 0.5, visibilityTarget: vis.target, networkTarget: null })
    await flush()
    await vi.advanceTimersByTimeAsync(500 + 1000 + 2000) // 4 deneme; şimdi 4 sn bekliyor
    expect(fetchImpl).toHaveBeenCalledTimes(4)
    const toggle = async (): Promise<void> => {
      for (let i = 0; i < 10; i++) {
        vis.set('hidden')
        vis.set('visible')
      }
      await flush()
    }
    await toggle() // son denemenin hemen ardından: alt sınır nedeniyle deneme yok
    expect(fetchImpl).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(2_000)
    await toggle() // alt sınır doldu: en fazla bir erken deneme
    expect(fetchImpl).toHaveBeenCalledTimes(5)
    await toggle()
    expect(fetchImpl).toHaveBeenCalledTimes(5)
    // Sayaç sıfırlanmadı: sıradaki bekleme 8 sn (0,5 sn'ye dönmez).
    await vi.advanceTimersByTimeAsync(7_999)
    expect(fetchImpl).toHaveBeenCalledTimes(5)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchImpl).toHaveBeenCalledTimes(6)
    expect(times.map((t) => t - t0)).toEqual([0, 500, 1500, 3500, 5500, 13500])
    stop()
  })

  it('ağ geri gelince (online) geri çekilme beklemesi kısa kesilir ve sayaç sıfırlanır', async () => {
    const net = new EventTarget() as unknown as Window
    let fail = true
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_u, init) =>
      fail ? Promise.reject(new TypeError('net')) : Promise.resolve(controllableStream(init).res),
    )
    const onOpen = vi.fn()
    const stop = startSse({ role: 'play', onChanged: vi.fn(), onOpen, fetchImpl, random: () => 0.5, visibilityTarget: null, networkTarget: net })
    await flush()
    await vi.advanceTimersByTimeAsync(500 + 1000 + 2000) // 4 deneme; şimdi 4 sn bekliyor
    expect(fetchImpl).toHaveBeenCalledTimes(4)
    fail = false
    net.dispatchEvent(new Event('online'))
    await flush()
    expect(fetchImpl).toHaveBeenCalledTimes(5)
    expect(onOpen).toHaveBeenCalledTimes(1)
    stop()
  })

  it('stop() görünürlük ve ağ dinleyicilerini kaldırır', async () => {
    const vis = fakeVisibility()
    const net = new EventTarget() as unknown as Window
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_u, init) => Promise.resolve(controllableStream(init).res))
    const stop = startSse({ role: 'play', onChanged: vi.fn(), fetchImpl, visibilityTarget: vis.target, networkTarget: net })
    await flush()
    stop()
    vis.set('hidden')
    vis.set('visible')
    net.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})
