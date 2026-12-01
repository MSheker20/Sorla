import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type SyntheticEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { getHostScoreEvents, hostScoreAdjust, hostScoreReverse } from '@/api/client'
import type { HostState, ScoreEvent } from '@/api/types'
import { liveKeys } from '@/api/queryKeys'

import { hostKeys } from './hostApi'
import { pickText } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnPrimary, btnSecondary, headingCls, inputCls, panelCls } from './ui'

const KINDS = ['answer', 'manual', 'reversal', 'carry_in'] as const
type Kind = (typeof KINDS)[number]
function isKind(v: string): v is Kind {
  return (KINDS as readonly string[]).includes(v)
}

interface ScorePanelProps {
  state: HostState
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
}

/** Puan olayları (değişmez log), manuel düzeltme ve ters kayıt (PC §6.4). */
export function ScorePanel({ state, locales, runner, connected }: ScorePanelProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const queryClient = useQueryClient()
  const session = state.session
  const [teamId, setTeamId] = useState('')
  const [delta, setDelta] = useState('')
  const [reason, setReason] = useState('')
  const [reversing, setReversing] = useState<string | null>(null)
  const [reverseReason, setReverseReason] = useState('')

  const sessionId = session?.id ?? ''
  const rev = session?.rev ?? 0
  const events = useQuery({
    queryKey: hostKeys.scoreEvents(sessionId, rev),
    queryFn: ({ signal }) => getHostScoreEvents(sessionId, signal),
    enabled: session !== null,
    placeholderData: keepPreviousData,
    retry: false,
  })
  if (session === null) return null

  const finalized = session.status === 'finished'
  const reversed = new Set((events.data ?? []).map((e) => e.reverses_event_id).filter((id): id is string => id !== null))
  const teamName = (id: string): string => {
    const tm = state.teams.find((x) => x.id === id)
    return tm ? pickText(tm.name, locales) : id
  }
  const deltaNum = Number(delta)
  const adjustOk =
    teamId !== '' && Number.isInteger(deltaNum) && deltaNum !== 0 && Math.abs(deltaNum) <= 10000 && reason.trim() !== '' && reason.length <= 200
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['host', 'score-events'] })
    void queryClient.invalidateQueries({ queryKey: liveKeys.host() })
  }

  const adjust = (e: SyntheticEvent): void => {
    e.preventDefault()
    if (!adjustOk) return
    void runner
      .run(`adjust:${teamId}:${delta}:${reason}`, async (requestId) => {
        await hostScoreAdjust(session.id, { teamId, delta: deltaNum, reason: reason.trim() }, requestId)
      })
      .then((ok) => {
        if (!ok) return
        setDelta('')
        setReason('')
        refresh()
      })
  }

  const reverse = (ev: ScoreEvent): void => {
    if (reverseReason.trim() === '') return
    void runner
      .run(`reverse:${ev.id}`, async (requestId) => {
        await hostScoreReverse(session.id, ev.id, reverseReason.trim(), requestId)
      })
      .then((ok) => {
        if (!ok) return
        setReversing(null)
        setReverseReason('')
        refresh()
      })
  }

  const list = events.data ?? []
  const busy = runner.pending !== null

  return (
    <section aria-label={t('score.label')} className={`${panelCls} flex flex-col gap-4`}>
      <h2 className={headingCls}>{t('score.events')}</h2>
      {list.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('score.empty')}</p>
      ) : (
        <ol className="flex flex-col gap-1">
          {list.map((ev) => {
            const canReverse = ev.kind !== 'reversal' && !reversed.has(ev.id) && !finalized
            return (
              <li key={ev.id} className="rounded-1 border-(length:--bw-1) border-line px-3 py-1">
                <div className="flex min-h-[2.75rem] flex-wrap items-center gap-3 text-sm">
                  <span className="shrink-0 font-mono text-ink-muted">#{ev.seq}</span>
                  <span className="min-w-0 flex-1 truncate">{teamName(ev.team_id)}</span>
                  <span className="shrink-0 text-ink-muted">{isKind(ev.kind) ? t(`score.kind.${ev.kind}`) : ev.kind}</span>
                  <span className="shrink-0 font-mono font-bold">{ev.delta > 0 ? `+${String(ev.delta)}` : ev.delta}</span>
                  {reversed.has(ev.id) && <span className="shrink-0 text-ink-muted">{t('score.reversed')}</span>}
                  {canReverse && (
                    <button
                      type="button"
                      className={`${btnSecondary} px-2`}
                      disabled={busy || !connected}
                      aria-expanded={reversing === ev.id}
                      onClick={() => {
                        setReversing(reversing === ev.id ? null : ev.id)
                        setReverseReason('')
                      }}
                    >
                      {t('score.reverse')}
                    </button>
                  )}
                </div>
                {ev.reason !== null && ev.reason !== '' && <p className="pb-1 text-xs text-ink-muted">{ev.reason}</p>}
                {reversing === ev.id && (
                  <form
                    className="flex flex-wrap items-end gap-2 pb-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      reverse(ev)
                    }}
                  >
                    <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-semibold" htmlFor={`rev-${ev.id}`}>
                      {t('score.reason')}
                      <input
                        id={`rev-${ev.id}`}
                        className={inputCls}
                        maxLength={200}
                        value={reverseReason}
                        onChange={(e) => {
                          setReverseReason(e.target.value)
                        }}
                      />
                    </label>
                    <button type="submit" className={btnPrimary} disabled={busy || reverseReason.trim() === ''}>
                      {t('score.reverse_confirm')}
                    </button>
                  </form>
                )}
              </li>
            )
          })}
        </ol>
      )}
      {!finalized && (
        <form className="flex flex-col gap-3 border-t border-line pt-4" onSubmit={adjust}>
          <h3 className="text-sm font-semibold">{t('score.adjust')}</h3>
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-sm font-semibold" htmlFor="adj-team">
              {t('score.team')}
              <select id="adj-team" className={inputCls} value={teamId} onChange={(e) => { setTeamId(e.target.value) }}>
                <option value="">{t('score.pick_team')}</option>
                {state.teams.map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    {tm.number}. {pickText(tm.name, locales)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold" htmlFor="adj-delta">
              {t('score.delta')}
              <input id="adj-delta" className={`${inputCls} w-32 font-mono`} inputMode="numeric" value={delta} onChange={(e) => { setDelta(e.target.value) }} />
            </label>
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-semibold" htmlFor="adj-reason">
              {t('score.reason')}
              <input id="adj-reason" className={inputCls} maxLength={200} value={reason} onChange={(e) => { setReason(e.target.value) }} />
            </label>
          </div>
          <div>
            <button type="submit" className={btnPrimary} disabled={!adjustOk || busy || !connected}>
              {t('score.adjust_submit')}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
