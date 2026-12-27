import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { hostStartSession } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'

import { getHostGame, hostKeys } from './hostApi'
import { resolveTitle } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnPrimary, headingCls, panelCls } from './ui'

interface StageStartProps {
  runner: HostRunner
  connected: boolean
  locales: readonly string[]
  /** Son oturum bitti/iptal edildiyse bilgi çipi. */
  lastStatus: string | null
}

/** Oturum yokken etap listesi ve "Oturum aç" (create_session). */
export function StageStart({ runner, connected, locales, lastStatus }: StageStartProps): JSX.Element {
  const { t } = useTranslation('host')
  const queryClient = useQueryClient()
  const competition = useQuery({
    queryKey: hostKeys.game(),
    queryFn: ({ signal }) => getHostGame(signal),
    retry: false,
  })

  const start = (stageId: string): void => {
    void runner.run(`start:${stageId}`, async (requestId) => {
      const next = await hostStartSession(stageId, requestId)
      queryClient.setQueryData(liveKeys.host(), next)
      void queryClient.invalidateQueries({ queryKey: hostKeys.game() })
    })
  }

  const single = competition.data?.stages.length === 1

  return (
    <section aria-label={t(single ? 'single.start_title' : 'stages.label')} className={`${panelCls} flex flex-col gap-3`}>
      <h2 className={headingCls}>{t(single ? 'single.start_title' : 'stages.title')}</h2>
      {lastStatus !== null && (
        <p className="text-sm font-semibold text-warn">{t(`stages.last.${lastStatus === 'aborted' ? 'aborted' : 'finished'}`)}</p>
      )}
      {competition.isPending && <p role="status" className="text-ink-muted">{t('status.loading')}</p>}
      {competition.isError && <p role="alert" className="text-bad">{t('status.load_failed')}</p>}
      {competition.data && (
        <ul className="flex flex-col gap-2">
          {competition.data.stages.map((stage) => {
            const startable = stage.status === 'pending'
            const empty = stage.question_count === 0
            return (
              <li key={stage.id} className="flex min-h-[2.75rem] flex-wrap items-center gap-3 rounded-1 border-(length:--bw-1) border-line px-3 py-2">
                <span className="min-w-0 flex-1 font-semibold">{resolveTitle(stage.title, locales)}</span>
                <span className="font-mono text-sm text-ink-muted">
                  {t('stages.questions', { count: stage.question_count })} · {t(`stages.status.${stage.status === 'live' || stage.status === 'completed' ? stage.status : 'pending'}`)}
                </span>
                {empty && <span className="text-sm text-warn">{t(single ? 'single.no_questions' : 'stages.no_questions')}</span>}
                {startable && (
                  <button
                    type="button"
                    className={btnPrimary}
                    disabled={!connected || runner.pending !== null || empty}
                    title={connected ? undefined : t('reasons.offline')}
                    onClick={() => {
                      start(stage.id)
                    }}
                  >
                    {t(single ? 'single.start' : 'stages.open_session')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
