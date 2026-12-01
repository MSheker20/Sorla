import { createElement } from 'react'
import type { RouteObject } from 'react-router'
import { Navigate } from 'react-router'

import { loadStudioNamespace } from '@/i18n'
import { PageLoading } from '@/components/PageLoading'

/** /studio alt rotaları. Her sayfa ayrı lazy pakettir; kabuk ve oturum kapısı StudioPage'dedir. */
export const studioRoute: RouteObject = {
  path: 'studio',
  HydrateFallback: PageLoading,
  lazy: async () => {
    const [page] = await Promise.all([import('@/routes/StudioPage'), loadStudioNamespace()])
    return { Component: page.default }
  },
  children: [
    { index: true, element: createElement(Navigate, { to: '/studio/competitions', replace: true }) },
    { path: 'competitions', lazy: async () => ({ Component: (await import('./CompetitionsPage')).default }) },
    { path: 'competitions/new', lazy: async () => ({ Component: (await import('./CompetitionCreatePage')).default }) },
    { path: 'competitions/:competitionId', lazy: async () => ({ Component: (await import('./CompetitionDetailPage')).default }) },
    { path: 'competitions/:competitionId/stages', lazy: async () => ({ Component: (await import('./StagesPage')).default }) },
    { path: 'competitions/:competitionId/teams', lazy: async () => ({ Component: (await import('./TeamsPage')).default }) },
    { path: 'competitions/:competitionId/questions', lazy: async () => ({ Component: (await import('./QuestionsPage')).default }) },
    { path: 'media', lazy: async () => ({ Component: (await import('./MediaPage')).default }) },
    { path: 'themes', lazy: async () => ({ Component: (await import('./ThemesPage')).default }) },
    { path: 'admins', lazy: async () => ({ Component: (await import('./AdminsPage')).default }) },
    { path: 'account', lazy: async () => ({ Component: (await import('./AccountPage')).default }) },
  ],
}
