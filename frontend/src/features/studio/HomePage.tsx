import { useQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { Icon } from '@/components/Icon'
import type { GameListItem } from '@/api/types'

import { ErrorAlert } from './ErrorAlert'
import { useShellActions } from './joinContext'
import { formatDateTime, formatRelative } from './formatDate'
import { OpenDot } from './LibraryCard'
import { OpenGameActions } from './OpenGameActions'
import { PageTitle } from './PageTitle'
import { QuizCard } from './QuizCard'
import { listAccountGames, listQuizzes, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, headingCls, helpCls, libraryGrid, linkCls } from './ui'

const RECENT_QUIZZES = 3
const rowCls = 'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2 border-(length:--bw-2) border-edge p-4'

/** Rota: /studio — anasayfa: açık oyunlar, son quizler ve son sonuçlar; logoya basınca açılır (DESIGN §5.4). */
export default function HomePage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { openJoin } = useShellActions()
  const games = useQuery({ queryKey: studioKeys.accountGames(), queryFn: listAccountGames, retry: false })
  const quizzes = useQuery({ queryKey: [...studioKeys.quizLists(), 'recent'], queryFn: () => listQuizzes({ limit: RECENT_QUIZZES }), retry: false })
  const titleOf = (g: GameListItem): string => resolveText(g.title, [i18n.language, 'tr', 'en']) || t('quizzes.untitled')
  const open = games.data?.open ?? []
  const finished = games.data?.finished ?? []

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 max-md:basis-full">
          <PageTitle>{t('home.title')}</PageTitle>
        </div>
        <Link to="/studio/demo" className={`${btnSecondary} max-md:flex-1`}>
          {t('demo.title')}
        </Link>
        <Link to="/studio/quizzes/new" className={`${btnPrimary} max-md:flex-1`}>
          <Icon name="plus" className="size-4.5" />
          {t('quizzes.create')}
        </Link>
        {/* Geniş ekranda yan menüdedir. */}
        <button type="button" className={`${btnSecondary} max-md:basis-full md:hidden`} onClick={openJoin}>
          <Icon name="door-enter" className="size-4.5" />
          {t('join.title')}
        </button>
      </div>

      {(games.isPending || quizzes.isPending) && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {(games.isError || quizzes.isError) && <ErrorAlert error={games.error ?? quizzes.error} />}

      {open.length > 0 && (
        <section aria-labelledby="home-open" className="flex flex-col gap-3">
          <h2 id="home-open" className={headingCls}>
            {t('home.open')}
          </h2>
          <ul className="flex flex-col gap-3">
            {open.map((g) => {
              const title = titleOf(g)
              const when = formatRelative(i18n.language, g.started_at)
              return (
                <li key={g.id} className={rowCls}>
                  <div className="min-w-0 flex-1 basis-52">
                    <h3 className="flex items-center gap-2 font-bold">
                      <OpenDot />
                      <span className="truncate">{title}</span>
                    </h3>
                    <p className="text-sm text-ink-muted">
                      {t('quizzes.teams', { count: g.team_count })}
                      {when !== null && ` · ${t('home.opened', { when })}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <OpenGameActions gameId={g.id} resumeLabel={t('play.resume')} name={title} />
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {quizzes.isSuccess && (
        <section aria-labelledby="home-quizzes" className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="home-quizzes" className={headingCls}>
              {t('home.quizzes')}
            </h2>
            {quizzes.data.items.length > 0 && (
              <Link to="/studio/quizzes" className={linkCls}>
                {t('home.all_quizzes')}
              </Link>
            )}
          </div>
          {quizzes.data.items.length === 0 ? (
            <p className={helpCls}>{t('quizzes.empty_title')}</p>
          ) : (
            <ul className={libraryGrid}>
              {quizzes.data.items.map((item) => (
                <QuizCard key={item.id} item={item} />
              ))}
            </ul>
          )}
        </section>
      )}

      {finished.length > 0 && (
        <section aria-labelledby="home-results" className="flex flex-col gap-3">
          <h2 id="home-results" className={headingCls}>
            {t('home.results')}
          </h2>
          <ul className="flex flex-col gap-3">
            {finished.map((g) => {
              const title = titleOf(g)
              const winner = g.winner === null ? '' : resolveText(g.winner.name, [i18n.language, 'tr', 'en'])
              const owner = g.quiz_id !== null ? `quizzes/${g.quiz_id}` : `competitions/${g.competition_id ?? ''}`
              return (
                <li key={g.id} className={rowCls}>
                  <div className="min-w-0 flex-1 basis-52">
                    <h3 className="truncate font-bold">{title}</h3>
                    <p className="text-sm text-ink-muted">
                      {winner !== '' && `${t('games.winner', { name: winner })} · `}
                      {formatDateTime(i18n.language, g.finished_at ?? g.started_at)}
                    </p>
                  </div>
                  <Link to={`/studio/${owner}/games?oyun=${g.id}`} className={btnSecondary} aria-label={`${t('home.see_results')}: ${title}`}>
                    {t('home.see_results')}
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
