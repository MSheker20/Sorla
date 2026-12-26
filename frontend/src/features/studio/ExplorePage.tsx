import { useInfiniteQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { ExploreCard as Card } from '@/api/types'

import { localeNames } from './errorText'
import { AUDIENCES, CATEGORIES } from './explore'
import { exploreKeys, listExplore, type ExploreFilters } from './exploreApi'
import { LibraryCard, SearchField } from './LibraryCard'
import { LoadFailed } from './LoadFailed'
import { PageTitle } from './PageTitle'
import { QuizCover } from './QuizCard'
import { CONTENT_LOCALES, resolveText } from './studioLogic'
import { btnSecondary, chipCls, helpCls, libraryGrid } from './ui'
import { useMe } from './useMe'
import { useThemeLook } from './useThemeLook'
import { useUrlSearch } from './useUrlSearch'

/** Rota: /studio/explore — hesapların paylaştığı quizler: arama, süzgeç, sıralama (docs/EXPLORE.md). */
export default function ExplorePage(): JSX.Element {
  const me = useMe()
  if (me.data?.capabilities?.explore === false) return <ExploreClosed />
  return <ExploreList />
}

/** `explore` yetkisi kapalı hesap; menüde bağlantı yoktur, adres elle açılmış olabilir. */
export function ExploreClosed(): JSX.Element {
  const { t } = useTranslation('studio')
  return (
    <div className="flex flex-col items-start gap-4">
      <PageTitle>{t('nav.explore')}</PageTitle>
      <p>{t('explore.closed')}</p>
      <Link to="/studio/quizzes" className={btnSecondary}>
        {t('quizzes.back')}
      </Link>
    </div>
  )
}

function ExploreList(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { q, input, setInput } = useUrlSearch()
  const [params, setParams] = useSearchParams()
  // Adres elle değiştirilebilir: bilinmeyen değer süzgeç sayılmaz.
  const known = (key: string, values: readonly string[]): string => values.find((v) => v === params.get(key)) ?? ''
  const filters: ExploreFilters = {
    q,
    category: known('category', CATEGORIES),
    audience: known('audience', AUDIENCES),
    locale: known('locale', CONTENT_LOCALES),
    sort: params.get('sort') === 'most_added' ? 'most_added' : 'recent',
  }
  const filtered = q !== '' || filters.category !== '' || filters.audience !== '' || filters.locale !== ''
  const query = useInfiniteQuery({
    queryKey: exploreKeys.list(filters),
    queryFn: ({ pageParam }) => listExplore(filters, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
  })
  // Eklenme sayısı sayfalar arasında değişirse aynı quiz iki kez gelebilir.
  const items = [...new Map((query.data?.pages ?? []).flatMap((p) => p.items).map((x) => [x.id, x])).values()]

  const select = (key: string, label: string, value: string, options: readonly (readonly [string, string])[]): JSX.Element => (
    <select
      aria-label={label}
      className="select-menu min-h-11 rounded-pill border-(length:--bw-2) border-field-edge bg-field px-3 text-sm font-semibold max-sm:w-full"
      value={value}
      onChange={(e) => {
        const { value: next } = e.target
        setParams(
          (p) => {
            const out = new URLSearchParams(p)
            if (next === '' || next === 'recent') out.delete(key)
            else out.set(key, next)
            return out
          },
          { replace: true },
        )
      }}
    >
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  )

  if (isApiError(query.error) && query.error.code === 'capability_disabled') return <ExploreClosed />
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 basis-28 max-md:basis-full">
          <PageTitle>{t('nav.explore')}</PageTitle>
        </div>
        <SearchField id="explore-search" label={t('explore.search')} value={input} maxLength={100} onChange={setInput} />
      </div>
      <div role="group" aria-label={t('explore.filters')} className="flex flex-wrap gap-2 max-sm:grid max-sm:grid-cols-2">
        {select('category', t('explore.category_label'), filters.category, [['', t('explore.all_categories')], ...CATEGORIES.map((c) => [c, t(`explore.category.${c}`)] as const)])}
        {select('audience', t('explore.audience_label'), filters.audience, [['', t('explore.all_audiences')], ...AUDIENCES.map((a) => [a, t(`explore.audience.${a}`)] as const)])}
        {select('locale', t('explore.locale_label'), filters.locale, [['', t('explore.all_locales')], ...CONTENT_LOCALES.map((l) => [l, localeNames(i18n, [l])] as const)])}
        {select('sort', t('explore.sort_label'), filters.sort, (['recent', 'most_added'] as const).map((s) => [s, t(`explore.sort.${s}`)] as const))}
      </div>
      {query.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {query.isError && query.data === undefined && <LoadFailed error={query.error} retry={() => void query.refetch()} />}
      <p role="status" className="sr-only">
        {items.length > 0 && t('explore.shown', { count: items.length })}
      </p>
      {query.isSuccess && items.length === 0 && (
        <div className="flex flex-col items-start gap-3 rounded-2 border-(length:--bw-1) border-line bg-paper-2 p-6">
          <p role="status" className="text-lg font-bold">
            {t(filtered ? 'explore.no_match' : 'explore.empty_title')}
          </p>
          <p className={helpCls}>{t(filtered ? 'explore.no_match_help' : 'explore.empty_help')}</p>
          {filtered && (
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setInput('')
                setParams(filters.sort === 'recent' ? {} : { sort: filters.sort }, { replace: true })
                document.getElementById('explore-search')?.focus()
              }}
            >
              {t('explore.clear')}
            </button>
          )}
        </div>
      )}
      {items.length > 0 && (
        <ul aria-label={t('nav.explore')} className={libraryGrid}>
          {items.map((item) => (
            <ExploreCard key={item.id} item={item} />
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <div>
          <button type="button" className={btnSecondary} disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {query.isFetchingNextPage ? t('status.loading') : t('quizzes.load_more')}
          </button>
        </div>
      )}
    </div>
  )
}

function ExploreCard({ item }: { item: Card }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const look = useThemeLook(item.theme_id)
  return (
    <LibraryCard
      title={resolveText(item.title, [i18n.language, item.default_locale]) || t('quizzes.untitled')}
      to={`/studio/explore/${item.id}`}
      tint={look.tint}
      cover={<QuizCover item={item} />}
      detail={
        <>
          <p className="flex flex-wrap items-center gap-1.5 font-semibold wrap-anywhere text-ink">
            {item.account_name}
            {item.mine && <span className={chipCls}>{t('explore.mine')}</span>}
          </p>
          <p>
            {t('quizzes.questions', { count: item.question_count })} · {localeNames(i18n, item.content_locales)}
          </p>
        </>
      }
      morph={`explore-${item.id}`}
      footer={
        <>
          <span>
            {t(`explore.category.${item.category}`)} · {t(`explore.audience.${item.audience}`)}
          </span>
          <span className="ml-auto">{t('explore.copies', { count: item.copy_count })}</span>
        </>
      }
    />
  )
}
