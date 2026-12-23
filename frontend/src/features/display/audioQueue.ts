/**
 * Soru sesi + şık sesleri sırayla çalan basit kuyruk. Ses yalnız display'dedir (PC §5.1 not).
 * Tarayıcı otomatik oynatmayı engellerse `onBlocked` çağrılır; `play` bir kullanıcı hareketi içinden
 * yeniden çağrılınca kaldığı yerden sürer. Diğer hatalar yumuşakça atlanır.
 */
export interface Track {
  url: string
  /** Çalma aralığı (saniye); yoksa baştan / sonuna kadar. */
  start?: number | undefined
  end?: number | undefined
}

export interface AudioQueue {
  /** Kaldığı yerden çalar; hepsi bittiyse baştan başlar. */
  play(): void
  pause(): void
  stop(): void
}

export function createAudioQueue(tracks: readonly Track[], onBlocked: () => void): AudioQueue {
  let index = 0
  let playing = false
  let current: HTMLAudioElement | null = null

  function open({ url, start, end }: Track): HTMLAudioElement {
    const audio = new Audio(url)
    const next = (): void => {
      advance(audio)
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
    return audio
  }

  function playCurrent(): void {
    const track = tracks[index]
    if (!playing || track === undefined) return
    const audio = current ?? open(track)
    current = audio
    // Eski tarayıcılar/jsdom `undefined` döndürebilir; Promise.resolve her ikisini de karşılar.
    void Promise.resolve(audio.play()).catch((err: unknown) => {
      if (audio !== current) return
      const name = err instanceof DOMException ? err.name : ''
      if (name === 'NotAllowedError') onBlocked()
      else if (name !== 'AbortError') advance(audio) // AbortError: çalma başlamadan duraklatıldı
    })
  }

  /** Aynı parça için ikinci çağrı (hem `error` olayı hem reddedilen söz) yok sayılır. */
  function advance(from: HTMLAudioElement): void {
    if (from !== current) return
    from.pause()
    current = null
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
      current?.pause()
    },
    stop(): void {
      playing = false
      current?.pause()
      current = null
    },
  }
}
