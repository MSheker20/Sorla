import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type SyntheticEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { getHostScoreEvents, hostScoreAdjust, hostScoreReverse } from '@/api/client'
import type { HostState, ScoreEvent } from '@/api/types'
import { liveKeys } from '@/api/queryKeys'

import { hostKeys } from './hostApi'
import { pickText } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnSecondary, inputCls, sectionHeadCls, toggleCls } from './ui'

const KINDS = ['answer', 'manual', 'reversal', 'carry_in'] as const
type Kind = (typeof KINDS)[number]
function isKind(v: string): v is Kind {
  return (KINDS as readonly string[]).includes(v)
}
const QUICK_DELTAS = [-10, -5, 5, 10]
const RECENT = 6

function signed(n: number): string {
  return n > 0 ? `+${String(n)}` : `−${String(Math.abs(n))}`
}

interface ScorePanelProps {
  state: HostState
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
  /** Grup penceresinden gelindiyse seçili grup. */
  initialTeam: string
  notify: (text: string) => void
}

/** Elle puan ve son puan hareketleri (değişmez log; geri alma ters kayıttır, PC §6.4). */
export function ScorePanel({ state, locales, runner, connected, initialTeam, notify }: ScorePanelProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const queryClient = useQueryClient()
  const session = state.session
  const [teamId, setTeamId] = useState(initialTeam)
  const [delta, setDelta] = useState('')
  const [reason, setReason] = useState('')
  const [showAll, setShowAll] = useState(false)

  const sessionId = session?.id ?? ''
  // Puan olayı yazan her işlem version'ı artırır; yalnız rev'i artıran cevaplar listeyi değiştirmez.
  const version = session?.version ?? 0
  const events = useQuery({
    queryKey: hostKeys.scoreEvents(sessionId, version),
    queryFn: ({ signal }) => getHostScoreEvents(sessionId, signal),
    enabled: session !== null,
    placeholderData: keepPreviousData,
    retry: false,
  })
  if (session === null) return null

  const list = [...(events.data ?? [])].reverse()
  const reversed = new Set(list.map((e) => e.reverses_event_id).filter((id): id is string => id !== null))
  const busy = runner.pending !== null || !connected
  const teamName = (id: string): string => {
    const tm = state.teams.find((x) => x.id === id)
    return tm ? pickText(tm.name, locales) : id
  }
  const deltaNum = Number(delta)
  const adjustOk = teamId !== '' && Number.isInteger(deltaNum) && deltaNum !== 0 && Math.abs(deltaNum) <= 10000
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['host', 'score-events'] })
    void queryClient.invalidateQueries({ queryKey: liveKeys.host() })
  }

  const adjust = (e: SyntheticEvent): void => {
    e.preventDefault()
    if (!adjustOk || busy) return
    const why = reason.trim() !== '' ? reason.trim() : t('score.reason_default')
    void runner
      .run(`adjust:${teamId}:${delta}:${why}`, async (requestId) => {
        await hostScoreAdjust(session.id, { teamId, delta: deltaNum, reason: why }, requestId)
      })
      .then((ok) => {
        if (!ok) return
        notify(t('score.adjusted', { name: teamName(teamId), delta: signed(deltaNum) }))
        setDelta('')
        setReason('')
        refresh()
      })
  }

  const reverse = (ev: ScoreEvent): void => {
    void runner
      .run(`reverse:${ev.id}`, async (requestId) => {
        await hostScoreReverse(session.id, ev.id, t('score.reverse_reason'), requestId)
      })
      .then((ok) => {
        if (!ok) return
        notify(t('score.reverse_done', { name: teamName(ev.team_id) }))
        refresh()
      })
  }

  return (
    <>
      <form aria-label={t('score.adjust')} className="flex flex-col gap-3" onSubmit={adjust}>
        <h3 className={sectionHeadCls}>{t('score.adjust')}</h3>
        <label className="flex flex-col gap-1 text-sm font-semibold" htmlFor="adj-team">
          {t('score.team')}
          <select
            id="adj-team"
            className={inputCls}
            value={teamId}
            onChange={(e) => {
              setTeamId(e.target.value)
            }}
          >
            <option value="">{t('score.pick_team')}</option>
            {state.teams.map((tm) => (
              <option key={tm.id} value={tm.id}>
                {tm.number}. {pickText(tm.name, locales)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end gap-2">
          <div role="group" aria-label={t('score.quick')} className="flex flex-1 gap-2">
            {QUICK_DELTAS.map((d) => (
              <button
                key={d}
                type="button"
                className={`${toggleCls} flex-1 px-1 font-mono`}
                aria-pressed={delta === String(d)}
                onClick={() => {
                  setDelta(String(d))
                }}
              >
                {signed(d)}
              </button>
            ))}
          </div>
          <label className="flex w-24 flex-col gap-1 text-sm font-semibold" htmlFor="adj-delta">
            {t('score.delta')}
            <input
              id="adj-delta"
              className={`${inputCls} font-mono`}
              autoComplete="off"
              value={delta}
              onChange={(e) => {
                setDelta(e.target.value)
              }}
            />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold" htmlFor="adj-reason">
          {t('score.reason')}
          <input
            id="adj-reason"
            className={inputCls}
            maxLength={200}
            autoComplete="off"
            placeholder={t('score.reason_placeholder')}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value)
            }}
          />
        </label>
        <button type="submit" className={btnSecondary} disabled={!adjustOk || busy}>
          {t('score.adjust_submit')}
        </button>
      </form>
      <section aria-label={t('score.events')} className="flex flex-col">
        <h3 className={sectionHeadCls}>{t('score.events')}</h3>
        {list.length === 0 && <p className="mt-1 text-ink-muted">{t('score.empty')}</p>}
        <ol>
          {(showAll ? list : list.slice(0, RECENT)).map((ev) => (
            <li key={ev.id} className="flex min-h-12 items-center gap-3 border-b-(length:--bw-1) border-line py-1">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.9375rem] font-semibold">{teamName(ev.team_id)}</span>
                <span className="block truncate text-sm text-ink-muted">
                  {isKind(ev.kind) ? t(`score.kind.${ev.kind}`) : ev.kind}
                  {ev.reason !== null && ev.reason !== '' && ` · ${ev.reason}`}
                </span>
              </span>
              <span className={`shrink-0 font-mono font-semibold ${ev.delta > 0 ? 'text-ok' : 'text-bad'}`}>{signed(ev.delta)}</span>
              {reversed.has(ev.id) && <span className="shrink-0 text-sm text-ink-muted">{t('score.reversed')}</span>}
              {ev.kind !== 'reversal' && !reversed.has(ev.id) && (
                <button
                  type="button"
                  className={`${btnSecondary} shrink-0 px-2`}
                  aria-label={t('score.reverse_for', { name: teamName(ev.team_id), delta: signed(ev.delta) })}
                  disabled={busy}
                  onClick={() => {
                    reverse(ev)
                  }}
                >
                  {t('score.reverse')}
                </button>
              )}
            </li>
          ))}
        </ol>
        {list.length > RECENT && (
          <button
            type="button"
            className="min-h-11 self-start text-sm font-semibold text-ink-muted underline underline-offset-2"
            aria-expanded={showAll}
            onClick={() => {
              setShowAll((v) => !v)
            }}
          >
            {showAll ? t('score.show_recent') : t('score.show_older', { count: list.length - RECENT })}
          </button>
        )}
      </section>
    </>
  )
}
