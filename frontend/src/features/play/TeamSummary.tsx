import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { PlayState, PlaySummary } from '@/api/types'

import { findOwnRow } from './own'

/** Oyun bitince grubun kendi bulguları (DESIGN §5.3). Soru metni yoktur; soru yalnız numarasıyla anılır. */
export function TeamSummary({ state, summary: s }: { state: PlayState; summary: PlaySummary }): JSX.Element {
  const { t, i18n } = useTranslation('play')
  const multiStage = (state.stage?.stage_count ?? 1) > 1
  const time =
    s.avg_ms === null
      ? null
      : new Intl.NumberFormat(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(s.avg_ms / 1000)
  const items = [
    // Final etabında olmayan (elenmiş) grubun sıra kartı yoktur; genel sırası burada yazar.
    ...(findOwnRow(state) === undefined && s.rank !== null ? [[t('summary.rank'), t('rank.position', { rank: s.rank, count: s.team_count })]] : []),
    [t('summary.correct'), `${String(s.correct)}/${String(s.questions)}`],
    ...(time === null ? [] : [[t('summary.avg_time'), t('summary.seconds', { time })]]),
    [t('summary.streak'), String(s.longest_streak)],
  ]
  return (
    <section aria-label={t('summary.title')} className="flex flex-col gap-3" data-testid="team-summary">
      <h2 className="text-lg font-bold">{t('summary.title')}</h2>
      {s.hardest !== null && (
        <p className="border-ok bg-paper-2 p-4 font-bold" style={{ borderWidth: 'var(--bw-2)' }}>
          {t(multiStage ? 'summary.hardest' : 'summary.hardest_numbered', { count: s.hardest.correct, n: s.hardest.ordinal })}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-2">
        {items.map(([label, value]) => (
          <div key={label} className="border-ink p-3" style={{ borderWidth: 'var(--bw-1)' }}>
            <dt className="text-sm text-ink-muted">{label}</dt>
            <dd className="font-mono text-xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
