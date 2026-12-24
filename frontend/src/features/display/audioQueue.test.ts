import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { createAudioQueue, type NowPlaying } from './audioQueue'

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
  const queue = createAudioQueue([{ key: 'q', url: 'q', start: 5, end: 9 }, { key: 'a', url: 'a' }], vi.fn())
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
  const queue = createAudioQueue([{ key: 'q', url: 'q' }, { key: 'a', url: 'a' }, { key: 'b', url: 'b' }], vi.fn())
  queue.play()
  queue.pause()
  expect(at(0).playing).toBe(false)
  queue.play()
  expect(FakeAudio.made).toHaveLength(1)
  at(0).dispatchEvent(new Event('error'))
  at(0).dispatchEvent(new Event('ended'))
  expect(FakeAudio.made.map((a) => a.src)).toEqual(['q', 'a'])
})

it('sonradan gelen ses çalanı kesmez, sırası gelince çalar; listeden çıkan ses susar', async () => {
  const heard: (string | null)[] = []
  const queue = createAudioQueue([{ key: 'q', url: 'q' }], vi.fn(), (now: NowPlaying | null) => {
    heard.push(now?.track.key ?? null)
  })
  queue.play()
  await Promise.resolve()
  queue.setTracks([{ key: 'q', url: 'q' }, { key: 'a', url: 'a' }])
  expect(FakeAudio.made).toHaveLength(1)
  expect(at(0).playing).toBe(true)
  at(0).dispatchEvent(new Event('ended'))
  await Promise.resolve()
  expect(at(1).src).toBe('a')
  queue.setTracks([{ key: 'q', url: 'q' }])
  expect(at(1).playing).toBe(false)
  expect(FakeAudio.made).toHaveLength(2)
  // Biten sesin ardından eklenen ses de çalar (süreyle gelen şık).
  queue.setTracks([{ key: 'q', url: 'q' }, { key: 'b', url: 'b' }])
  await Promise.resolve()
  expect(at(2).src).toBe('b')
  expect(heard).toEqual(['q', null, 'a', null, 'b'])
})
