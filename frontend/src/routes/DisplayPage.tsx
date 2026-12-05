import { useSyncExternalStore, type JSX } from 'react'

import { ShortcutHelp } from '@/components/ShortcutHelp'
import { getToken, subscribeSession } from '@/api/session'
import { DisplayLive } from '@/features/display/DisplayLive'
import { DisplayLoading, ServerProblem, SessionLost } from '@/features/display/Notices'
import { useDisplayConnection } from '@/features/display/useDisplayConnection'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Projeksiyon ekranı: `#t=` biletiyle bağlanır, canlı durumu çizer (PC §8.11, DESIGN §5.1). */
export default function DisplayPage(): JSX.Element {
  useScreenChrome('display', 'paper')
  const phase = useDisplayConnection()
  const hasToken = useSyncExternalStore(subscribeSession, () => getToken('display') !== null)

  if (phase === 'lost') return <SessionLost />
  if (phase === 'error') return <ServerProblem />
  if (phase === 'connecting') return <DisplayLoading />
  // Oturum sonradan düştü (401 / iptal): giriş ekranına dönülemez, anahtar yenilenmeli.
  if (!hasToken) return <SessionLost />
  return (
    <>
      <DisplayLive />
      <ShortcutHelp context="display" />
    </>
  )
}
