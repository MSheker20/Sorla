import { NavigationType, type createBrowserRouter } from 'react-router'

/** Sayfa paketi bundan geç gelirse "Yükleniyor" görünür ve geçiş hareketi atlanır. */
export const SLOW_NAV_MS = 300

type Router = Pick<ReturnType<typeof createBrowserRouter>, 'state' | 'subscribe'>

/** Üst sayfaya dönen bağlantı ("‹ Quizler") geri sayılır. */
export function isBack(from: string, to: string): boolean {
  return from !== to && from.startsWith(to.endsWith('/') ? to : `${to}/`)
}

/**
 * Sayfa değişmeden hemen önce `<html data-nav>` yazar; index.css geçişin yönünü buradan okur.
 * Tarayıcının geri/ileri tuşunda paket hazırsa React geçişi atlar: sayfa ve kaydırma konumu anında geri gelmelidir.
 * RouterProvider'dan önce abone olunmalı (App.tsx).
 */
export function trackNavigation(router: Router): void {
  let path = router.state.location.pathname
  let loadingSince: number | null = null
  router.subscribe((state) => {
    if (state.navigation.state !== 'idle') {
      loadingSince ??= performance.now()
      return
    }
    const slow = loadingSince !== null && performance.now() - loadingSince > SLOW_NAV_MS
    loadingSince = null
    const nextPath = state.location.pathname
    if (nextPath !== path) {
      document.documentElement.dataset.nav = slow ? 'none' : state.historyAction === NavigationType.Pop || isBack(path, nextPath) ? 'back' : 'forward'
    }
    path = nextPath
  })
}
