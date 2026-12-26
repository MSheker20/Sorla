import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState, type CSSProperties, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { QuizPage } from '@/api/types'
import { Icon } from '@/components/Icon'
import { isTypingTarget } from '@/lib/keyboard'

import { errorText } from './errorText'
import { OpenDot, SearchField } from './LibraryCard'
import { PageTitle } from './PageTitle'
import { PlayActions } from './PlayActions'
import { QuizCard, QuizCover } from './QuizCard'
import { RestoreButton } from './RestoreButton'
import { listQuizzes, QUIZ_PAGE_SIZE, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { useThemeLook } from './useThemeLook'
import { btnPrimary, btnSecondary, libraryGrid } from './ui'

/** Üstteki "Açık oyun" şeridi: en son başlatılan oyuna tek dokunuşla dönülür. */
function ResumeStrip({ resume }: { resume: NonNullable<QuizPage['resume']> }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { quiz } = resume
  const title = resolveText(quiz.title, [i18n.language, 'tr', 'en']) || t('quizzes.untitled')
  const look = useThemeLook(quiz.theme_id)
  return (
    <section
      aria-label={t('resume.label')}
      className="flex flex-wrap items-center gap-4 rounded-2 border-(length:--bw-2) border-edge card-fade p-4"
      style={{ '--tint': look.tint } as CSSProperties}
    >
      <div className="w-37 shrink-0 rounded-1">
        <QuizCover item={quiz} />
      </div>
      <div className="min-w-0 flex-1 basis-44">
        <p className="flex items-center gap-1.5 text-sm text-ink-muted">
          <OpenDot />
          {t('quizzes.open_game')}
        </p>
        <h2 className="truncate text-lg font-bold">{title}</h2>
        <p className="text-sm text-ink-muted">
          {resume.question === 0 ? t('resume.lobby') : t('resume.question', { n: resume.question })}, {t('resume.teams', { count: resume.team_count })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/studio/quizzes/${quiz.id}`} className={btnSecondary}>
          {t('quizzes.edit')}
        </Link>
        <PlayActions quizId={quiz.id} openGameId={quiz.open_game_id} name={title} resumeLabel={t('resume.back')} />
      </div>
    </section>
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
        e.target.closest('[data-library-card]')?.querySelector<HTMLButtonElement>('button[data-play]')?.click()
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
  const resume = query.data?.pages[0]?.resume

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3 max-sm:gap-x-2">
        <div className="flex-1 basis-28 max-md:basis-full">
          <PageTitle>{t('quizzes.title')}</PageTitle>
        </div>
        <SearchField id="quiz-search" label={t('quizzes.search')} value={input} shortcut="/" onChange={setInput} />
        <RestoreButton />
        <Link to="/studio/quizzes/new" className={`${btnPrimary} max-sm:px-3`} aria-keyshortcuts="N">
          <Icon name="plus" className="size-4.5" />
          {t('quizzes.create')}
        </Link>
      </div>
      {resume != null && <ResumeStrip resume={resume} />}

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
        <ul aria-label={t('quizzes.title')} className={libraryGrid}>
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
