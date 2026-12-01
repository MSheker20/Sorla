import { useQuery } from '@tanstack/react-query'
import { useId, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Competition } from '@/api/types'

import { DownloadButton } from './DownloadButton'
import { errorText } from './errorText'
import { downloadExportJson, downloadResultsCsv, getResults, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { btnSecondary, errorCls, headingCls, helpCls, panelCls } from './ui'

/** Yarışma detayında sonuç özeti (etap bazında sıralama) ve indirmeler (PC §8.12). */
export function ResultsPanel({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const prefer = [i18n.language, c.default_locale]
  const query = useQuery({ queryKey: studioKeys.results(c.id), queryFn: () => getResults(c.id), retry: false })
  const stages = query.data?.stages ?? []
  const withRanking = stages.filter((s) => s.ranking.length > 0)

  return (
    <section aria-labelledby={`${uid}-h`} className={`${panelCls} flex flex-col gap-4`}>
      <h2 id={`${uid}-h`} className={headingCls}>
        {t('results.title')}
      </h2>

      <div className="flex flex-wrap items-start gap-3" role="group" aria-label={t('results.downloads')}>
        <DownloadButton
          label={t('results.download_csv')}
          action={() => downloadResultsCsv(c.id)}
        />
        <DownloadButton label={t('results.download_json')} action={() => downloadExportJson(c.id)} />
      </div>
      <p className={helpCls}>{t('results.downloads_help')}</p>

      {query.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {query.isError && (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className={errorCls}>{errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}</p>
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
      {query.isSuccess && withRanking.length === 0 && <p className={helpCls}>{t('results.empty')}</p>}
      {withRanking.map((s) => {
        const title = resolveText(s.title, prefer) || t('stage.untitled')
        return (
          <div key={s.stage_id} className="flex flex-col gap-2">
            <h3 className="text-md font-bold">{`${String(s.position)}. ${title}`}</h3>
            <div className="overflow-x-auto rounded-1 border-(length:--bw-1) border-line bg-paper">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">{t('results.caption', { stage: title })}</caption>
                <thead className="bg-paper-2">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-bold">
                      {t('results.rank')}
                    </th>
                    <th scope="col" className="px-3 py-2 font-bold">
                      {t('results.team')}
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-bold">
                      {t('results.total')}
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-bold">
                      {t('results.correct')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {s.ranking.map((r) => (
                    <tr key={r.team_id} className="border-t-(length:--bw-1) border-line">
                      <td className="px-3 py-2 font-mono tabular-nums">{r.rank ?? '–'}</td>
                      <td className="px-3 py-2">
                        {resolveText(r.name, prefer) || t('results.unnamed')}
                        {r.status === 'withdrawn' && <span className="ml-2 text-xs text-ink-muted">{t('results.withdrawn')}</span>}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.total}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.correct_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      })}
    </section>
  )
}
