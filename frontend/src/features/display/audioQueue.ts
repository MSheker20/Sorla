/**
 * Soru sesi + şık sesleri sırayla çalan basit kuyruk. Ses yalnız display'dedir (PC §5.1 not).
 * Tarayıcı otomatik oynatmayı engellerse `onBlocked` çağrılır; `play` bir kullanıcı hareketi içinden
 * yeniden çağrılınca kaldığı yerden sürer. Diğer hatalar yumuşakça atlanır.
 */
export interface Track {
  /** Sesin sahibi: `question` ya da şık kimliği. */
  key: string
  url: string
  /** Çalma aralığı (saniye); yoksa baştan / sonuna kadar. */
  start?: number | undefined
  end?: number | undefined
}

/** O an duyulan ses; ekrandaki gösterge ilerlemeyi `audio`dan okur. */
export interface NowPlaying {
  track: Track
  audio: HTMLAudioElement
}

export interface AudioQueue {
  /** Kaldığı yerden çalar; hepsi bittiyse baştan başlar. */
  play(): void
  pause(): void
  stop(): void
  /** Listeyi değiştirir: aynı yerdeki ses kesilmez; çalarken sona eklenen ses sırası gelince çalar. */
  setTracks(next: readonly Track[]): void
}

export function createAudioQueue(initial: readonly Track[], onBlocked: () => void, onNow: (now: NowPlaying | null) => void = () => undefined): AudioQueue {
  let tracks = initial
  let index = 0
  let playing = false
  let current: NowPlaying | null = null

  function open(track: Track): NowPlaying {
    const { url, start, end } = track
    const audio = new Audio(url)
    const now = { track, audio }
    const next = (): void => {
      advance(now)
    }
    audio.addEventListener('ended', next, { once: true })
    audio.addEventListener('error', next, { once: true })
    if (start !== undefined) {
      audio.addEventListener('loadedmetadata', () => { audio.currentTime = start }, { once: true })
    }
    if (end !== undefined) {
      audio.addEventListener('timeupdate', () => {
        if (audio.currentTime >= end) next()
      })
    }
    return now
  }

  function playCurrent(): void {
    const track = tracks[index]
    if (!playing || track === undefined) return
    const now = current ?? open(track)
    current = now
    // Eski tarayıcılar/jsdom `undefined` döndürebilir; Promise.resolve her ikisini de karşılar.
    void Promise.resolve(now.audio.play()).then(
      () => {
        if (now === current && playing) onNow(now)
      },
      (err: unknown) => {
        if (now !== current) return
        const name = err instanceof DOMException ? err.name : ''
        if (name === 'NotAllowedError') onBlocked()
        else if (name !== 'AbortError') advance(now) // AbortError: çalma başlamadan duraklatıldı
      },
    )
  }

  function drop(): void {
    current?.audio.pause()
    current = null
    onNow(null)
  }

  /** Aynı parça için ikinci çağrı (hem `error` olayı hem reddedilen söz) yok sayılır. */
  function advance(from: NowPlaying): void {
    if (from !== current) return
    drop()
    index += 1
    playCurrent()
  }

  return {
    play(): void {
      playing = true
      if (index >= tracks.length) index = 0
      playCurrent()
    },
    pause(): void {
      playing = false
      current?.audio.pause()
      onNow(null)
    },
    stop(): void {
      playing = false
      drop()
    },
    setTracks(next): void {
      tracks = next
      if (current === null) playCurrent()
      else if (tracks[index]?.url !== current.track.url) drop()
    },
  }
}
