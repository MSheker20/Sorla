import { useQuery } from '@tanstack/react-query'
import { useId, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Competition } from '@/api/types'

import { DownloadButton } from './DownloadButton'
import { errorText, studioText } from './errorText'
import { formatDateTime } from './formatDate'
import { downloadAnswersCsv, downloadScoreEventsCsv, listSessions, listStages, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { btnSecondary, errorCls, headingCls, helpCls, panelCls } from './ui'

/** Yarışma detayında oturum listesi; her oturum için cevap ve puan olayı CSV indirmeleri (PC §8.3, §8.12). */
export function SessionsPanel({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const query = useQuery({ queryKey: studioKeys.sessions(c.id), queryFn: () => listSessions(c.id), retry: false })
  const stagesQuery = useQuery({ queryKey: studioKeys.stages(c.id), queryFn: () => listStages(c.id), retry: false })
  const prefer = [i18n.language, c.default_locale]
  const stageTitle = (id: string): string => {
    const s = stagesQuery.data?.find((x) => x.id === id)
    return s === undefined ? t('sessions.unknown_stage') : resolveText(s.title, prefer) || t('stage.untitled')
  }
  const statusText = (status: string): string => {
    const key = `sessions.status.${status}`
    return i18n.exists(key, { ns: 'studio' }) ? studioText(i18n, key) : status
  }

  return (
    <section aria-labelledby={`${uid}-h`} className={`${panelCls} flex flex-col gap-4`}>
      <h2 id={`${uid}-h`} className={headingCls}>
        {t('sessions.title')}
      </h2>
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
      {query.isSuccess && query.data.length === 0 && <p className={helpCls}>{t('sessions.empty')}</p>}
      {query.isSuccess && query.data.length > 0 && (
        <div className="overflow-x-auto rounded-1 border-(length:--bw-1) border-line bg-paper">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{t('sessions.caption')}</caption>
            <thead className="bg-paper-2">
              <tr>
                <th scope="col" className="px-3 py-2 font-bold">
                  {t('sessions.stage')}
                </th>
                <th scope="col" className="px-3 py-2 font-bold">
                  {t('sessions.state')}
                </th>
                <th scope="col" className="px-3 py-2 font-bold">
                  {t('sessions.started')}
                </th>
                <th scope="col" className="px-3 py-2 font-bold">
                  {t('sessions.ended')}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-bold">
                  {t('sessions.questions')}
                </th>
                <th scope="col" className="px-3 py-2 font-bold">
                  {t('sessions.downloads')}
                </th>
              </tr>
            </thead>
            <tbody>
              {query.data.map((s) => {
                const name = stageTitle(s.stage_id)
                return (
                  <tr key={s.id} className="border-t-(length:--bw-1) border-line align-top">
                    <td className="px-3 py-2">{name}</td>
                    <td className="px-3 py-2">{statusText(s.status)}</td>
                    <td className="px-3 py-2">{formatDateTime(i18n.language, s.started_at)}</td>
                    <td className="px-3 py-2">{formatDateTime(i18n.language, s.ended_at)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{s.question_count}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-2">
                        <DownloadButton
                          label={t('sessions.answers_csv')}
                          ariaLabel={t('sessions.answers_csv_for', { stage: name })}
                          action={() => downloadAnswersCsv(s.id)}
                        />
                        <DownloadButton
                          label={t('sessions.score_csv')}
                          ariaLabel={t('sessions.score_csv_for', { stage: name })}
                          action={() => downloadScoreEventsCsv(s.id)}
                        />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
