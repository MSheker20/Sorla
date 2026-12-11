import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayVideo } from '@/api/types'

import { embedUrl, parsePlayerMessage, YOUTUBE_ORIGIN } from './youtube'

/**
 * Soru videosu (YouTube, görselin yerinde). Oynat/durdur sunucudaki oturum durumudur (`playing`):
 * oynatıcı hazır olunca (ilk mesajı gelince) durum komutu gönderilir, sonra her değişimde yinelenir.
 * Tıklama kapalıdır; aksi halde ekrandaki oynatıcı host'un durumundan sapar. Sesi yalnız display çalar.
 * Video değişince üst bileşen `key` ile yeni örnek açar.
 */
export function QuestionVideo({ video, below = false, sizeClass }: { video: DisplayVideo; below?: boolean; sizeClass?: string }): JSX.Element {
  const { t } = useTranslation('display')
  const ref = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [src] = useState(() => embedUrl(video, window.location.origin))
  // Oynatıcının bildirdiği son durum (YT: -1 başlamadı, 0 bitti, 1 oynuyor, 2 durdu, 3 yükleniyor, 5 hazır).
  const playerState = useRef<number | null>(null)
  // Oynat komutu tutmuyor: oynatıcıya dokunarak başlatma açılır.
  const [stuck, setStuck] = useState(false)

  useEffect(() => {
    const onMessage = (e: MessageEvent): void => {
      if (e.origin !== YOUTUBE_ORIGIN || e.source !== ref.current?.contentWindow) return
      const msg = parsePlayerMessage(e.data)
      if (msg === null) return
      if (typeof msg.state === 'number') playerState.current = msg.state
      // İlk mesaj (initialDelivery) gelince oynatıcı henüz komut almaz; onReady ya da durum bilgisi beklenir.
      if (msg.event === 'onReady' || (msg.event === 'infoDelivery' && typeof msg.state === 'number')) setReady(true)
    }
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
    }
  }, [])

  // Oynatıcıya "dinliyorum" denir; yanıt (onReady) gelene dek yinelenir: yükleme süresi bilinmez.
  useEffect(() => {
    if (ready) return
    const id = window.setInterval(() => {
      send(ref.current, { event: 'listening', id: 'sorla' })
    }, 250)
    return () => {
      window.clearInterval(id)
    }
  }, [ready])

  // İstenen durum (host'un oynat/durdur'u) hemen gönderilir, sonra oynatıcının gerçek durumu izlenerek
  // tutturulur: komut kaybolursa yinelenir. Tarayıcı sesli otomatik oynatmayı engellerse (Safari) ses
  // kapatılmaz: birkaç denemeden sonra oynatıcı tıklanabilir olur, sunucu ekrandaki videoya dokunup başlatır.
  useEffect(() => {
    if (!ready) return
    const command = (func: string): void => {
      send(ref.current, { event: 'command', func, args: [] })
    }
    command(video.playing ? 'playVideo' : 'pauseVideo')
    let attempts = 0
    let buffering = 0
    const id = window.setInterval(() => {
      const st = playerState.current
      // Safari sesli oynatmayı engelleyince oynatıcı "yükleniyor"da (3) takılır: 3 sn'den uzun yükleme oynamıyor sayılır.
      buffering = st === 3 ? buffering + 1 : 0
      if (video.playing) {
        if (st === 1 || st === 0 || (st === 3 && buffering < 3)) {
          attempts = 0
          setStuck(false)
          return
        }
        attempts += 1
        if (attempts >= 3) setStuck(true)
        command('playVideo')
      } else {
        setStuck(false)
        if (st === 1 || st === 3) command('pauseVideo')
      }
    }, 1000)
    return () => {
      window.clearInterval(id)
    }
  }, [ready, video.playing])

  const size = sizeClass ?? (below ? 'h-[24rem] max-h-[32vh] w-full' : 'h-[27rem] max-h-[40vh] w-[36rem] max-w-[40vw]')
  return (
    <div
      data-testid="question-video"
      data-layout={below ? 'below' : 'side'}
      data-playing={video.playing ? 'true' : 'false'}
      data-stuck={stuck ? 'true' : 'false'}
      className={`${size} relative shrink-0 overflow-hidden rounded-2 border-[length:var(--bw-2)] border-ink bg-ink shadow-(--shadow-stamp)`}
    >
      <iframe
        ref={ref}
        src={src}
        title={t('video_title')}
        className={`size-full ${stuck ? '' : 'pointer-events-none'}`}
        allow="autoplay; encrypted-media"
        // Sayfanın no-referrer ilkesi YouTube gömmesini bozar (oynatıcı yapılandırma hatası); yalnız köken gider.
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation"
        tabIndex={-1}
      />
      {stuck && <p className="d-chip pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2">{t('video_tap')}</p>}
    </div>
  )
}

function send(frame: HTMLIFrameElement | null, msg: object): void {
  frame?.contentWindow?.postMessage(JSON.stringify(msg), YOUTUBE_ORIGIN)
}
