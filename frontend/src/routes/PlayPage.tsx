import { useCallback, useState, useSyncExternalStore, type JSX } from 'react'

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
  // `#c=` adres çubuğundan silinir; ilk render'da bir kez okunur.
  const [hashCode, setHashCode] = useState<string | null>(() => consumeHashParam('c'))
  const [revoked, setRevoked] = useState(false)
  const handleRevoked = useCallback(() => {
    setRevoked(true)
  }, [])

  const handleJoined = useCallback(() => {
    setHashCode(null)
    setRevoked(false)
  }, [])

  // Hash'ten kod geldiyse oturum varsa bile önce katılım denenir (yeni grup kodu eskinin yerini alır).
  if (hashCode !== null || !hasToken) {
    return (
      <JoinScreen
        key={hashCode ?? 'manual'}
        initialCode={hashCode}
        revoked={revoked && hashCode === null}
        onJoined={handleJoined}
      />
    )
  }
  return <PlayLive onRevoked={handleRevoked} />
}
