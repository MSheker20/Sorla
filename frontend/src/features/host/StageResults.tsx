import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState, HostTeam } from '@/api/types'
import { RichText } from '@/components/RichText'
import { TeamBadge } from '@/components/team/TeamBadge'
import { TeamMark } from '@/components/team/TeamMark'

import { pickText } from './hostLogic'
import { sectionHeadCls } from './ui'

/** Etap özeti (sol bölge): birinci ve soru başına doğru oranı. */
export function StageSummary({ state, locales }: { state: HostState; locales: readonly string[] }): JSX.Element | null {
  const { t } = useTranslation('host')
  const results = state.results
  const first = results?.ranking[0]
  if (results === undefined || first === undefined) return null
  const leaders = results.ranking.filter((r) => r.rank === first.rank)
  const names = leaders.map((r) => pickText(state.teams.find((x) => x.id === r.team_id)?.name, locales)).join(', ')
  const total = results.ranking.length
  return (
    <section aria-label={t('summary.label')} className="flex flex-col gap-6" data-testid="stage-summary">
      <div>
        <p className="text-ink-muted">{t(leaders.length > 1 ? 'summary.first_tied' : 'summary.first', { n: first.total })}</p>
        <h2 className="mt-1 text-[1.875rem] leading-tight font-extrabold">{names}</h2>
      </div>
      {results.questions.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className={sectionHeadCls}>{t('summary.questions')}</h3>
          <ol className="flex flex-col gap-3">
            {results.questions.map((q, i) => (
              <li key={i} className="flex flex-col gap-1">
                <span className="flex justify-between gap-4">
                  <span className="min-w-0">
                    <RichText text={pickText(q.text, locales)} />
                  </span>
                  <span className="shrink-0 font-mono text-sm font-semibold">{t('summary.correct', { n: q.correct_count, total })}</span>
                </span>
                <span aria-hidden="true" className="h-2 overflow-hidden rounded-1 bg-line">
                  <span className="block h-full bg-ok" style={{ width: `${String((q.correct_count / total) * 100)}%` }} />
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}

interface StageResultsProps {
  state: HostState
  locales: readonly string[]
  selection: string[]
  onToggle: (teamId: string) => void
  onTeam: (team: HostTeam) => void
}

/** `stage_results` sağ bölgesi: (varsa) eşitlik kararı ve sıralama; tam `slots` adet seçilince finalize açılır. */
export function StageResults({ state, locales, selection, onToggle, onTeam }: StageResultsProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const results = state.results
  if (results === undefined) return null
  const tie = results.tie
  const tiebreak = results.tiebreak
  const showTiebreak = (tiebreak?.rounds_played ?? 0) > 0
  const team = (id: string): HostTeam | undefined => state.teams.find((x) => x.id === id)

  return (
    <section aria-label={t('results.label')} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-3">
      {tie !== null && (
        <fieldset className="flex flex-col gap-1 rounded-1 border-(length:--bw-2) border-warn p-3">
          <legend className="px-1 text-sm font-semibold text-warn">{t('results.tie', { rank: tie.rank, count: tie.slots })}</legend>
          {tie.team_ids.map((id) => {
            const tm = team(id)
            return (
              <label key={id} className="flex min-h-11 cursor-pointer items-center gap-3 px-1">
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
      <ol>
        {results.ranking.map((r) => {
          const tm = team(r.team_id)
          if (tm === undefined) return null
          const name = pickText(tm.name, locales)
          return (
            <li key={r.team_id} className="flex min-h-13 items-center gap-2 px-1 lg:min-h-[2.4375rem]">
              <span className="w-[2rem] shrink-0 text-right font-mono text-sm font-semibold text-ink-muted">{r.rank}.</span>
              <TeamMark team={tm} size="1.125rem" />
              <button
                type="button"
                className="line-clamp-2 min-h-11 min-w-0 flex-1 text-left text-[0.9375rem] leading-tight font-semibold hover:underline lg:min-h-[2.125rem]"
                onClick={() => {
                  onTeam(tm)
                }}
              >
                {name}
              </button>
              <span className="shrink-0 text-sm text-ink-muted">{t('results.correct', { n: r.correct_count })}</span>
              {showTiebreak && (
                <span className="shrink-0 text-sm text-ink-muted" title={t('results.tiebreak_points_hint')}>
                  {t('results.tiebreak_points', { n: r.tiebreak_points })}
                </span>
              )}
              <span className="w-14 shrink-0 text-right font-mono text-lg font-semibold">{r.total}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
