import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'
import { TeamBadge } from '@/components/team/TeamBadge'

import { pickText } from './hostLogic'
import { headingCls, panelCls } from './ui'

interface StageResultsProps {
  state: HostState
  locales: readonly string[]
  selection: string[]
  onToggle: (teamId: string) => void
}

/** `stage_results`: sıralama ve (varsa) eşitlik paneli; tam `slots` adet seçilince finalize açılır. */
export function StageResults({ state, locales, selection, onToggle }: StageResultsProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const results = state.results
  if (results === undefined) return null
  const tie = results.tie
  const tiebreak = results.tiebreak
  const showTiebreak = (tiebreak?.rounds_played ?? 0) > 0
  const team = (id: string) => state.teams.find((x) => x.id === id)

  return (
    <section aria-label={t('results.label')} className={`${panelCls} flex flex-col gap-3`}>
      <h2 className={headingCls}>{t('results.title')}</h2>
      <ol className="flex flex-col gap-1">
        {results.ranking.map((r) => {
          const tm = team(r.team_id)
          return (
            <li key={r.team_id} className="flex min-h-[2.75rem] items-center gap-3 rounded-1 border-(length:--bw-1) border-line px-3">
              <span className="w-8 shrink-0 font-mono font-bold">{r.rank}</span>
              {tm ? <TeamBadge team={tm} name={pickText(tm.name, locales)} className="min-w-0 flex-1 text-sm" /> : <span className="flex-1">{r.team_id}</span>}
              <span className="shrink-0 font-mono text-sm text-ink-muted">{t('results.correct', { n: r.correct_count })}</span>
              {showTiebreak && (
                <span className="shrink-0 font-mono text-sm text-ink-muted" title={t('results.tiebreak_points_hint')}>
                  {t('results.tiebreak_points', { n: r.tiebreak_points })}
                </span>
              )}
              <span className="w-14 shrink-0 text-right font-mono font-bold">{r.total}</span>
            </li>
          )
        })}
      </ol>
      {tie !== null && (
        <fieldset className="flex flex-col gap-1 rounded-1 border-(length:--bw-1) border-warn p-3">
          <legend className="px-1 text-sm font-semibold text-warn">{t('results.tie', { rank: tie.rank, count: tie.slots })}</legend>
          {tie.team_ids.map((id) => {
            const tm = team(id)
            return (
              <label key={id} className="flex min-h-[2.75rem] cursor-pointer items-center gap-3 px-1">
                <input
                  type="checkbox"
                  className="size-5 accent-accent"
                  checked={selection.includes(id)}
                  onChange={() => {
                    onToggle(id)
                  }}
                />
                {tm ? <TeamBadge team={tm} name={pickText(tm.name, locales)} className="text-sm" /> : id}
              </label>
            )
          })}
          <p className="text-sm text-ink-muted">{t('results.tie_hint', { selected: selection.length, slots: tie.slots })}</p>
          <p className="text-sm text-ink-muted" data-testid="tiebreak-note">
            {tiebreak === null
              ? t('results.tiebreak_none')
              : tiebreak.questions_left > 0
                ? t('results.tiebreak_left', { count: tiebreak.questions_left })
                : t('results.tiebreak_empty')}
          </p>
        </fieldset>
      )}
    </section>
  )
}
