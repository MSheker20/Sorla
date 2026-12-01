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
  it('1s ile başlar, 30s tavanı aşmaz', () => {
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

  it('503 stream_limit için 1 sn\'den uzun bekler', async () => {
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
})
