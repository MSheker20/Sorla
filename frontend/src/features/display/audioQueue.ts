/**
 * Soru sesi + şık sesleri sırayla çalan basit kuyruk. Ses yalnız display'dedir (PC §5.1 not).
 * Tarayıcı otomatik oynatmayı engellerse `onBlocked` çağrılır; `resume` bir kullanıcı
 * hareketi içinden çağrılınca kaldığı yerden sürer. Diğer hatalar yumuşakça atlanır.
 */
export interface AudioQueue {
  start(): void
  resume(): void
  stop(): void
}

export function createAudioQueue(urls: readonly string[], onBlocked: () => void): AudioQueue {
  let index = 0
  let stopped = false
  let current: HTMLAudioElement | null = null

  function playCurrent(): void {
    if (stopped) return
    const url = urls[index]
    if (url === undefined) return
    let audio: HTMLAudioElement
    try {
      audio = new Audio(url)
    } catch {
      advance()
      return
    }
    current = audio
    audio.addEventListener('ended', advance, { once: true })
    audio.addEventListener('error', advance, { once: true })
    let result: Promise<void>
    try {
      result = audio.play()
    } catch {
      advance()
      return
    }
    // Eski tarayıcılar/jsdom `undefined` döndürebilir; Promise.resolve her ikisini de karşılar.
    void Promise.resolve(result).catch((err: unknown) => {
      if (stopped) return
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        onBlocked()
        return
      }
      advance()
    })
  }

  function advance(): void {
    if (stopped) return
    index += 1
    playCurrent()
  }

  return {
    start: playCurrent,
    resume: playCurrent,
    stop(): void {
      stopped = true
      if (current !== null) {
        current.pause()
        current = null
      }
    },
  }
}
