import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { computeRemaining, estimateServerOffset, useCountdown } from './useLiveState'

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
