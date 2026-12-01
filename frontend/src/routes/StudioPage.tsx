import { useEffect, useRef, useState, useSyncExternalStore, type JSX } from 'react'

import { getToken, subscribeSession } from '@/api/session'
import { StudioLogin } from '@/features/studio/StudioLogin'
import { StudioShell } from '@/features/studio/StudioShell'
import { adminLogout } from '@/features/studio/studioApi'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/**
 * Rota: /studio/* — oturum yoksa giriş formu (adres korunur; girişten sonra aynı sayfa açılır),
 * varsa kabuk + alt rota. 401'de `apiRequest` oturumu siler; bu bileşen girişe döner.
 */
export default function StudioPage(): JSX.Element {
  useScreenChrome('studio', 'system')
  const signedIn = useSyncExternalStore(subscribeSession, () => getToken('admin') !== null)
  const [expired, setExpired] = useState(false)
  const explicitLogout = useRef(false)

  useEffect(
    () =>
      subscribeSession((role) => {
        if (role !== 'admin') return
        if (getToken('admin') !== null) {
          explicitLogout.current = false
          setExpired(false)
        } else {
          // Oturum kendiliğinden kapandıysa (401/iptal) giriş ekranı bunu söyler.
          setExpired(!explicitLogout.current)
        }
      }),
    [],
  )

  if (!signedIn) return <StudioLogin expired={expired} />
  return (
    <StudioShell
      onLogout={() => {
        explicitLogout.current = true
        adminLogout()
      }}
    />
  )
}
