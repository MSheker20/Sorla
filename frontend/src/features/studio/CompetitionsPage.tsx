import { useInfiniteQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { CompetitionStatus } from '@/api/types'

import { errorText, studioText } from './errorText'
import { StatusBadge } from './StatusBadge'
import { listCompetitions, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, headingCls, inputCls, labelCls, linkCls } from './ui'

const STATUSES: readonly CompetitionStatus[] = ['draft', 'ready', 'live', 'finished', 'archived']
const PAGE_SIZE = 20

/** Rota: /studio/competitions — durum süzgeçli, imleç sayfalamalı liste (PC §8.3). */
export default function CompetitionsPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const [params, setParams] = useSearchParams()
  const raw = params.get('status') ?? ''
  const status = STATUSES.find((s) => s === raw) ?? ''

  const query = useInfiniteQuery({
    queryKey: studioKeys.competitionList(status),
    queryFn: ({ pageParam }) => listCompetitions({ status, cursor: pageParam, limit: PAGE_SIZE }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
  })

  const items = query.data?.pages.flatMap((p) => p.items) ?? []
  const fmt = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })
  const prefer = [i18n.language, 'tr', 'en']

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">{t('competitions.title')}</h1>
        <Link to="/studio/competitions/new" className={btnPrimary}>
          {t('competitions.create')}
        </Link>
      </div>

      <div className="flex max-w-xs flex-col gap-2">
        <label htmlFor="status-filter" className={labelCls}>
          {t('competitions.filter')}
        </label>
        <select
          id="status-filter"
          className={inputCls}
          value={status}
          onChange={(e) => {
            const next = new URLSearchParams(params)
            if (e.target.value === '') next.delete('status')
            else next.set('status', e.target.value)
            setParams(next, { replace: true })
          }}
        >
          <option value="">{t('competitions.filter_all')}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {studioText(i18n, `status.${s}`)}
            </option>
          ))}
        </select>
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
          <p className="text-lg font-bold">{status === '' ? t('competitions.empty_title') : t('competitions.empty_filtered')}</p>
          {status === '' && (
            <Link to="/studio/competitions/new" className={btnPrimary}>
              {t('competitions.empty_action')}
            </Link>
          )}
        </div>
      )}

      {items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">{t('competitions.title')}</caption>
            <thead>
              <tr className="border-b-(length:--bw-1) border-ink">
                <th scope="col" className={`${headingCls} py-2 pr-3`}>
                  {t('competitions.col.title')}
                </th>
                <th scope="col" className={`${headingCls} py-2 pr-3`}>
                  {t('competitions.col.status')}
                </th>
                <th scope="col" className={`${headingCls} py-2 pr-3 text-right`}>
                  {t('competitions.col.stages')}
                </th>
                <th scope="col" className={`${headingCls} py-2 pr-3 text-right`}>
                  {t('competitions.col.teams')}
                </th>
                <th scope="col" className={`${headingCls} py-2`}>
                  {t('competitions.col.updated')}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id} className="h-10 border-b-(length:--bw-1) border-line">
                  <th scope="row" className="py-2 pr-3 text-left font-semibold">
                    <Link to={`/studio/competitions/${c.id}`} className={linkCls}>
                      {resolveText(c.title, prefer) || t('competitions.untitled')}
                    </Link>
                  </th>
                  <td className="py-2 pr-3">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="py-2 pr-3 text-right font-mono">{c.stage_count}</td>
                  <td className="py-2 pr-3 text-right font-mono">{c.team_count}</td>
                  <td className="py-2 text-ink-muted">
                    <time dateTime={c.updated_at}>{fmt.format(new Date(c.updated_at))}</time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
            {query.isFetchingNextPage ? t('status.loading') : t('competitions.load_more')}
          </button>
        </div>
      )}
    </div>
  )
}
