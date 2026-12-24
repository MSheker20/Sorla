import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { parsePlayerMessage, trimmerUrl, YOUTUBE_ORIGIN } from '@/features/display/youtube'

import { TrimBar, type Trim } from './TrimBar'

/**
 * Video kesme: denetimli oynatıcı ve altında kesme satırı. Süre ve o anki yer oynatıcının kendi mesajlarından gelir;
 * oynatıcı yüklenmezse bar kapalı kalır, başlangıç ve bitiş yine elle yazılır.
 */
export function VideoTrimmer({
  videoId,
  trim,
}: {
  videoId: string
  trim: Trim
}): JSX.Element {
  const { t } = useTranslation('studio')
  const frame = useRef<HTMLIFrameElement>(null)
  const [time, setTime] = useState(0)
  // Hiç oynamamış oynatıcı seekTo ile takılır: ilk sürüklemede sessizce başlatılır, sonra istenen yerde durdurulur.
  const started = useRef(false)
  const pending = useRef<number | null>(null)
  const [duration, setDuration] = useState(0)

  useEffect(() => {
    const onMessage = (e: MessageEvent): void => {
      if (e.origin !== YOUTUBE_ORIGIN || e.source !== frame.current?.contentWindow) return
      const msg = parsePlayerMessage(e.data)
      if (msg?.time !== undefined) setTime(msg.time)
      if (msg?.state === 1 && !started.current) {
        started.current = true
        if (pending.current !== null) {
          setTime(pending.current)
          command(frame.current, 'seekTo', pending.current, true)
          command(frame.current, 'pauseVideo')
          command(frame.current, 'unMute')
        }
      }
      if (msg?.duration !== undefined && msg.duration >= 1) setDuration(Math.floor(msg.duration))
    }
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
    }
  }, [])
  // Oynatıcı süreyi bildirene dek "dinliyorum" yinelenir: yükleme süresi bilinmez.
  useEffect(() => {
    if (duration > 0) return
    const id = window.setInterval(() => {
      send(frame.current, { event: 'listening', id: 'sorla' })
    }, 250)
    return () => {
      window.clearInterval(id)
    }
  }, [duration])

  const seek = (sec: number): void => {
    setTime(sec)
    if (started.current) command(frame.current, 'seekTo', sec, true)
    else {
      if (pending.current === null) {
        command(frame.current, 'mute')
        command(frame.current, 'playVideo')
      }
      pending.current = sec
    }
  }

  return (
    <div role="group" aria-label={t('question.video_trim')} className="flex max-w-md flex-col gap-1">
      <iframe
        ref={frame}
        src={trimmerUrl(videoId, window.location.origin)}
        title={t('question.video_trim')}
        className="aspect-video w-full max-w-80 rounded-1 bg-ink"
        allow="autoplay; encrypted-media"
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation"
      />
      <TrimBar
        trim={trim}
        duration={duration}
        time={time}
        onSeek={seek}
      />
    </div>
  )
}

function send(frame: HTMLIFrameElement | null, msg: object): void {
  frame?.contentWindow?.postMessage(JSON.stringify(msg), YOUTUBE_ORIGIN)
}

function command(frame: HTMLIFrameElement | null, func: string, ...args: unknown[]): void {
  send(frame, { event: 'command', func, args })
}
