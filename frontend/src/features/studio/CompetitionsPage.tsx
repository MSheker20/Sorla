import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'
import { safeAssetUrl } from '@/lib/theme'

import { competitionKeys, listCompetitions, type CompetitionListItem } from './competitionApi'
import { openTab, useContextMenu } from './menuContext'
import { errorText } from './errorText'
import { formatRelative } from './formatDate'
import { PageTitle } from './PageTitle'
import { resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, inputCls, labelCls } from './ui'

function CompetitionCard({ item }: { item: CompetitionListItem }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const title = resolveText(item.title, [i18n.language, 'tr', 'en']) || t('competitions.untitled')
  const cover = safeAssetUrl(item.cover_url)
  const played = item.last_played_at === null ? null : formatRelative(i18n.language, item.last_played_at)
  const base = `/studio/competitions/${item.id}`
  const navigate = useNavigate()
  const openMenu = useContextMenu()
  return (
    <li
      onContextMenu={(e) => {
        openMenu(e, title, [
          { icon: 'edit', label: t('quizzes.edit'), onSelect: () => void navigate(base) },
          // Diyalog yarışmanın tam verisini ister: düzenleyicide açılır.
          { icon: item.open_game_id === null ? 'player-play' : 'player-track-next', tone: 'main', label: item.open_game_id === null ? t('play.open') : t('play.resume'), onSelect: () => void navigate(base, { state: { play: true } }) },
          { icon: 'history', group: true, label: t('quizzes.history'), onSelect: () => void navigate(`${base}/games`) },
          {
            icon: 'external-link',
            label: t('menu.new_tab'),
            onSelect: () => {
              openTab(base)
            },
          },
        ])
      }}
      className="flex flex-col rounded-2 border-(length:--bw-2) border-edge bg-paper shadow-(--shadow-stamp)"
    >
      <div className="grid aspect-[16/10] place-items-center overflow-hidden rounded-t-[inherit] bg-paper-2 text-4xl font-extrabold text-ink-muted">
        {cover !== null ? <img src={cover} alt="" className="size-full object-cover" loading="lazy" /> : <span aria-hidden="true">{Array.from(title)[0] ?? '?'}</span>}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h2 className="line-clamp-2 text-lg font-bold">
          <Link to={base} className="hover:underline">
            {title}
          </Link>
        </h2>
        <p className="text-sm text-ink-muted">{t('competitions.stages', { count: item.stage_count })}</p>
        <p className="text-sm text-ink-muted">{played !== null ? t('quizzes.last_played', { when: played }) : t('quizzes.never_played')}</p>
        {item.open_game_id !== null && (
          <p className="w-fit rounded-1 border-(length:--bw-2) border-warn px-2 text-xs font-bold uppercase">{t('quizzes.open_game')}</p>
        )}
      </div>
    </li>
  )
}

/** Rota: /studio/competitions — yarışma kütüphanesi (DESIGN §5.4 Yarışmalar). */
export default function CompetitionsPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const [input, setInput] = useState(q)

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
    queryKey: competitionKeys.list(q),
    queryFn: ({ pageParam }) => listCompetitions({ q, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
  })
  const items = query.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle>{t('competitions.title')}</PageTitle>
        <Link to="/studio/competitions/new" className={btnPrimary}>
          {t('competitions.create')}
        </Link>
      </div>
      <div className="flex max-w-sm flex-col gap-2">
        <label htmlFor="competition-search" className={labelCls}>
          {t('competitions.search')}
        </label>
        <input
          id="competition-search"
          type="search"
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
        <p role="alert" className="font-semibold text-bad">
          {errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}
        </p>
      )}
      {query.isSuccess && items.length === 0 && (
        <div className="flex flex-col items-start gap-3 rounded-2 border-(length:--bw-1) border-line bg-paper-2 p-6">
          <p className="text-lg font-bold">{q === '' ? t('competitions.empty_title') : t('competitions.empty_search')}</p>
          {q === '' && <p className="text-sm text-ink-muted">{t('competitions.empty_help')}</p>}
        </div>
      )}
      {items.length > 0 && (
        <ul aria-label={t('competitions.title')} className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {items.map((item) => (
            <CompetitionCard key={item.id} item={item} />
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
