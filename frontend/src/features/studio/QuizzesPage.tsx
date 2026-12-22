import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState, ViewTransition, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { QuizListItem } from '@/api/types'
import { safeAssetUrl } from '@/lib/theme'

import { isTypingTarget } from '@/lib/keyboard'

import { openTab, useContextMenu } from './menuContext'
import { errorText } from './errorText'
import { formatRelative } from './formatDate'
import { PageTitle } from './PageTitle'
import { PlayActions } from './PlayActions'
import { RestoreButton } from './RestoreButton'
import { listQuizzes, QUIZ_PAGE_SIZE, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, inputCls, labelCls, linkCls } from './ui'

function QuizCard({ item }: { item: QuizListItem }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const title = resolveText(item.title, [i18n.language, 'tr', 'en']) || t('quizzes.untitled')
  const cover = safeAssetUrl(item.cover_url)
  const played = item.last_played_at === null ? null : formatRelative(i18n.language, item.last_played_at)
  const base = `/studio/quizzes/${item.id}`
  const navigate = useNavigate()
  const openMenu = useContextMenu()
  const go = (to: string) => () => {
    void navigate(to)
  }
  return (
    <li
      data-quiz-card
      onContextMenu={(e) => {
        const card = e.currentTarget
        openMenu(e, title, [
          {
            icon: item.open_game_id === null ? 'player-play' : 'player-track-next',
            tone: 'main',
            label: item.open_game_id === null ? t('play.open') : t('play.resume'),
            onSelect: () => {
              card.querySelector<HTMLButtonElement>('button[data-play]')?.click()
            },
          },
          { icon: 'edit', label: t('quizzes.edit'), onSelect: go(base) },
          {
            icon: 'external-link',
            label: t('menu.new_tab'),
            onSelect: () => {
              openTab(base)
            },
          },
          { icon: 'history', group: true, label: t('quizzes.history'), onSelect: go(`${base}/games`) },
          { icon: 'settings', label: t('quizzes.settings_delete'), onSelect: go(`${base}/settings`) },
        ])
      }}
      className="flex flex-col rounded-2 border-(length:--bw-2) border-edge bg-paper shadow-(--shadow-stamp)"
    >
      <div className="grid aspect-[16/10] place-items-center overflow-hidden rounded-t-[inherit] bg-paper-2 text-4xl font-extrabold text-ink-muted">
        {cover !== null ? <img src={cover} alt="" className="size-full object-cover" loading="lazy" /> : <span aria-hidden="true">{Array.from(title)[0] ?? '?'}</span>}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <ViewTransition name={`quiz-${item.id}`} share="morph-title" default="none">
          <h2 className="line-clamp-2 text-lg font-bold">
            <Link to={base} className="hover:underline">
              {title}
            </Link>
          </h2>
        </ViewTransition>
        <p className="text-sm text-ink-muted">
          {t('quizzes.questions', { count: item.question_count })}
        </p>
        <p className="text-sm text-ink-muted">{played !== null ? t('quizzes.last_played', { when: played }) : t('quizzes.never_played')}</p>
        {item.open_game_id !== null && (
          <p className="w-fit rounded-1 border-(length:--bw-2) border-warn px-2 text-xs font-bold uppercase">{t('quizzes.open_game')}</p>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          <PlayActions quizId={item.id} openGameId={item.open_game_id} name={title} />
          <details className="relative">
            <summary className={`${btnSecondary} cursor-pointer list-none`} aria-label={t('quizzes.more', { title })}>
              <span aria-hidden="true">⋯</span>
            </summary>
            <ul className="absolute right-0 z-(--z-sticky) mt-1 flex w-44 flex-col rounded-2 border-(length:--bw-2) border-edge bg-paper p-1 text-sm shadow-(--shadow-stamp)">
              <li>
                <Link to={base} className={`${linkCls} block px-2 py-2 no-underline`}>
                  {t('quizzes.edit')}
                </Link>
              </li>
              <li>
                <Link to={`${base}/games`} className={`${linkCls} block px-2 py-2 no-underline`}>
                  {t('quizzes.history')}
                </Link>
              </li>
              <li>
                <Link to={`${base}/settings`} className={`${linkCls} block px-2 py-2 no-underline`}>
                  {t('quizzes.settings_delete')}
                </Link>
              </li>
            </ul>
          </details>
        </div>
      </div>
    </li>
  )
}

/** Rota: /studio/quizzes — kart kütüphanesi: arama, imleç sayfalama, "Yeni quiz" (DESIGN §5.4). */
export default function QuizzesPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const [input, setInput] = useState(q)
  const navigate = useNavigate()

  // `/` aramaya odaklanır, `N` yeni quiz, `P` odaktaki kartın "Oyna"/"Devam" düğmesini tetikler (DESIGN §5.5).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return
      if (e.key === '/') {
        e.preventDefault()
        document.getElementById('quiz-search')?.focus()
      } else if (e.code === 'KeyN' && !e.shiftKey) {
        e.preventDefault()
        void navigate('/studio/quizzes/new')
      } else if (e.code === 'KeyP' && !e.shiftKey && e.target instanceof HTMLElement) {
        e.target.closest('[data-quiz-card]')?.querySelector<HTMLButtonElement>('button[data-play]')?.click()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [navigate])

  // Yazma durunca aranır (300 ms); adres çubuğundaki `q` kaynaktır.
  useEffect(() => {
    if (input === q) return undefined
    const id = setTimeout(() => {
      const next = new URLSearchParams(params)
      if (input.trim() === '') next.delete('q')
      else next.set('q', input.trim())
      setParams(next, { replace: true })
    }, 300)
    return () => {
      clearTimeout(id)
    }
  }, [input, q, params, setParams])

  const query = useInfiniteQuery({
    queryKey: studioKeys.quizList(q),
    queryFn: ({ pageParam }) => listQuizzes({ q, cursor: pageParam, limit: QUIZ_PAGE_SIZE }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
  })
  const items = query.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle>{t('quizzes.title')}</PageTitle>
        <div className="flex flex-wrap items-start gap-3">
          <RestoreButton />
          <Link to="/studio/quizzes/new" className={btnPrimary} aria-keyshortcuts="N">
            {t('quizzes.create')}
          </Link>
        </div>
      </div>

      <div className="flex max-w-sm flex-col gap-2">
        <label htmlFor="quiz-search" className={labelCls}>
          {t('quizzes.search')}
        </label>
        <input
          id="quiz-search"
          type="search"
          aria-keyshortcuts="/"
          className={inputCls}
          value={input}
          autoComplete="off"
          onChange={(e) => {
            setInput(e.target.value)
          }}
        />
      </div>

      {query.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {query.isError && (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="font-semibold text-bad">{errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}</p>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              void query.refetch()
            }}
          >
            {t('status.retry')}
          </button>
        </div>
      )}
      {query.isSuccess && items.length === 0 && (
        <div className="flex flex-col items-start gap-3 rounded-2 border-(length:--bw-1) border-line bg-paper-2 p-6">
          <p className="text-lg font-bold">{q === '' ? t('quizzes.empty_title') : t('quizzes.empty_search')}</p>
          {q === '' && (
            <Link to="/studio/quizzes/new" className={btnPrimary}>
              {t('quizzes.empty_action')}
            </Link>
          )}
        </div>
      )}
      {items.length > 0 && (
        <ul aria-label={t('quizzes.title')} className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {items.map((item) => (
            <QuizCard key={item.id} item={item} />
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <div>
          <button
            type="button"
            className={btnSecondary}
            disabled={query.isFetchingNextPage}
            onClick={() => {
              void query.fetchNextPage()
            }}
          >
            {query.isFetchingNextPage ? t('status.loading') : t('quizzes.load_more')}
          </button>
        </div>
      )}
    </div>
  )
}
