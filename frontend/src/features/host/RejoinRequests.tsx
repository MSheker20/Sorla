import { useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { liveKeys } from '@/api/queryKeys'
import type { HostState } from '@/api/types'

import { hostDecideRejoin } from './hostApi'
import { pickText } from './hostLogic'
import { btnSecondary } from './ui'
import type { HostRunner } from './useHostRunner'

interface Props {
  state: HostState
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
}

/** Başka telefondan grubuna dönmek isteyenler: onaylanınca grubun eski telefonu düşer (PC §3.18). */
export function RejoinRequests({ state, locales, runner, connected }: Props): JSX.Element {
  const { t } = useTranslation('host')
  const qc = useQueryClient()
  const decide = (id: string, approve: boolean): void => {
    void runner.run(`rejoin-${id}`, async () => {
      try {
        await hostDecideRejoin(id, approve)
      } finally {
        await qc.invalidateQueries({ queryKey: liveKeys.host() })
      }
    })
  }
  return (
    <div role="status">
      {(state.rejoins ?? []).map((req) => {
        const team = state.teams.find((tm) => tm.id === req.team_id)
        if (team === undefined) return null
        const name = pickText(team.name, locales)
        return (
          <div key={req.id} className="flex flex-wrap items-center gap-2 border-b-(length:--bw-2) border-warn bg-paper-2 px-4 py-2 lg:px-5">
            <p className="min-w-0 flex-1 basis-60">
              <span className="font-bold">{t('rejoin.request', { name })}</span>{' '}
              <span className="text-sm">{t(team.offline === true ? 'rejoin.old_offline' : 'rejoin.old_online')}</span>
            </p>
            {([true, false] as const).map((approve) => (
              <button
                key={String(approve)}
                type="button"
                className={btnSecondary}
                disabled={!connected || runner.pending !== null}
                onClick={() => {
                  decide(req.id, approve)
                }}
              >
                {t(approve ? 'rejoin.approve' : 'rejoin.deny')}
              </button>
            ))}
          </div>
        )
      })}
    </div>
  )
}
