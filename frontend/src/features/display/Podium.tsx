import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayTeam } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'

import { sortByRank } from './derive'
import { formatNumber } from './format'
import { useReducedMotion } from '@/hooks/useReducedMotion'

interface PodiumProps {
  teams: readonly DisplayTeam[]
}

/** Basamak yükseklikleri sabittir (puan ölçeğine değil, uzaktan okunurluğa göre; DESIGN §5.1.8). */
const STEP_REM = { 1: 22.5, 2: 16.25, 3: 12.5 } as const
/** Görsel dizilim: 2 · 1 · 3. */
/** Damga serisi 3 → 2 → 1, 800 ms arayla (DESIGN §5.1.8). */
const STAMP_DELAY_MS = { 3: 0, 2: 800, 1: 1600 } as const
const ORDER = [2, 1, 3] as const

/** Yarışma finali: ilk 3 podyum + altta kalan sıralar tek satır şeridi (DESIGN §5.1.8). */
export function Podium({ teams }: PodiumProps): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const reduced = useReducedMotion()
  const sorted = sortByRank(teams)
  const winners = sorted.filter((team) => team.rank === 1)
  const rest = sorted.filter((team) => team.rank > 3)

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-6" aria-labelledby="podium-title">
      <h1
        id="podium-title"
        className="shrink-0 text-center text-d-title leading-none font-extrabold uppercase tracking-[0.4em] [font-stretch:118%]"
      >
        {t('podium.title')}
      </h1>
      <p data-testid="final-banner" className="shrink-0 text-center font-mono text-d-meta font-semibold text-ink-muted">
        {t('podium.over')}
        {winners.length > 0 && (
          <span className="ml-6 text-ink">
            {t('podium.winner', { count: winners.length, names: winners.map((w) => w.name.text).join(' · ') })}
          </span>
        )}
      </p>
      <div data-testid="podium" className="flex min-h-0 flex-1 items-end justify-center gap-8">
        {ORDER.map((place) => {
          // Beraberlikte aynı basamağa birden çok pul yan yana gelir.
          const group = sorted.filter((team) => team.rank === place)
          if (group.length === 0) return null
          return (
            <div key={place} data-place={place} className="flex flex-col items-center justify-end gap-3">
              <div className="flex items-end gap-4">
                {group.map((team) => (
                  <div
                    key={team.id}
                    className={`${reduced ? '' : 'd-stamp '}flex max-w-[26rem] flex-col items-center gap-2 text-center`}
                    style={reduced ? undefined : { animationDelay: `${String(STAMP_DELAY_MS[place])}ms` }}
                  >
                    <TeamMark team={team} size="12rem" label={team.name.text} />
                    <span className="max-w-full truncate text-d-score leading-tight font-bold">{team.name.text}</span>
                    <span className="font-mono text-d-meta font-semibold tabular-nums">
                      {formatNumber(team.total, i18n.language)}
                    </span>
                  </div>
                ))}
              </div>
              <div
                className="d-slot-filled flex w-[28rem] items-start justify-center pt-3 font-mono text-[6rem] leading-none font-semibold"
                style={{ height: `${String(STEP_REM[place])}rem` }}
              >
                {place}
              </div>
            </div>
          )
        })}
      </div>
      {rest.length > 0 && (
        <ul className="flex shrink-0 list-none flex-wrap gap-x-8 gap-y-2 p-0" aria-label={t('podium.rest')}>
          {rest.map((team) => (
            <li key={team.id} data-rank={team.rank} className="flex items-center gap-3 font-mono text-d-meta font-semibold">
              <span className="tabular-nums">{formatNumber(team.rank, i18n.language)}</span>
              <TeamMark team={team} size="2.5rem" />
              <span className="max-w-[16rem] truncate">{team.name.text}</span>
              <span className="tabular-nums">{formatNumber(team.total, i18n.language)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
