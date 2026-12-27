import { useSyncExternalStore, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { ShortcutHelp } from '@/components/ShortcutHelp'
import { getToken, subscribeSession } from '@/api/session'
import { DisplayLive } from '@/features/display/DisplayLive'
import { DisplayLoading, ServerProblem, SessionLost } from '@/features/display/Notices'
import { useDisplayConnection } from '@/features/display/useDisplayConnection'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Projeksiyon ekranı: `#t=` biletiyle bağlanır, canlı durumu çizer (PC §8.11, DESIGN §5.1). */
export default function DisplayPage(): JSX.Element {
  const phase = useDisplayConnection()
  const hasToken = useSyncExternalStore(subscribeSession, () => getToken('display') !== null)
  // Oturum sonradan da düşebilir (401 / iptal): giriş ekranına dönülemez, anahtar yenilenmeli.
  const lost = phase === 'lost' || (phase === 'ready' && !hasToken)
  // Uyarı sayfası uygulama görünümündedir: display ölçeği (100vw/120) telefonda okunmaz.
  const notice = lost || phase === 'error'
  useScreenChrome(notice ? 'home' : 'display', notice ? 'system' : 'paper')
  usePageTitle(useTranslation().t('screens.display'))

  if (lost) return <SessionLost />
  if (phase === 'error') return <ServerProblem />
  if (phase === 'connecting') return <DisplayLoading />
  return (
    <>
      <DisplayLive />
      <ShortcutHelp context="display" />
    </>
  )
}
