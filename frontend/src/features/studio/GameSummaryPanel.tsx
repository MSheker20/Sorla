import type { JSX, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { GameSummary, QuestionFinding, TeamFinding } from '@/api/types'
import { RichText } from '@/components/RichText'

import { DownloadButton } from './DownloadButton'
import { isVoteOnly, resolveText } from './studioLogic'
import { headingCls } from './ui'

/** Seriye ulaşan grupların en çok bu kadarı adıyla yazılır. */
const MAX_NAMES = 3

interface Props {
  summary: GameSummary
  prefer: readonly string[]
  /** Çok etaplı oyunda etap adı; tek etapta null. */
  stageTitle: ((id: string) => string) | null
  onTeamCard: (team: TeamFinding) => Promise<void>
}

/** Bitmiş oyunun özeti: oyun bulguları ve grup grup kısa tablo (PC §8.12). */
export function GameSummaryPanel({ summary: s, prefer, stageTitle, onTeamCard }: Props): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const seconds = (ms: number): string => new Intl.NumberFormat(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(ms / 1000)
  const nameOf = (id: string): string => resolveText(s.teams.find((x) => x.team_id === id)?.name ?? {}, prefer) || t('results.unnamed')
  // Herkesin bildiği soru "en zor" diye gösterilmez; tek soruluk oyunda aynı soru iki kez yazılmaz.
  const hardest = s.hardest !== null && s.hardest.correct < s.hardest.teams ? s.hardest : null
  const easiest = s.easiest !== null && (hardest === null || s.easiest.stage_id !== hardest.stage_id || s.easiest.ordinal !== hardest.ordinal) ? s.easiest : null
  const streak = s.streak !== null && s.streak.length > 1 ? s.streak : null

  const question = (q: Pick<QuestionFinding, 'stage_id' | 'ordinal' | 'text'>): JSX.Element => (
    <>
      <span className="block text-sm font-semibold text-ink-muted">
        {stageTitle === null ? t('summary.question', { n: q.ordinal }) : t('summary.question_stage', { stage: stageTitle(q.stage_id), n: q.ordinal })}
      </span>
      <RichText text={resolveText(q.text, prefer)} />
    </>
  )
  const knew = (q: QuestionFinding): string => (q.correct === q.teams ? t('summary.everyone') : t('summary.knew', { n: q.correct, total: q.teams }))

  return (
    <section aria-label={t('summary.title')} className="flex flex-col gap-3">
      <h3 className={headingCls}>{t('summary.title')}</h3>
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {s.versus_winners.map((v) => (
          <Finding key={`${v.stage_id}:${String(v.ordinal)}`} label={t('summary.versus_winner')} value={resolveText(v.winner, prefer)}>
            {question(v)}
          </Finding>
        ))}
        {hardest !== null && (
          <Finding label={t('summary.hardest')} value={question(hardest)}>
            {knew(hardest)}
            {hardest.top_wrong !== null && <span className="block">{t('summary.top_wrong', { option: hardest.top_wrong.option, n: hardest.top_wrong.count })}</span>}
          </Finding>
        )}
        {easiest !== null && (
          <Finding label={t('summary.easiest')} value={question(easiest)}>
            {knew(easiest)}
          </Finding>
        )}
        {s.possible > 0 && (
          <Finding label={t('summary.success')} value={new Intl.NumberFormat(i18n.language, { style: 'percent' }).format(s.correct / s.possible)}>
            {t('summary.success_detail', { n: s.correct, total: s.possible })}
          </Finding>
        )}
        {s.fastest !== null && (
          <Finding label={t('summary.fastest')} value={nameOf(s.fastest.team_id)}>
            {t('summary.fastest_detail', { time: seconds(s.fastest.avg_ms) })}
          </Finding>
        )}
        {streak !== null && (
          <Finding
            label={t('summary.streak')}
            value={
              streak.team_ids.slice(0, MAX_NAMES).map(nameOf).join(', ') +
              (streak.team_ids.length > MAX_NAMES ? ` ${t('summary.more', { n: streak.team_ids.length - MAX_NAMES })}` : '')
            }
          >
            {t('summary.streak_detail', { count: streak.length })}
          </Finding>
        )}
      </dl>
      {!isVoteOnly(s) && (
        <div className="overflow-x-auto rounded-1 border-(length:--bw-1) border-line bg-paper">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{t('summary.teams_caption')}</caption>
          <thead className="bg-paper-2">
            <tr>
              <th scope="col" className="px-2 py-2 sm:px-3 font-bold">
                {t('results.rank')}
              </th>
              <th scope="col" className="px-2 py-2 sm:px-3 font-bold">
                {t('results.team')}
              </th>
              {[t('summary.correct'), t('summary.avg_time'), t('summary.longest')].map((label) => (
                <th key={label} scope="col" className="px-2 py-2 sm:px-3 text-right font-bold">
                  {label}
                </th>
              ))}
              <th scope="col" className="px-2 py-2 sm:px-3 text-right font-bold">
                {t('summary.team_card')}
              </th>
            </tr>
          </thead>
          <tbody>
            {s.teams.map((r) => (
              <tr key={r.team_id} className="border-t-(length:--bw-1) border-line">
                <td className="px-2 py-2 sm:px-3 font-mono tabular-nums">{r.rank ?? '–'}</td>
                <td className="px-2 py-2 sm:px-3">
                  {nameOf(r.team_id)}
                  {r.status === 'withdrawn' && <span className="ml-2 text-xs text-ink-muted">{t('results.withdrawn')}</span>}
                  {hardest !== null && r.knew_hardest && <span className="block text-xs text-ink-muted">{t('summary.knew_hardest')}</span>}
                </td>
                <td className="px-2 py-2 sm:px-3 text-right font-mono tabular-nums">{`${String(r.correct)}/${String(r.questions)}`}</td>
                <td className="px-2 py-2 sm:px-3 text-right font-mono tabular-nums">{r.avg_ms === null ? '–' : seconds(r.avg_ms)}</td>
                <td className="px-2 py-2 sm:px-3 text-right font-mono tabular-nums">{r.longest_streak}</td>
                <td className="px-2 py-2 sm:px-3 text-right">
                  <DownloadButton label={t('summary.team_card')} ariaLabel={t('summary.team_card_named', { name: nameOf(r.team_id) })} action={() => onTeamCard(r)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  )
}

function Finding({ label, value, children }: { label: string; value: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className="min-w-0">
      <dt className="text-sm font-semibold text-ink-muted">{label}</dt>
      <dd className="text-md font-bold wrap-break-word">{value}</dd>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}
