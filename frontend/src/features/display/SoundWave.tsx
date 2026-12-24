import { useEffect, useRef, type JSX } from 'react'

import type { NowPlaying } from './audioQueue'

/** Ses çalarken oynayan dört çubuk. */
export function SoundWave(): JSX.Element {
  return (
    <span aria-hidden="true" data-testid="sound-wave" className="d-wave">
      <i />
      <i />
      <i />
      <i />
    </span>
  )
}

/** Çalan sesin ilerlemesi (seçilen aralığa göre); kabın genişliğini doldurur. React durumu tutulmaz. */
export function SoundProgress({ now, className }: { now: NowPlaying; className: string }): JSX.Element {
  const fill = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const { audio, track } = now
    const from = track.start ?? 0
    const draw = (): void => {
      const to = track.end ?? audio.duration
      const done = to > from ? Math.min(1, Math.max(0, (audio.currentTime - from) / (to - from))) : 0
      if (fill.current !== null) fill.current.style.transform = `scaleX(${String(done)})`
    }
    draw()
    audio.addEventListener('timeupdate', draw)
    return () => {
      audio.removeEventListener('timeupdate', draw)
    }
  }, [now])
  return (
    <span aria-hidden="true" className={`block overflow-hidden ${className}`}>
      <span ref={fill} className="block size-full origin-left bg-accent transition-transform duration-300 ease-linear motion-reduce:transition-none" style={{ transform: 'scaleX(0)' }} />
    </span>
  )
}
