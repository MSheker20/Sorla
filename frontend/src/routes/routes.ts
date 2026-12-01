import type { RouteObject } from 'react-router'

import { PageLoading } from '@/components/PageLoading'
import { RouteError } from '@/components/RouteError'

/**
 * Uygulama rotaları. Her ekran ayrı lazy pakettir (CODING_RULES 7.8);
 * bir ekranın kodu diğerine içe aktarılmaz.
 */
export const routes: RouteObject[] = [
  {
    path: '/',
    HydrateFallback: PageLoading,
    ErrorBoundary: RouteError,
    children: [
      {
        index: true,
        lazy: async () => ({ Component: (await import('./LandingPage')).default }),
      },
      {
        path: 'display',
        lazy: async () => ({ Component: (await import('./DisplayPage')).default }),
      },
      {
        path: 'host/:competitionId',
        lazy: async () => ({ Component: (await import('./HostPage')).default }),
      },
      {
        path: 'host/:competitionId/cards',
        lazy: async () => ({ Component: (await import('./CardsPage')).default }),
      },
      {
        path: 'play',
        lazy: async () => ({ Component: (await import('./PlayPage')).default }),
      },
      {
        path: 'studio',
        lazy: async () => ({ Component: (await import('./StudioPage')).default }),
      },
    ],
  },
]
