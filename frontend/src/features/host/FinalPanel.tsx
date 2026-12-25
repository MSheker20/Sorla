import type { JSX, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { GameSummary, HostState, SummaryView } from '@/api/types'
import { RichText } from '@/components/RichText'

import { pickText } from './hostLogic'
import { Ranking, StageSummary } from './StageResults'
import { sectionHeadCls } from './ui'

const MAX_NAMES = 3

/** Oyun bitti: ekranda gösterilebilecek bulgular ve sonuç. Sıradaki bulguyu kumanda çubuğu açar; büyük finalde önce yalnız host'un gördüğü sıralama durur (DESIGN §5.2). */
export function FinalPanel({ state, summary, locales }: { state: HostState; summary: GameSummary; locales: readonly string[] }): JSX.Element {
  const { t } = useTranslation('host')
  const current = state.session?.final_view ?? 'podium'
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      {state.session?.next_final_view !== undefined ? (
        <section aria-label={t('ceremony.ranking')} className="flex flex-col gap-2">
          <h2 className={sectionHeadCls}>{t('ceremony.ranking')}</h2>
          <p className="text-sm text-ink-muted">{t('ceremony.ranking_hint')}</p>
          <Ranking state={state} locales={locales} />
        </section>
      ) : (
        <section aria-label={t('final.title')} className="flex flex-col gap-4">
          <h2 className={sectionHeadCls}>{t('final.title')}</h2>
          {summary.views.length === 0 ? (
            <p className="text-ink-muted">{t('final.empty')}</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {summary.views.map((view) => (
                <li
                  key={view}
                  aria-current={view === current ? 'true' : undefined}
                  className={`rounded-1 p-3 ${view === current ? 'border-(length:--bw-2) border-ink bg-paper-2' : 'border-(length:--bw-1) border-line'}`}
                >
                  <span className="flex items-baseline justify-between gap-3 text-sm font-semibold text-ink-muted">
                    {t(`final.${view}`)}
                    {view === current && <span className="shrink-0 font-bold text-ok">{t('final.on_screen')}</span>}
                  </span>
                  <Finding view={view} summary={summary} locales={locales} />
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
      {state.champion !== undefined ? (
        <section aria-label={t('versus.champion')} className="flex flex-col gap-1">
          <h2 className={sectionHeadCls}>{t('versus.champion')}</h2>
          <p className="text-[1.875rem] leading-tight font-extrabold wrap-anywhere">{pickText(state.champion.text, locales)}</p>
          <p className="text-ink-muted">
            <RichText text={pickText(state.champion.question, locales)} />
          </p>
        </section>
      ) : (
        <StageSummary state={state} locales={locales} />
      )}
    </div>
  )
}

function Finding({ view, summary: s, locales }: { view: SummaryView; summary: GameSummary; locales: readonly string[] }): JSX.Element | null {
  const { t, i18n } = useTranslation('host')
  const nameOf = (id: string): string => pickText(s.teams.find((x) => x.team_id === id)?.name, locales)
  let value: ReactNode
  let detail: string
  if (view === 'hardest' && s.hardest !== null) {
    value = <RichText text={pickText(s.hardest.text, locales)} />
    detail = t('final.hardest_detail', { n: s.hardest.correct, total: s.hardest.teams })
    if (s.hardest.top_wrong !== null) detail += ` · ${t('final.top_wrong', { option: s.hardest.top_wrong.option, count: s.hardest.top_wrong.count })}`
  } else if (view === 'fastest' && s.fastest !== null) {
    value = nameOf(s.fastest.team_id)
    const time = new Intl.NumberFormat(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(s.fastest.avg_ms / 1000)
    detail = t('final.fastest_detail', { time })
  } else if (view === 'streak' && s.streak !== null) {
    const more = s.streak.team_ids.length - MAX_NAMES
    value = s.streak.team_ids.slice(0, MAX_NAMES).map(nameOf).join(', ') + (more > 0 ? ` +${String(more)}` : '')
    detail = t('final.streak_detail', { count: s.streak.length })
  } else return null
  return (
    <>
      <span className="mt-1 block text-md font-bold wrap-anywhere">{value}</span>
      <span className="block text-sm">{detail}</span>
    </>
  )
}
