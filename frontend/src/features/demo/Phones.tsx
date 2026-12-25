import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'
import { TeamBadge } from '@/components/team/TeamBadge'
import { resolveText } from '@/features/studio/studioLogic'
import { headingCls, helpCls } from '@/features/studio/ui'

import { phoneStatus } from './phoneStatus'

/** Sahte grupların telefonları; yalnız izlenir. */
export function Phones({ state }: { state: HostState | undefined }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const teams = state?.teams ?? []
  return (
    <section aria-labelledby="demo-phones" className="flex min-w-0 flex-col gap-2 max-lg:order-3">
      <h2 id="demo-phones" className={headingCls}>
        {t('demo.phones')}
      </h2>
      {state === undefined || teams.length === 0 ? (
        <p className={helpCls}>{t('demo.joining')}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 2xl:grid-cols-4">
          {teams.map((team) => {
            const s = phoneStatus(state, team)
            const tone = s.key === 'correct' ? 'text-ok' : s.key === 'wrong' ? 'text-bad' : s.key === 'answered' ? 'text-ink' : 'text-ink-muted'
            return (
              <li key={team.id} className="flex min-w-0 flex-col gap-2 rounded-2 border-(length:--bw-2) border-edge p-3">
                <TeamBadge team={team} name={resolveText(team.name, [i18n.language, 'tr', 'en'])} className="font-bold" />
                <p className={`text-sm font-semibold ${tone}`}>{s.key === 'answered' ? t('demo.answered', { label: s.label }) : t(`demo.${s.key}`)}</p>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
