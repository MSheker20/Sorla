import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { ViewTransition, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { LocalizedText, Quiz, QuizPage } from '@/api/types'

import { errorText } from './errorText'
import { PlayActions } from './PlayActions'
import { getQuiz, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { btnSecondary, linkCls } from './ui'

const TAB =
  'inline-flex min-h-11 items-center rounded-2 border-(length:--bw-2) border-transparent px-3 text-sm font-bold hover:bg-paper-2 aria-[current=page]:border-ink'

/** Quiz sayfalarının ortak çerçevesi: quiz'i yükler; başlık, "Oyna/Devam", sekmeler ve açık oyun bandı verir. */
export function QuizFrame({ children, wide = false }: { children: (quiz: Quiz) => ReactNode; wide?: boolean }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { quizId = '' } = useParams()
  const query = useQuery({ queryKey: studioKeys.quiz(quizId), queryFn: () => getQuiz(quizId), retry: false })

  const listed = useQueryClient()
    .getQueriesData<InfiniteData<QuizPage>>({ queryKey: studioKeys.quizLists() })
    .flatMap(([, data]) => data?.pages ?? [])
    .flatMap((page) => page.items)
    .find((item) => item.id === quizId)

  // Listeden gelindiyse başlık önbellekte vardır: quiz yüklenirken de çizilir, karttaki başlık buraya büyür.
  const header = (text: LocalizedText, locale: string, actions: ReactNode): JSX.Element => {
    const title = resolveText(text, [i18n.language, locale]) || t('quizzes.untitled')
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b-(length:--bw-2) border-ink pb-3">
        <Link to="/studio/quizzes" className={`${linkCls} shrink-0 no-underline`}>
          {t('quizzes.back')}
        </Link>
        <ViewTransition name={`quiz-${quizId}`} share="morph-title" default="none">
          <h1 className="min-w-0 flex-1 basis-48 truncate text-2xl font-extrabold" title={title}>
            {title}
          </h1>
        </ViewTransition>
        {actions}
      </div>
    )
  }

  if (query.isPending) {
    return (
      <div className={`flex flex-col gap-4 ${wide ? '' : 'max-w-4xl'}`}>
        {listed !== undefined && header(listed.title, 'tr', null)}
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      </div>
    )
  }
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="font-semibold text-bad">{errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}</p>
        <div className="flex gap-3">
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              void query.refetch()
            }}
          >
            {t('status.retry')}
          </button>
          <Link to="/studio/quizzes" className={btnSecondary}>
            {t('quizzes.back')}
          </Link>
        </div>
      </div>
    )
  }

  const q = query.data
  const base = `/studio/quizzes/${q.id}`
  return (
    <div className={`flex flex-col gap-4 ${wide ? '' : 'max-w-4xl'}`}>
      {header(q.title, q.default_locale, <PlayActions quizId={q.id} openGameId={q.open_game_id} shortcut />)}
      <nav aria-label={t('quiz.nav')} className="flex flex-wrap gap-1">
        <NavLink to={base} end className={TAB}>
          {t('quiz.tab.editor')}
        </NavLink>
        <NavLink to={`${base}/games`} className={TAB}>
          {t('quiz.tab.games')}
        </NavLink>
        <NavLink to={`${base}/settings`} className={TAB}>
          {t('quiz.tab.settings')}
        </NavLink>
      </nav>
      {q.open_game_id !== null && (
        <p role="status" className="rounded-2 border-(length:--bw-2) border-warn px-3 py-2 text-sm font-semibold">
          {t('quiz.open_game_note')}
        </p>
      )}
      {children(q)}
    </div>
  )
}

