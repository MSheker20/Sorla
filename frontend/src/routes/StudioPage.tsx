import { useEffect, useRef, useState, useSyncExternalStore, type JSX } from 'react'

import { ApiError, resumeAdmin } from '@/api/client'
import { getToken, isRemembered, subscribeSession } from '@/api/session'
import { PageLoading } from '@/components/PageLoading'
import { LoadFailed } from '@/features/studio/LoadFailed'
import { useLook } from '@/features/studio/look'
import { StudioLogin } from '@/features/studio/StudioLogin'
import { StudioShell } from '@/features/studio/StudioShell'
import { adminLogout } from '@/features/studio/studioApi'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/**
 * Rota: /studio/* — oturum yoksa giriş formu (adres korunur; girişten sonra aynı sayfa açılır),
 * varsa kabuk + alt rota. Tarayıcı oturumu hatırlıyorsa form yerine önce sessizce yeni belirteç alınır. 401'de `apiRequest` oturumu siler; bu bileşen girişe döner.
 */
export default function StudioPage(): JSX.Element {
  const look = useLook()
  useScreenChrome('studio', look === 'system' ? 'system' : look === 'dark' ? 'ink' : 'paper')
  const signedIn = useSyncExternalStore(subscribeSession, () => getToken('admin') !== null)
  const [expired, setExpired] = useState(false)
  const explicitLogout = useRef(false)
  // Yalnız sayfa açılışında: sonradan kapanan oturum giriş ekranına döner.
  const [resume, setResume] = useState<'pending' | 'done' | Error>(() => (!signedIn && isRemembered() ? 'pending' : 'done'))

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

  useEffect(() => {
    if (resume !== 'pending') return undefined
    let alive = true
    resumeAdmin().then(
      (ok) => {
        if (!alive) return
        if (!ok) setExpired(true)
        setResume('done')
      },
      (err: unknown) => {
        if (alive) setResume(err instanceof Error ? err : new ApiError('unknown', 0))
      },
    )
    return () => {
      alive = false
    }
  }, [resume])

  if (!signedIn && resume === 'pending') return <PageLoading />
  if (!signedIn && resume instanceof Error) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-paper p-4 text-ink">
        <LoadFailed
          error={resume}
          retry={() => {
            setResume('pending')
          }}
        />
      </main>
    )
  }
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
