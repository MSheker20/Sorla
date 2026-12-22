import { useLayoutEffect, useRef, ViewTransition, type JSX } from 'react'
import { NavigationType, Outlet, useLocation, useNavigation, useNavigationType } from 'react-router'

import { PageLoading } from '@/components/PageLoading'
import { useDelayedFlag } from '@/hooks/useDelayedFlag'
import { SLOW_NAV_MS } from '@/lib/pageTransition'

/**
 * Bütün sayfaların ortak kökü: rota değişince eski sayfa solar, yenisi kayarak gelir (DESIGN §6.1).
 * Stüdyo tek sayfa sayılır; kendi içindeki geçişi StudioShell yapar. Lazy paket gelene dek eski sayfa durur.
 */
export function RootLayout(): JSX.Element {
  const { pathname } = useLocation()
  const slow = useDelayedFlag(useNavigation().state !== 'idle', SLOW_NAV_MS)
  const popped = useNavigationType() === NavigationType.Pop
  const lastPath = useRef(pathname)
  // Yeni sayfa başından başlar; aynı sayfada `?tab` değişince kaymaz. Geri/ileri gidişte konumu tarayıcı yönetir.
  useLayoutEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    if (!popped) window.scrollTo(0, 0)
  }, [pathname, popped])
  return (
    <>
      <ViewTransition key={pathname.startsWith('/studio') ? '/studio' : pathname} default="none" enter="page" exit="page">
        <Outlet />
      </ViewTransition>
      {slow && (
        <div className="fixed inset-0 z-(--z-overlay)">
          <PageLoading />
        </div>
      )}
    </>
  )
}
