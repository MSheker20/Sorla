import { useCallback, useEffect, useState, useSyncExternalStore, type JSX } from 'react'

import { ShortcutHelp } from '@/components/ShortcutHelp'
import { consumeHashParam, getSession, getToken, subscribeSession } from '@/api/session'
import { JoinScreen } from '@/features/play/JoinScreen'
import { PlayLive } from '@/features/play/PlayLive'

interface Entry {
  code: string | null
  pin: string | null
}

/**
 * `#c=` (grup kodu) ve `#p=` (oyun PIN'i) okunur ve adres çubuğundan silinir; ikisi de yoksa null.
 * Zaten içinde olunan oyunun PIN'i yeni katılım sayılmaz: aynı QR'ı okutan telefon grubuna döner.
 */
function readEntry(): Entry | null {
  const code = consumeHashParam('c')
  const pin = consumeHashParam('p')
  if (code === null && pin === null) return null
  return { code, pin: getSession('play')?.pin === pin ? null : pin }
}

export default function PlayPage(): JSX.Element {
  const hasToken = useSyncExternalStore(
    (onChange) => subscribeSession(onChange),
    () => getToken('play') !== null,
  )
  // `seq`: aynı QR yeniden okutulunca katılım baştan denensin (JoinScreen anahtarı değişir).
  const [entry, setEntry] = useState(() => ({ seq: 0, code: null, pin: null, ...readEntry() }))
  const { code, pin } = entry
  const [revoked, setRevoked] = useState(false)
  // QR açık sekmeye düşerse sayfa yeniden yüklenmez, yalnız adresin `#` parçası değişir.
  useEffect(() => {
    const onHash = (): void => {
      const next = readEntry()
      if (next === null) return
      setEntry((cur) => ({ seq: cur.seq + 1, ...next }))
      setRevoked(false)
    }
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('hashchange', onHash)
    }
  }, [])

  const handleJoined = useCallback(() => {
    setEntry((cur) => ({ ...cur, code: null, pin: null }))
    setRevoked(false)
  }, [])

  // Hash'ten kod geldiyse oturum varsa bile önce katılım denenir (yeni grup kodu eskinin yerini alır).
  if (code !== null || pin !== null || !hasToken) {
    return (
      <JoinScreen
        key={`${String(entry.seq)}:${code ?? pin ?? 'manual'}`}
        initialCode={code}
        initialPin={pin}
        revoked={revoked && code === null && pin === null}
        onJoined={handleJoined}
      />
    )
  }
  return (
    <>
      <PlayLive onRevoked={setRevoked} />
      <ShortcutHelp context="play" />
    </>
  )
}
