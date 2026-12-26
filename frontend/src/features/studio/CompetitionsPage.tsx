import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'
import { Icon } from '@/components/Icon'
import { safeAssetUrl } from '@/lib/theme'

import { competitionKeys, listCompetitions, type CompetitionListItem } from './competitionApi'
import { openTab, useContextMenu } from './menuContext'
import { errorText } from './errorText'
import { formatRelative } from './formatDate'
import { LibraryCard, OpenDot, RoundPlay, SearchField } from './LibraryCard'
import { PageTitle } from './PageTitle'
import { ThemeDot } from './QuestionScene'
import { resolveText } from './studioLogic'
import { useThemeLook } from './useThemeLook'
import { btnPrimary, btnSecondary, libraryGrid } from './ui'

type ThemeLook = ReturnType<typeof useThemeLook>

/** Kapak: yüklenen görsel; yoksa yarışmanın temasında adı ve etapları. Ölçüler kutunun genişliğine bağlıdır (cqw). */
function CompetitionCover({ item, title, colors }: { item: CompetitionListItem; title: string; colors: ThemeLook['colors'] }): JSX.Element {
  const { i18n } = useTranslation('studio')
  const cover = safeAssetUrl(item.cover_url)
  if (cover !== null) return <img src={cover} alt="" className="aspect-video w-full rounded-[inherit] object-cover" loading="lazy" />
  const names = item.stage_names.map((name) => resolveText(name, [i18n.language, 'tr', 'en']))
  // En çok üç satır sığar; fazlası son satırda sayı olarak durur.
  const shown = names.length > 3 ? names.slice(0, 2) : names
  return (
    <span
      aria-hidden="true"
      className="@container relative block aspect-video overflow-hidden rounded-[inherit] text-left shadow-[inset_0_0_0_1px_color-mix(in_srgb,currentColor_13%,transparent)]"
      style={{ background: colors.background, color: colors.text }}
    >
      <span className="flex h-full flex-col gap-[3cqw] p-[5cqw] font-bold">
        <span className="flex min-h-0 flex-1 flex-col gap-[2.6cqw]">
          <span className="line-clamp-2 text-[8cqw] leading-tight font-extrabold wrap-anywhere">{title}</span>
          <span className="h-[1.6cqw] w-[22%] shrink-0 rounded-pill" style={{ background: colors.primary }} />
        </span>
        <span className="flex max-w-[76%] flex-col items-start gap-[1.4cqw] text-[3.8cqw]">
          {shown.map((name, i) => (
            <span key={i} className="flex max-w-full items-center gap-[2cqw]">
              <span className="grid size-[5.4cqw] shrink-0 place-items-center rounded-[1.2cqw] text-[3.2cqw]" style={{ background: colors.surface }}>
                {i + 1}
              </span>
              <span className="truncate">{name === '' ? '…' : name}</span>
            </span>
          ))}
          {names.length > shown.length && <span className="pl-[7.4cqw]">+{names.length - shown.length}</span>}
        </span>
      </span>
    </span>
  )
}

function CompetitionCard({ item }: { item: CompetitionListItem }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const title = resolveText(item.title, [i18n.language, 'tr', 'en']) || t('competitions.untitled')
  const look = useThemeLook(item.theme_id)
  const when = item.last_played_at === null ? null : formatRelative(i18n.language, item.last_played_at)
  const detail = `${t('competitions.stages', { count: item.stage_count })} · ${when !== null ? t('quizzes.played', { when }) : t('quizzes.never_played')}`
  const base = `/studio/competitions/${item.id}`
  const navigate = useNavigate()
  const openMenu = useContextMenu()
  const playLabel = item.open_game_id === null ? t('play.open') : t('play.resume')
  // Diyalog yarışmanın tam verisini ister: düzenleyicide açılır.
  const play = (): void => {
    void navigate(base, { state: { play: true } })
  }
  return (
    <LibraryCard
      title={title}
      to={base}
      tint={look.tint}
      cover={<CompetitionCover item={item} title={title} colors={look.colors} />}
      play={<RoundPlay openGameId={item.open_game_id} label={playLabel} name={title} onClick={play} />}
      detail={detail}
      morph={`competition-${item.id}`}
      onMenu={(e) => {
        openMenu(
          e,
          title,
          [
            { icon: item.open_game_id === null ? 'player-play' : 'player-track-next', tone: 'main', label: playLabel, onSelect: play },
            { icon: 'bulb', label: t('demo.try'), onSelect: () => void navigate(`/studio/demo?competition=${item.id}`) },
            { icon: 'edit', label: t('quizzes.edit'), onSelect: () => void navigate(base) },
            {
              icon: 'external-link',
              label: t('menu.new_tab'),
              onSelect: () => {
                openTab(base)
              },
            },
            { icon: 'history', group: true, label: t('quizzes.history'), onSelect: () => void navigate(`${base}/games`) },
          ],
          { detail, tint: look.tint },
        )
      }}
      footer={
        item.open_game_id !== null ? (
          <>
            <OpenDot />
            {t('quizzes.open_game')}
          </>
        ) : (
          <>
            <ThemeDot colors={look.colors} />
            {look.name}
          </>
        )
      }
    />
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
      <div className="flex flex-wrap items-center gap-3 max-sm:gap-x-2">
        <div className="flex-1 basis-28 max-md:basis-full">
          <PageTitle>{t('competitions.title')}</PageTitle>
        </div>
        <SearchField id="competition-search" label={t('competitions.search')} value={input} onChange={setInput} />
        <Link to="/studio/competitions/new" className={`${btnPrimary} max-sm:px-3`}>
          <Icon name="plus" className="size-4.5" />
          {t('competitions.create')}
        </Link>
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
        <ul aria-label={t('competitions.title')} className={libraryGrid}>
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
