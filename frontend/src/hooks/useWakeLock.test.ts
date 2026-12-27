import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useWakeLock } from './useWakeLock'

interface FakeLock {
  released: boolean
  release: () => Promise<void>
}

let locks: FakeLock[]
const request = vi.fn<() => Promise<FakeLock>>()

function newLock(): FakeLock {
  const lock: FakeLock = {
    released: false,
    release: () => {
      lock.released = true
      return Promise.resolve()
    },
  }
  locks.push(lock)
  return lock
}

function setVisibility(value: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value })
  document.dispatchEvent(new Event('visibilitychange'))
}

const settle = (): Promise<void> => act(() => Promise.resolve())

describe('useWakeLock', () => {
  beforeEach(() => {
    locks = []
    request.mockReset().mockImplementation(() => Promise.resolve(newLock()))
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
  })
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock')
    Reflect.deleteProperty(document, 'visibilityState')
  })

  it('etkinken kilidi alır, etkinlik bitince bırakır', async () => {
    const { rerender } = renderHook(({ on }) => { useWakeLock(on) }, { initialProps: { on: true } })
    await settle()
    expect(locks.map((l) => l.released)).toEqual([false])
    rerender({ on: false })
    expect(locks.map((l) => l.released)).toEqual([true])
  })

  it('etkin değilken istemez', async () => {
    renderHook(() => { useWakeLock(false) })
    await settle()
    document.body.click()
    expect(request).not.toHaveBeenCalled()
  })

  it('sayfaya dönünce yeniden alır; kilit duruyorken ikinci kez istemez', async () => {
    renderHook(() => { useWakeLock(true) })
    await settle()
    document.body.click()
    expect(request).toHaveBeenCalledTimes(1)
    // Tarayıcı gizlenen sayfanın kilidini kendisi bırakır.
    const [first] = locks
    if (first !== undefined) first.released = true
    setVisibility('hidden')
    expect(request).toHaveBeenCalledTimes(1)
    setVisibility('visible')
    await settle()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('reddedilirse sonraki dokunuşta yeniden dener', async () => {
    request.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'))
    renderHook(() => { useWakeLock(true) })
    await settle()
    expect(locks).toHaveLength(0)
    document.body.click()
    await settle()
    expect(locks).toHaveLength(1)
  })

  it('istek sürerken ekran kapanırsa gelen kilidi bırakır', async () => {
    const { unmount } = renderHook(() => { useWakeLock(true) })
    unmount()
    await settle()
    expect(locks.map((l) => l.released)).toEqual([true])
  })

  it('desteklemeyen tarayıcıda hata vermez', () => {
    Reflect.deleteProperty(navigator, 'wakeLock')
    expect(() => renderHook(() => { useWakeLock(true) })).not.toThrow()
  })
})
