import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { PlayState } from '@/api/types'
import { TeamBadge } from '@/components/team/TeamBadge'

import { findOwnRow } from './own'

/** "3. / 12" + puan kartı (DESIGN §5.3 lobby/scoreboard/players_disabled). */
export function RankCard({ state }: { state: PlayState }): JSX.Element | null {
  const { t } = useTranslation('play')
  const own = findOwnRow(state)
  if (own === undefined) return null
  return (
    <section
      aria-label={t('rank.label')}
      className="flex items-baseline justify-between gap-3 border-ink bg-paper-2 p-4"
      style={{ borderWidth: 'var(--bw-2)' }}
    >
      <p className="text-3xl font-extrabold tabular-nums">
        {t('rank.position', { rank: own.rank, count: state.scoreboard.length })}
      </p>
      <p className="text-xl font-bold tabular-nums">{t('rank.points', { total: own.total })}</p>
    </section>
  )
}

/** Tam sıralama; kendi grup satırı kalın çerçeveli. */
export function StandingsList({ state }: { state: PlayState }): JSX.Element {
  const { t } = useTranslation('play')
  const rows = [...state.scoreboard].sort((a, b) => a.rank - b.rank)
  return (
    <section aria-label={t('rank.list')}>
      <ol className="flex flex-col gap-2">
        {rows.map((row) => {
          const own = row.team_id === state.team.id
          return (
            <li
              key={row.team_id}
              aria-current={own ? 'true' : undefined}
              className={`flex items-center gap-3 border-ink px-3 py-2 ${own ? 'bg-paper-2 font-bold' : 'bg-paper'}`}
              style={{ borderWidth: own ? 'var(--bw-2)' : 'var(--bw-1)' }}
            >
              <span className="w-8 shrink-0 text-right font-mono tabular-nums">{row.rank}</span>
              <TeamBadge
                className="flex-1"
                team={{
                  color: row.color,
                  shape: row.shape,
                  fill: row.fill,
                  number: row.number,
                }}
                name={row.name.text}
              />
              <span className="shrink-0 font-mono tabular-nums">{row.total}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
