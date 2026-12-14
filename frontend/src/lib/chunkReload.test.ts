import { beforeEach, describe, expect, it, vi } from 'vitest'

import { handlePreloadError, RELOAD_GUARD_MS } from './chunkReload'

describe('handlePreloadError', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('ilk hatada bir kez yeniler, hemen ardından gelen hatada yenilemez', () => {
    const reload = vi.fn()
    const first = new Event('vite:preloadError', { cancelable: true })
    handlePreloadError(first, 1_000_000, reload)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(first.defaultPrevented).toBe(true)

    const second = new Event('vite:preloadError', { cancelable: true })
    handlePreloadError(second, 1_000_000 + RELOAD_GUARD_MS - 1, reload)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(second.defaultPrevented).toBe(false)
  })

  it('koruma süresi geçince yeniden yeniler', () => {
    const reload = vi.fn()
    handlePreloadError(new Event('vite:preloadError', { cancelable: true }), 1_000_000, reload)
    handlePreloadError(new Event('vite:preloadError', { cancelable: true }), 1_000_000 + RELOAD_GUARD_MS, reload)
    expect(reload).toHaveBeenCalledTimes(2)
  })
})
