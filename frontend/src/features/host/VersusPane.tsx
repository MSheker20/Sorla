import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostQuestion, HostState, HostVersus } from '@/api/types'
import { optionPos } from '@/components/optionPos'
import { RichText } from '@/components/RichText'
import { matchOrdinal, roundCount } from '@/lib/versus'

import { pickText, versusOf } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnSecondary } from './ui'

interface Props {
  state: HostState
  question: HostQuestion
  versus: HostVersus
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
}

/** "O mu bu mu": geçerli eşleşme, canlı sayım ve beraberlikte karar (DESIGN §5.2). */
export function VersusPane({ state, question, versus, locales, runner, connected }: Props): JSX.Element | null {
  const { t, i18n } = useTranslation('host')
  const now = versusOf(state)
  const session = state.session
  if (now === null || session === null) return null
  const { match, tie } = now
  const { n, total } = matchOrdinal(versus)
  const rounds = roundCount(versus.matches)
  const round = now.final ? t('versus.final') : match.round === rounds - 1 ? t('versus.semifinal') : t('versus.round', { n: match.round })
  const counted = question.options.reduce((sum, o) => sum + (state.option_counts[o.id] ?? 0), 0)
  const mode = question.answer_mode === 'host' || question.answer_mode === 'both' ? question.answer_mode : 'players'
  const resolve = (params: Record<string, unknown>): void => {
    void runner.runAction(session.id, 'resolve_tie', session.version, params)
  }
  const busy = runner.pending !== null || !connected
  return (
    <article aria-label={t('question.label')} className="flex flex-col gap-4">
      <p className="text-sm text-ink-muted">
        {t('question.type.versus')} · {round} · {t('versus.match', { n, total })} · {t(`versus.mode.${mode}`)}
      </p>
      <h2 className="text-[1.625rem] leading-tight font-bold text-pretty max-lg:text-xl">
        <RichText text={pickText(question.text, locales)} />
      </h2>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(16.25rem,100%),1fr))] gap-2" aria-label={t('versus.match', { n, total })}>
        {question.options.map((opt, i) => {
          const votes = state.option_counts[opt.id] ?? 0
          const share = counted > 0 ? votes / counted : 0
          const image = versus.entries.find((e) => e.id === opt.id)?.image_url
          const won = session.status === 'revealed' && match.winner_entry_id === opt.id
          return (
            <li
              key={opt.id}
              data-opt={optionPos(i)}
              data-winner={won ? 'true' : undefined}
              className={`relative flex min-h-16 items-center gap-3 overflow-hidden rounded-1 border-(length:--bw-2) px-3 pt-2 pb-3 ${won ? 'border-ok' : 'border-line'}`}
            >
              <span className="grid size-[1.75rem] shrink-0 place-items-center rounded-1 bg-opt font-mono text-sm font-semibold text-opt-on">{opt.label}</span>
              {image !== undefined && <img src={image} alt="" className="size-12 shrink-0 rounded-1 object-contain" />}
              <span className="min-w-0 flex-1 font-semibold wrap-anywhere">
                {pickText(opt.text, locales)}
                {won && (
                  <span className="block text-sm font-bold text-ok">
                    ✓ {t('versus.winner')}
                    {(match.decided_by === 'coin' || match.decided_by === 'host') && ` (${t(`versus.by_${match.decided_by}`)})`}
                  </span>
                )}
              </span>
              {session.status !== 'question_shown' && (
                <span className="shrink-0 text-right font-mono leading-tight font-semibold">
                  {t('versus.vote_count', { count: votes })}
                  <span className="block text-sm text-ink-muted">{new Intl.NumberFormat(i18n.language, { style: 'percent' }).format(share)}</span>
                </span>
              )}
              <span aria-hidden="true" className="absolute bottom-0 left-0 h-1 bg-opt" style={{ width: `${String(share * 100)}%` }} />
            </li>
          )
        })}
      </ul>
      {tie && (
        <section aria-label={t('versus.tie_title')} data-testid="versus-tie" className="flex flex-col gap-3 rounded-1 border-(length:--bw-2) border-warn p-3">
          <h3 className="font-bold">{t(counted === 0 ? 'versus.tie_none' : 'versus.tie_title')}</h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={`${btnSecondary} min-h-12`}
              disabled={busy}
              onClick={() => {
                resolve({ mode: 'coin' })
              }}
            >
              {t('versus.coin')}
            </button>
            {/* Yeniden oylama eşleşme başına bir kezdir; kullanıldıysa sunucu da reddeder. */}
            {match.revote_used ? (
              <p className="self-center text-sm text-ink-muted">{t('versus.revote_used')}</p>
            ) : (
              <button
                type="button"
                className={`${btnSecondary} min-h-12`}
                disabled={busy}
                onClick={() => {
                  resolve({ mode: 'revote' })
                }}
              >
                {t('versus.revote')}
              </button>
            )}
          </div>
          <div role="group" aria-label={t('versus.pick')} className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{t('versus.pick')}</span>
            {question.options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`${btnSecondary} min-h-12 max-w-full`}
                disabled={busy}
                onClick={() => {
                  resolve({ mode: 'host', entry_id: opt.id })
                }}
              >
                <span className="truncate">
                  {opt.label}: {pickText(opt.text, locales)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </article>
  )
}
