import { createElement } from 'react'
import type { RouteObject } from 'react-router'
import { Navigate } from 'react-router'

import { PageLoading } from '@/components/PageLoading'

type Section = 'stages' | 'teams' | 'questions'

function section(name: Section): RouteObject {
  return {
    path: `competitions/:competitionId/${name}`,
    lazy: async () => {
      const mod = await import('./SectionPlaceholderPage')
      return { element: createElement(mod.default, { section: name }) }
    },
  }
}

/** /studio alt rotaları. Her sayfa ayrı lazy pakettir; kabuk ve oturum kapısı StudioPage'dedir. */
export const studioRoute: RouteObject = {
  path: 'studio',
  HydrateFallback: PageLoading,
  lazy: async () => ({ Component: (await import('@/routes/StudioPage')).default }),
  children: [
    { index: true, element: createElement(Navigate, { to: '/studio/competitions', replace: true }) },
    { path: 'competitions', lazy: async () => ({ Component: (await import('./CompetitionsPage')).default }) },
    { path: 'competitions/new', lazy: async () => ({ Component: (await import('./CompetitionCreatePage')).default }) },
    { path: 'competitions/:competitionId', lazy: async () => ({ Component: (await import('./CompetitionDetailPage')).default }) },
    section('stages'),
    section('teams'),
    section('questions'),
    { path: 'account', lazy: async () => ({ Component: (await import('./AccountPage')).default }) },
  ],
}
