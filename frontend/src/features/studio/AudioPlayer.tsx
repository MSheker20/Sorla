import { useRef, useState, type CSSProperties, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon } from '@/components/Icon'
import { safeAssetUrl } from '@/lib/theme'

import { trimSeconds } from './contentLogic'
import { TrimBar, type Trim } from './TrimBar'
import { errorCls, helpCls } from './ui'

interface AudioPlayerProps {
  url: string
  label: string
  className?: string
  /** Verilirse ilerleme barı kesme barına döner; seçilen bitişte durur. */
  trim?: Trim | undefined
}

/** Stüdyonun ses oynatıcısı (kütüphane, seçici, soru ve şık sesi). Host ve play ses çalmaz. */
export function AudioPlayer({ url, ...props }: AudioPlayerProps): JSX.Element {
  const { t } = useTranslation('studio')
  const safe = safeAssetUrl(url)
  if (safe === null) return <span className={helpCls}>{t('media.no_preview')}</span>
  return <Player key={safe} url={safe} {...props} />
}

function Player({ url, label, className = 'min-w-48 max-w-72', trim }: AudioPlayerProps): JSX.Element {
  const { t } = useTranslation('studio')
  const ref = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [failed, setFailed] = useState(false)
  const last = useRef(0)
  const whole = Math.floor(duration)
  const range = trim === undefined ? null : trimSeconds(trim.range, whole)

  const seek = (sec: number): void => {
    if (ref.current !== null) ref.current.currentTime = sec
    last.current = sec
    setTime(sec)
  }
  const toggle = (): void => {
    const a = ref.current
    if (a === null) return
    if (!a.paused) {
      a.pause()
      return
    }
    // Başlangıç elle yazıldıysa çalma çizgisi hâlâ baştadır.
    if (range !== null && a.currentTime === 0 && range.start > 0) seek(range.start)
    setFailed(false)
    void Promise.resolve(a.play()).catch((err: unknown) => {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setFailed(true)
    })
  }

  return (
    <div role="group" aria-label={t('media.listen', { name: label })} className={trim === undefined ? `w-full ${className}` : 'w-full'}>
      <audio
        ref={ref}
        src={url}
        preload={trim === undefined ? 'none' : 'metadata'}
        onLoadedMetadata={(e) => {
          const a = e.currentTarget
          // Süresi yazılmamış dosyada Infinity gelir: bar kapalı kalır, çal/durdur çalışır.
          const d = Number.isFinite(a.duration) ? a.duration : 0
          setDuration(d)
          if (trim !== undefined && a.paused) seek(trimSeconds(trim.range, Math.floor(d)).start)
        }}
        onPlay={() => {
          setPlaying(true)
        }}
        onPause={() => {
          setPlaying(false)
        }}
        onTimeUpdate={(e) => {
          const now = e.currentTarget.currentTime
          // Yalnız bitiş çizgisi çalarken geçilince durur; aralığın dışını dinlemek serbesttir.
          if (range !== null && range.end < whole && last.current < range.end && now >= range.end && !e.currentTarget.paused) {
            e.currentTarget.pause()
            seek(range.start)
            return
          }
          last.current = now
          setTime(now)
        }}
        onEnded={() => {
          seek(range?.start ?? 0)
        }}
        onError={() => {
          setPlaying(false)
          setFailed(true)
        }}
      />
      <div className="flex items-start gap-3">
        <button
          type="button"
          className="inline-flex size-9.5 shrink-0 items-center justify-center rounded-pill bg-accent text-on-accent hover:brightness-110"
          aria-label={t(playing ? 'media.pause_named' : 'media.play_named', { name: label })}
          onClick={toggle}
        >
          <Icon name={playing ? 'player-pause' : 'player-play'} className="size-4.5" />
        </button>
        {trim !== undefined ? (
          <TrimBar trim={trim} duration={whole} time={time} onSeek={seek} />
        ) : (
          <>
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.1}
              value={Math.min(time, duration)}
              disabled={duration === 0}
              aria-label={t('media.position', { name: label })}
              aria-valuetext={clock(time)}
              className="seek-range min-w-0 flex-1"
              style={{ '--seek': `${String(duration > 0 ? (Math.min(time, duration) / duration) * 100 : 0)}%` } as CSSProperties}
              onChange={(e) => {
                seek(Number(e.target.value))
              }}
            />
            <span className="shrink-0 self-center font-mono text-sm text-ink-muted tabular-nums">
              {clock(time)}
              {duration > 0 && ` / ${clock(duration)}`}
            </span>
          </>
        )}
      </div>
      {failed && (
        <p role="alert" className={errorCls}>
          {t('media.play_failed')}
        </p>
      )}
    </div>
  )
}

function clock(sec: number): string {
  const s = Math.floor(sec)
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`
}
