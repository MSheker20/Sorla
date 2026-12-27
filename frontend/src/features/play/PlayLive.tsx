import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { clearSession } from '@/api/session'
import { isApiError, playPing } from '@/api/client'
import type { PlayState } from '@/api/types'
import { usePlayState } from '@/hooks/useLiveState'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useScreenChrome } from '@/hooks/useScreenChrome'
import { useWakeLock } from '@/hooks/useWakeLock'
import { currentLanguage } from '@/i18n'
import { useThemeOverride } from '@/lib/theme'
import { OptionStyleContext } from '@/themes/optionShapes'

import { isWaiting } from './own'
import { PlayScreen } from './PlayScreen'

/** SSE kopması bu süreyi aşarsa "bağlantı koptu" bandı çıkar (ilk bağlanma sırasında yanıp sönmesin). */
export const OFFLINE_GRACE_MS = 1_500

/** Yoklama aralığı; sunucu 30 sn haber alamazsa grubu "bağlantı yok" gösterir. */
export const PING_MS = 10_000

interface PlayLiveProps {
  /** Oturum düşünce (revoked/401) katılım ekranına dönmek için; `true`: oyun ekrandaydı (telefonda kalmış eski kayıt değil). */
  onRevoked: (live: boolean) => void
}

/** Canlı durum bağlantısı: `usePlayState` + bağlantı/oturum yaşam döngüsü. */
export function PlayLive({ onRevoked }: PlayLiveProps): JSX.Element {
  const { t, i18n } = useTranslation('play')
  usePageTitle(t('title'))
  // İçerik dili `?lang=` ile arayüz dilinden istenir; sunucu içerik dilleri dışındakini yok sayıp
  // oturum diline döner (PC §10.3).
  const live = usePlayState(currentLanguage(i18n))
  // Dil değişince sorgu anahtarı değişir; yeni yanıt gelene dek önceki durum ekranda kalır.
  // Gösterilen veri ile çapası (receivedAt) birlikte tutulur: eski veri gösterilirken yeni sorgunun
  // dataUpdatedAt'i (0) çapa olursa geri sayım sahte "süre doldu"ya düşer.
  const [last, setLast] = useState<{ data: PlayState; receivedAt: number } | undefined>(
    live.data === undefined ? undefined : { data: live.data, receivedAt: live.receivedAt },
  )
  if (live.data !== undefined && (last === undefined || live.data !== last.data || live.receivedAt !== last.receivedAt)) {
    setLast({ data: live.data, receivedAt: live.receivedAt })
  }
  const data = live.data ?? last?.data
  const receivedAt = live.data === undefined ? (last?.receivedAt ?? live.receivedAt) : live.receivedAt
  const [offline, setOffline] = useState(false)
  // Oyun başlayana dek uygulama görünümü; temayı ilk soru getirir (DESIGN §5.3).
  const waiting = data === undefined || isWaiting(data)
  useScreenChrome(waiting ? 'home' : 'play', 'system')
  useThemeOverride(waiting ? undefined : data.theme)
  // Oyun bitince telefon uyuyabilir; büyük finalde birinci açılana dek (puanlar kapalı) açık kalır.
  const session = data?.session
  useWakeLock(session?.status !== 'aborted' && (session?.status !== 'finished' || session.scores_closed === true))

  const unauthorized = isApiError(live.error) && live.error.status === 401
  const dropped = live.revoked || unauthorized
  const shown = data !== undefined
  useEffect(() => {
    if (!dropped) return
    clearSession('play')
    onRevoked(shown)
  }, [dropped, shown, onRevoked])

  useEffect(() => {
    if (dropped) return undefined
    const ping = (): void => {
      if (document.visibilityState === 'visible') playPing().catch(() => undefined)
    }
    ping()
    const id = setInterval(ping, PING_MS)
    document.addEventListener('visibilitychange', ping)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', ping)
    }
  }, [dropped])

  const lost = !live.connected && data !== undefined
  useEffect(() => {
    if (!lost) return undefined
    const id = setTimeout(() => {
      setOffline(true)
    }, OFFLINE_GRACE_MS)
    return () => {
      clearTimeout(id)
      setOffline(false)
    }
  }, [lost])

  if (data === undefined) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-paper p-5 text-ink">
        <h1 className="sr-only">{t('title')}</h1>
        {live.error !== null && !unauthorized ? (
          // İlk çekim başarısız: yoklama (FALLBACK_POLL_MS) yeniden dener; boş ekranda bırakılmaz.
          <div role="alert" className="text-center">
            <p className="text-lg font-bold">{t('load_error')}</p>
            <p className="text-sm text-ink-muted">{t('load_error_hint')}</p>
          </div>
        ) : (
          <p role="status">{t('loading')}</p>
        )}
      </main>
    )
  }
  return (
    <OptionStyleContext value={live.data?.theme?.style}>
      <PlayScreen state={data} offline={offline} receivedAt={receivedAt} />
    </OptionStyleContext>
  )
}
