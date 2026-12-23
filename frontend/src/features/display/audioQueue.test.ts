import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { createAudioQueue } from './audioQueue'

class FakeAudio extends EventTarget {
  static made: FakeAudio[] = []
  currentTime = 0
  playing = false
  src: string
  constructor(src: string) {
    super()
    this.src = src
    FakeAudio.made.push(this)
  }
  play(): Promise<void> {
    this.playing = true
    return Promise.resolve()
  }
  pause(): void {
    this.playing = false
  }
}

const at = (i: number): FakeAudio => {
  const a = FakeAudio.made[i]
  if (a === undefined) throw new Error(`ses ${String(i)} yok`)
  return a
}

beforeEach(() => {
  FakeAudio.made = []
  vi.stubGlobal('Audio', FakeAudio)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('aralığı uygular, sıradaki sese geçer; bitince yeniden çal baştan başlar', () => {
  const queue = createAudioQueue([{ url: 'q', start: 5, end: 9 }, { url: 'a' }], vi.fn())
  queue.play()
  at(0).dispatchEvent(new Event('loadedmetadata'))
  expect(at(0).currentTime).toBe(5)
  at(0).currentTime = 9.1
  at(0).dispatchEvent(new Event('timeupdate'))
  expect(at(0).playing).toBe(false)
  expect(at(1).src).toBe('a')
  at(1).dispatchEvent(new Event('ended'))
  expect(FakeAudio.made).toHaveLength(2)
  queue.play()
  expect(at(2).src).toBe('q')
})

it('duraklatınca aynı yerden sürer; hata olayı tek parça atlatır', () => {
  const queue = createAudioQueue([{ url: 'q' }, { url: 'a' }, { url: 'b' }], vi.fn())
  queue.play()
  queue.pause()
  expect(at(0).playing).toBe(false)
  queue.play()
  expect(FakeAudio.made).toHaveLength(1)
  at(0).dispatchEvent(new Event('error'))
  at(0).dispatchEvent(new Event('ended'))
  expect(FakeAudio.made.map((a) => a.src)).toEqual(['q', 'a'])
})
