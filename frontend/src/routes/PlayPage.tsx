import { useCallback, useState, useSyncExternalStore, type JSX } from 'react'

import { ShortcutHelp } from '@/components/ShortcutHelp'
import { getToken, consumeHashParam, subscribeSession } from '@/api/session'
import { JoinScreen } from '@/features/play/JoinScreen'
import { PlayLive } from '@/features/play/PlayLive'
import { useScreenChrome } from '@/hooks/useScreenChrome'

export default function PlayPage(): JSX.Element {
  useScreenChrome('play', 'system')
  const hasToken = useSyncExternalStore(
    (onChange) => subscribeSession(onChange),
    () => getToken('play') !== null,
  )
  // `#c=` (grup kodu) ve `#p=` (oyun PIN'i) adres çubuğundan silinir; ilk render'da bir kez okunur.
  const [hash, setHash] = useState(() => ({ code: consumeHashParam('c'), pin: consumeHashParam('p') }))
  const hashCode = hash.code
  const hashPin = hash.pin
  const [revoked, setRevoked] = useState(false)
  const handleRevoked = useCallback(() => {
    setRevoked(true)
  }, [])

  const handleJoined = useCallback(() => {
    setHash({ code: null, pin: null })
    setRevoked(false)
  }, [])

  // Hash'ten kod geldiyse oturum varsa bile önce katılım denenir (yeni grup kodu eskinin yerini alır).
  if (hashCode !== null || hashPin !== null || !hasToken) {
    return (
      <JoinScreen
        key={hashCode ?? hashPin ?? 'manual'}
        initialCode={hashCode}
        initialPin={hashPin}
        revoked={revoked && hashCode === null && hashPin === null}
        onJoined={handleJoined}
      />
    )
  }
  return (
    <>
      <PlayLive onRevoked={handleRevoked} />
      <ShortcutHelp context="play" />
    </>
  )
}
