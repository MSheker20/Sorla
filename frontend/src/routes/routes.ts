import type { ComponentType } from 'react'
import type { RouteObject } from 'react-router'

import { PageLoading } from '@/components/PageLoading'
import { RouteError } from '@/components/RouteError'
import { RootLayout } from '@/routes/RootLayout'
import { studioRoute } from '@/features/studio/studioRoutes'
import { loadNamespaces, type LazyNamespace } from '@/i18n'

/** Sayfa paketi ve çeviri ad alanları birlikte yüklenir; sayfa çevirisi eksik çizilmez. */
function withNamespaces(
  page: () => Promise<{ default: ComponentType }>,
  namespaces: readonly LazyNamespace[],
): () => Promise<{ Component: ComponentType }> {
  return async () => {
    const [mod] = await Promise.all([page(), loadNamespaces(namespaces)])
    return { Component: mod.default }
  }
}

/**
 * Uygulama rotaları. Her ekran ayrı lazy pakettir (CODING_RULES 7.8);
 * bir ekranın kodu diğerine içe aktarılmaz.
 */
export const routes: RouteObject[] = [
  {
    path: '/',
    Component: RootLayout,
    HydrateFallback: PageLoading,
    ErrorBoundary: RouteError,
    children: [
      {
        index: true,
        lazy: async () => ({ Component: (await import('./LandingPage')).default }),
      },
      {
        path: 'display',
        lazy: withNamespaces(() => import('./DisplayPage'), ['display']),
      },
      {
        path: 'host/pair',
        lazy: withNamespaces(() => import('./HostPairPage'), ['host']),
      },
      {
        path: 'host/:gameId',
        lazy: withNamespaces(() => import('./HostPage'), ['host']),
      },
      {
        path: 'changelog',
        lazy: async () => ({ Component: (await import('./ChangelogPage')).default }),
      },
      {
        path: 'help',
        lazy: withNamespaces(() => import('./HelpPage'), ['help']),
      },
      {
        path: 'set-password',
        lazy: withNamespaces(() => import('@/features/studio/SetPasswordPage'), ['studio']),
      },
      {
        path: 'play',
        lazy: async () => ({ Component: (await import('./PlayPage')).default }),
      },
      {
        // Tema tanıtımının çerçevesi: yalnız örnek veri çizer, stüdyo kendi içinde açar.
        path: 'theme-scene',
        lazy: withNamespaces(() => import('@/features/studio/ThemeScene'), ['display', 'studio']),
      },
      studioRoute,
    ],
  },
]
