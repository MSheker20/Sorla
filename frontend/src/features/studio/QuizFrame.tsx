import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation, useNavigate, useParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { LocalizedText, Quiz, QuizPage } from '@/api/types'
import { Icon } from '@/components/Icon'

import { errorText } from './errorText'
import { useContextMenu } from './menuContext'
import { PageHeader } from './PageHeader'
import { PlayActions } from './PlayActions'
import { getQuiz, listQuestions, studioKeys } from './studioApi'
import { quizMinutes, resolveText } from './studioLogic'
import { btnIcon, btnSecondary, helpCls } from './ui'

const NAV = `${btnIcon} aria-[current=page]:border-transparent aria-[current=page]:bg-ink aria-[current=page]:text-paper`

/**
 * Quiz sayfalarının ortak çerçevesi: quiz'i yükler; geri oku, başlık, özet satırı, geçmiş oyunlar, ayarlar ve "Oyna/Devam".
 * `editor`: soru editörü geniştir ve kayıt durumunu özet satırının sonundaki yere (`status`) çizer.
 */
export function QuizFrame({ children, editor = false }: { children: (quiz: Quiz, status: HTMLElement | null) => ReactNode; editor?: boolean }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { quizId = '' } = useParams()
  const base = `/studio/quizzes/${quizId}`
  const atEditor = useLocation().pathname === base
  const navigate = useNavigate()
  const openMenu = useContextMenu()
  const [status, setStatus] = useState<HTMLElement | null>(null)
  const query = useQuery({ queryKey: studioKeys.quiz(quizId), queryFn: () => getQuiz(quizId), retry: false })
  const questions = useQuery({ queryKey: studioKeys.questions(quizId), queryFn: () => listQuestions(quizId), retry: false, enabled: editor })

  const listed = useQueryClient()
    .getQueriesData<InfiniteData<QuizPage>>({ queryKey: studioKeys.quizLists() })
    .flatMap(([, data]) => data?.pages ?? [])
    .flatMap((page) => page.items)
    .find((item) => item.id === quizId)

  // Listeden gelindiyse başlık önbellekte vardır: quiz yüklenirken de çizilir, karttaki başlık buraya büyür.
  const header = (text: LocalizedText, locale: string, actions: ReactNode): JSX.Element => {
    const title = resolveText(text, [i18n.language, locale]) || t('quizzes.untitled')
    const back = t(atEditor ? 'quizzes.back' : 'quiz.back')
    const list = questions.data
    return (
      <PageHeader
        title={title}
        back={atEditor ? '/studio/quizzes' : base}
        backLabel={back}
        morph={`quiz-${quizId}`}
        {...(editor
          ? {
              sub: (
                <>
                  {list !== undefined && t(list.length === 0 ? 'quiz.summary_empty' : 'quiz.summary', { count: list.length, minutes: quizMinutes(list) })}
                  <span ref={setStatus} />
                </>
              ),
            }
          : {})}
      >
        {actions}
      </PageHeader>
    )
  }

  if (query.isPending) {
    return (
      <div className={`flex flex-col gap-4 ${editor ? '' : 'max-w-4xl'}`}>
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
  const link = (to: string, icon: 'history' | 'settings', label: string): JSX.Element => (
    <NavLink to={`${base}/${to}`} className={NAV} aria-label={label} title={label}>
      <Icon name={icon} />
    </NavLink>
  )
  return (
    <div className={`flex flex-col gap-4 ${editor ? '' : 'max-w-4xl'}`}>
      {header(
        q.title,
        q.default_locale,
        <>
          <nav aria-label={t('quiz.nav')} className="flex gap-2 max-sm:hidden">
            {link('games', 'history', t('quiz.tab.games'))}
            {link('settings', 'settings', t('quiz.tab.settings'))}
          </nav>
          {/* Telefonda başlığa yer kalsın diye ikisi tek menüdedir. */}
          <button
            type="button"
            className={`${btnIcon} sm:hidden`}
            aria-haspopup="menu"
            aria-label={t('quiz.nav')}
            onClick={(e) => {
              openMenu(e, t('quiz.nav'), [
                { icon: 'history', label: t('quiz.tab.games'), onSelect: () => void navigate(`${base}/games`) },
                { icon: 'settings', label: t('quiz.tab.settings'), onSelect: () => void navigate(`${base}/settings`) },
              ])
            }}
          >
            <Icon name="dots" />
          </button>
          <PlayActions quizId={q.id} openGameId={q.open_game_id} shortcut />
        </>,
      )}
      {q.open_game_id !== null && (
        <p role="status" className={helpCls}>
          {t('quiz.open_game_note')}
        </p>
      )}
      {children(q, status)}
    </div>
  )
}

