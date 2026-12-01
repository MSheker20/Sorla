import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { clearSession } from '@/api/session'
import { isApiError } from '@/api/client'
import { usePlayState } from '@/hooks/useLiveState'
import { useThemeOverride } from '@/lib/theme'

import { PlayScreen } from './PlayScreen'

/** SSE kopması bu süreyi aşarsa "bağlantı koptu" bandı çıkar (ilk bağlanma sırasında yanıp sönmesin). */
export const OFFLINE_GRACE_MS = 1_500

interface PlayLiveProps {
  /** Oturum düşünce (revoked/401) katılım ekranına dönmek için. */
  onRevoked: () => void
}

/** Canlı durum bağlantısı: `usePlayState` + bağlantı/oturum yaşam döngüsü. */
export function PlayLive({ onRevoked }: PlayLiveProps): JSX.Element {
  const { t } = useTranslation('play')
  const live = usePlayState()
  const [offline, setOffline] = useState(false)
  useThemeOverride(live.data?.theme)

  const unauthorized = isApiError(live.error) && live.error.status === 401
  const dropped = live.revoked || unauthorized
  useEffect(() => {
    if (!dropped) return
    clearSession('play')
    onRevoked()
  }, [dropped, onRevoked])

  const lost = !live.connected && live.data !== undefined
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

  if (live.data === undefined) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-paper p-5 text-ink">
        <h1 className="sr-only">{t('title')}</h1>
        <p role="status">{t('loading')}</p>
      </main>
    )
  }
  return <PlayScreen state={live.data} offline={offline} receivedAt={live.receivedAt} />
}
