import { redirect, replace, type RouteObject } from 'react-router'

import { loadStudioNamespace } from '@/i18n'
import { PageLoading } from '@/components/PageLoading'

/**
 * Yönlendirme sayfa çizilmeden biter; yoksa stüdyoya geçiş iki kez oynardı. Adres çubuğu zaten /studio ise (doğrudan
 * açılış, geri tuşu) o kayıt değiştirilir; bağlantıyla gelindiyse önceki sayfanın kaydı korunur.
 */
function toQuizzes({ request }: { request: Request }): Response {
  const here = window.location.pathname === new URL(request.url).pathname
  return (here ? replace : redirect)('/studio/quizzes')
}

/** /studio alt rotaları. Her sayfa ayrı lazy pakettir; kabuk ve oturum kapısı StudioPage'dedir. */
export const studioRoute: RouteObject = {
  path: 'studio',
  HydrateFallback: PageLoading,
  lazy: async () => {
    const [page] = await Promise.all([import('@/routes/StudioPage'), loadStudioNamespace()])
    return { Component: page.default }
  },
  children: [
    { index: true, loader: toQuizzes },
    { path: 'quizzes', lazy: async () => ({ Component: (await import('./QuizzesPage')).default }) },
    { path: 'quizzes/new', lazy: async () => ({ Component: (await import('./QuizCreatePage')).default }) },
    { path: 'quizzes/:quizId', lazy: async () => ({ Component: (await import('./QuizEditorPage')).default }) },
    { path: 'quizzes/:quizId/games', lazy: async () => ({ Component: (await import('./GamesPage')).default }) },
    { path: 'quizzes/:quizId/settings', lazy: async () => ({ Component: (await import('./QuizSettingsPage')).default }) },
    { path: 'competitions', lazy: async () => ({ Component: (await import('./CompetitionsPage')).default }) },
    { path: 'competitions/new', lazy: async () => ({ Component: (await import('./CompetitionCreatePage')).default }) },
    { path: 'competitions/:competitionId/teams/cards', lazy: async () => ({ Component: (await import('./TeamCardsPage')).default }) },
    { path: 'competitions/:competitionId/games', lazy: async () => ({ Component: (await import('./CompetitionGamesPage')).default }) },
    { path: 'competitions/:competitionId', lazy: async () => ({ Component: (await import('./CompetitionEditorPage')).default }) },
    { path: 'media', lazy: async () => ({ Component: (await import('./MediaPage')).default }) },
    { path: 'themes', lazy: async () => ({ Component: (await import('./ThemesPage')).default }) },
    { path: 'themes/new', lazy: async () => ({ Component: (await import('./ThemeEditorPage')).default }) },
    { path: 'themes/:themeId', lazy: async () => ({ Component: (await import('./ThemeEditorPage')).default }) },
    { path: 'account', lazy: async () => ({ Component: (await import('./AccountPage')).default }) },
  ],
}
