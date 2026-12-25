import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'
import { TeamBadge } from '@/components/team/TeamBadge'
import { resolveText } from '@/features/studio/studioLogic'
import { headingCls, helpCls } from '@/features/studio/ui'

import { phoneStatus, type PhoneStatus } from './phoneStatus'

const tones: Partial<Record<PhoneStatus['key'], string>> = { correct: 'text-ok', wrong: 'text-bad', answered: 'text-ink', side_won: 'text-ink' }

/** Grupların telefonları; yalnız izlenir. */
export function Phones({ state }: { state: HostState | undefined }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const teams = state?.teams ?? []
  const many = teams.length > 8
  return (
    <section aria-labelledby="demo-phones" className="flex min-w-0 flex-col gap-2 max-lg:order-3">
      <h2 id="demo-phones" className={headingCls}>
        {t('demo.phones')}
      </h2>
      {state === undefined || teams.length === 0 ? (
        <p className={helpCls}>{t(state?.session === null ? 'demo.waiting' : 'demo.joining')}</p>
      ) : (
        <ul className={`grid ${many ? 'grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-5' : 'grid-cols-2 gap-3 2xl:grid-cols-4'}`}>
          {teams.map((team) => {
            const s = phoneStatus(state, team, i18n.language)
            const tone = tones[s.key] ?? 'text-ink-muted'
            return (
              <li key={team.id} className={`flex min-w-0 flex-col border-(length:--bw-2) border-edge ${many ? 'gap-1 rounded-1 p-2' : 'gap-2 rounded-2 p-3'}`}>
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
