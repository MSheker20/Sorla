import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'
import { useCountdown } from '@/hooks/useLiveState'

import { AbortConfirm } from './AbortConfirm'
import { ControlBar } from './ControlBar'
import { CorrectionPanel } from './CorrectionPanel'
import { DisplayNow } from './DisplayNow'
import { canCorrectQuestion, formatClock } from './hostLogic'
import { QuestionPreview } from './QuestionPreview'
import { ScorePanel } from './ScorePanel'
import { SettingsPanel } from './SettingsPanel'
import { StageResults } from './StageResults'
import { TeamList } from './TeamList'
import type { HostRunner } from './useHostRunner'
import { headingCls, panelCls } from './ui'

interface SessionViewProps {
  state: HostState
  receivedAt: number
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
}

/** Açık oturumun iki bölgeli görünümü: sol akış, sağ gruplar. Durum değişince yeniden kurulur (key). */
export function SessionView({ state, receivedAt, locales, runner, connected }: SessionViewProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const [tieSelection, setTieSelection] = useState<string[]>([])
  const session = state.session
  const remaining = useCountdown(session?.status === 'answering' ? session.remaining_ms : null, receivedAt)
  if (session === null) return null

  const shownMs = session.status === 'answering' ? remaining : session.remaining_ms
  // Okuma sırası PC §3.1: oturum içerik dili → yarışmanın varsayılan dili → arayüz/sabit sıra.
  const contentLocales = [session.content_locale, ...(session.default_locale === undefined ? [] : [session.default_locale]), ...locales]
  const tie = state.results?.tie ?? null
  const question = state.question

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <div className="flex flex-col gap-4 lg:col-span-8">
        {question !== undefined && (
          <QuestionPreview
            key={`${question.sq_id}:${session.status}`}
            question={question}
            locales={contentLocales}
            optionCounts={state.option_counts}
          />
        )}
        <section aria-label={t('status.label')} className={`${panelCls} flex flex-col gap-4`}>
          <div className="flex flex-wrap items-center gap-4">
            <h2 className={headingCls}>{t(`state.${stateKey(session.status)}`)}</h2>
            {session.status === 'paused' && (
              <span className="rounded-1 border-(length:--bw-1) border-warn px-2 font-bold text-warn">{t('state.paused_badge')}</span>
            )}
            {shownMs !== null && (
              <span
                role="timer"
                aria-label={t('status.time_left')}
                className={`font-mono text-3xl font-bold ${shownMs <= 5000 && session.status === 'answering' ? 'text-warn' : ''}`}
              >
                {formatClock(shownMs)}
              </span>
            )}
          </div>
          <DisplayNow state={state} />
          <ControlBar
            state={state}
            runner={runner}
            connected={connected}
            tieSelection={tie === null ? null : tieSelection}
            tieSlots={tie === null ? null : tie.slots}
          />
        </section>
        {session.status === 'stage_results' && (
          <StageResults
            state={state}
            locales={locales}
            selection={tieSelection}
            onToggle={(id) => {
              setTieSelection((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
            }}
          />
        )}
        <ScorePanel state={state} locales={locales} runner={runner} connected={connected} />
        <SettingsPanel state={state} runner={runner} connected={connected} />
        {question !== undefined && canCorrectQuestion(state) && (
          <CorrectionPanel
            key={`${question.sq_id}:${session.status}`}
            session={session}
            question={question}
            locales={contentLocales}
            runner={runner}
            connected={connected}
          />
        )}
        <AbortConfirm state={state} runner={runner} connected={connected} />
      </div>
      <div className="lg:col-span-4">
        <TeamList state={state} locales={locales} runner={runner} connected={connected} />
      </div>
    </div>
  )
}

const STATE_KEYS = ['lobby', 'question_shown', 'answering', 'paused', 'locked', 'revealed', 'scoreboard', 'stage_results'] as const
type StateKey = (typeof STATE_KEYS)[number]
function isStateKey(status: string): status is StateKey {
  return (STATE_KEYS as readonly string[]).includes(status)
}
function stateKey(status: string): StateKey | 'unknown' {
  return isStateKey(status) ? status : 'unknown'
}
