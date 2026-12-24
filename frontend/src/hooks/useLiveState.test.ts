import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'

import { computeRemaining, createRefresher, estimateServerOffset, shouldRetryState, useCountdown } from './useLiveState'

describe('saf yardımcılar', () => {
  it('sunucu saati farkını hesaplar', () => {
    expect(estimateServerOffset('2026-01-01T00:00:10.000Z', Date.parse('2026-01-01T00:00:00.000Z'))).toBe(10_000)
    expect(estimateServerOffset('bozuk', 0)).toBeNull()
  })

  it('kalan süre negatif olmaz ve çapadan önceki saati çapaya sabitler', () => {
    expect(computeRemaining(1000, 5000, 3000)).toBe(3000)
    expect(computeRemaining(1000, 5000, 9000)).toBe(0)
    expect(computeRemaining(1000, 5000, 0)).toBe(5000)
  })
})

describe('useCountdown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(100_000)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('remaining_ms\'ten geri sayar ve 0\'da durur', () => {
    const anchor = Date.now()
    const { result } = renderHook(() => useCountdown(3000, anchor, 100))
    expect(result.current).toBe(3000)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current).toBe(2000)
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(result.current).toBe(0)
  })

  it('remaining_ms null ise null döner', () => {
    const { result } = renderHook(() => useCountdown(null, Date.now()))
    expect(result.current).toBeNull()
  })
})

describe('createRefresher', () => {
  it('süren isteği beklerken gelen olaylar tek bir ek çekime iner; hata sırayı kilitlemez', async () => {
    const waiting: { ok: () => void; fail: (e: Error) => void }[] = []
    const fetchOnce = vi.fn(() => new Promise<void>((ok, fail) => waiting.push({ ok, fail })))
    const refresh = createRefresher(fetchOnce)
    refresh()
    refresh()
    refresh()
    expect(fetchOnce).toHaveBeenCalledTimes(1)
    waiting[0]?.fail(new Error('ağ'))
    await vi.waitFor(() => {
      expect(fetchOnce).toHaveBeenCalledTimes(2)
    })
    waiting[1]?.ok()
    await Promise.resolve()
    await Promise.resolve()
    expect(fetchOnce).toHaveBeenCalledTimes(2)
    await new Promise((r) => setTimeout(r, 0))
    refresh()
    expect(fetchOnce).toHaveBeenCalledTimes(3)
  })
})

describe('shouldRetryState', () => {
  it('ağ hatası, zaman aşımı ve 5xx iki kez yinelenir; 401 ve 429 yinelenmez', () => {
    expect(shouldRetryState(0, new ApiError('network_error', 0))).toBe(true)
    expect(shouldRetryState(1, new DOMException('x', 'AbortError'))).toBe(true)
    expect(shouldRetryState(1, new ApiError('internal_error', 500))).toBe(true)
    expect(shouldRetryState(2, new ApiError('network_error', 0))).toBe(false)
    expect(shouldRetryState(0, new ApiError('unauthorized', 401))).toBe(false)
    expect(shouldRetryState(0, new ApiError('rate_limited', 429))).toBe(false)
  })
})
