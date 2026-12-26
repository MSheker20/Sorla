import type { ComponentType } from 'react'
import type { RouteObject } from 'react-router'

import { loadNamespaces, loadStudioNamespace } from '@/i18n'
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
    { index: true, lazy: async () => ({ Component: (await import('./HomePage')).default }) },
    { path: 'quizzes', lazy: async () => ({ Component: (await import('./QuizzesPage')).default }) },
    { path: 'quizzes/new', lazy: async () => ({ Component: (await import('./QuizCreatePage')).default }) },
    { path: 'quizzes/:quizId', lazy: async () => ({ Component: (await import('./QuizEditorPage')).default }) },
    { path: 'quizzes/:quizId/games', lazy: async () => ({ Component: (await import('./GamesPage')).default }) },
    { path: 'quizzes/:quizId/settings', lazy: async () => ({ Component: (await import('./QuizSettingsPage')).default }) },
    { path: 'demo', lazy: async () => ({ Component: (await import('@/features/demo/DemoPage')).default }) },
    { path: 'competitions', lazy: async () => ({ Component: (await import('./CompetitionsPage')).default }) },
    { path: 'competitions/new', lazy: async () => ({ Component: (await import('./CompetitionCreatePage')).default }) },
    { path: 'competitions/:competitionId/teams/cards', lazy: async () => ({ Component: (await import('./TeamCardsPage')).default }) },
    { path: 'competitions/:competitionId/games', lazy: async () => ({ Component: (await import('./CompetitionGamesPage')).default }) },
    { path: 'competitions/:competitionId', lazy: async () => ({ Component: (await import('./CompetitionEditorPage')).default }) },
    { path: 'explore', lazy: async () => ({ Component: (await import('./ExplorePage')).default }) },
    { path: 'explore/:quizId', lazy: async () => ({ Component: (await import('./ExplorePreviewPage')).default }) },
    { path: 'media', lazy: async () => ({ Component: (await import('./MediaPage')).default }) },
    { path: 'themes', lazy: async () => ({ Component: (await import('./ThemesPage')).default }) },
    { path: 'themes/new', lazy: async () => ({ Component: (await import('./ThemeEditorPage')).default }) },
    { path: 'themes/:themeId', lazy: async () => ({ Component: (await import('./ThemeEditorPage')).default }) },
    { path: 'admin', lazy: async () => ({ Component: (await import('./AdminPage')).default }) },
    { path: 'admin/quizzes/:quizId', lazy: async () => ({ Component: (await import('./LockedQuizPage')).default }) },
    { path: 'admin/accounts/:accountId', lazy: async () => ({ Component: (await import('./AdminAccountPage')).default }) },
    {
      path: 'help',
      lazy: async (): Promise<{ Component: ComponentType }> => {
        const [page] = await Promise.all([import('./StudioHelpPage'), loadNamespaces(['help'])])
        return { Component: page.default }
      },
    },
    { path: 'account', lazy: async () => ({ Component: (await import('./AccountPage')).default }) },
  ],
}
