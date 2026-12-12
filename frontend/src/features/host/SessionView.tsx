import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'
import { useCountdown } from '@/hooks/useLiveState'

import { ActionsMenu } from './ActionsMenu'
import { AbortConfirm } from './AbortConfirm'
import { ControlBar } from './ControlBar'
import { CorrectionPanel } from './CorrectionPanel'
import { DisplayNow } from './DisplayNow'
import { canCorrectQuestion, formatClock } from './hostLogic'
import { QuestionPreview } from './QuestionPreview'
import { ScorePanel } from './ScorePanel'
import { SettingsPanel } from './SettingsPanel'
import { SlidePreview } from './SlidePreview'
import { VideoControl } from './VideoControl'
import { StageResults } from './StageResults'
import { TeamList } from './TeamList'
import type { HostRunner } from './useHostRunner'
import { btnPrimary, btnSecondary, headingCls, panelCls } from './ui'

const TABS = ['question', 'teams', 'fix'] as const
type Tab = (typeof TABS)[number]

interface SessionViewProps {
  state: HostState
  receivedAt: number
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
}

/** Açık oturumun iki bölgeli görünümü: sol akış, sağ gruplar. Oturum değişince yeniden kurulur (key); durum değişiminde sekme ve girdiler korunur. */
export function SessionView({ state, receivedAt, locales, runner, connected }: SessionViewProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const [tieSelection, setTieSelection] = useState<string[]>([])
  const [tab, setTab] = useState<Tab>('question')
  const session = state.session
  // Eşitlik seçimi yalnız o stage_results anına aittir; durum değişince sıfırlanır.
  const [tieStatus, setTieStatus] = useState(session?.status)
  if (tieStatus !== session?.status) {
    setTieStatus(session?.status)
    setTieSelection([])
  }
  const remaining = useCountdown(session?.status === 'answering' ? session.remaining_ms : null, receivedAt)
  if (session === null) return null

  const shownMs = session.status === 'answering' ? remaining : session.remaining_ms
  // Okuma sırası PC §3.1: oturum içerik dili → yarışmanın varsayılan dili → arayüz/sabit sıra.
  const contentLocales = [session.content_locale, ...(session.default_locale === undefined ? [] : [session.default_locale]), ...locales]
  const tie = state.results?.tie ?? null
  const question = state.question

  // Telefon (< lg): sekmeli tek sütun; masaüstünde hepsi görünür (DESIGN §5.2).
  const show = (name: Tab): string => (tab === name ? '' : 'max-lg:hidden')
  const pin = session.status === 'lobby' ? state.game.pin : undefined

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <div role="tablist" aria-label={t('tabs.label')} className="flex gap-2 lg:hidden">
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            className={`${tab === name ? btnPrimary : btnSecondary} flex-1`}
            onClick={() => {
              setTab(name)
            }}
          >
            {t(`tabs.${name}`)}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-4 lg:col-span-8">
        <div className={`flex flex-col gap-4 ${show('question')}`}>
        {pin !== undefined && (
          <section aria-label={t('lobby.pin_label')} className={`${panelCls} flex flex-wrap items-baseline gap-4`}>
            <span className="text-sm font-semibold text-ink-muted">{t('lobby.pin_label')}</span>
            <span data-testid="game-pin" className="font-mono text-3xl font-bold tracking-widest">
              {pin}
            </span>
            <span className="text-sm text-ink-muted">{t('lobby.qr_note')}</span>
          </section>
        )}
        {question !== undefined && (
          <QuestionPreview
            key={`${question.sq_id}:${session.status}`}
            question={question}
            locales={contentLocales}
            optionCounts={state.option_counts}
          />
        )}
        <SlidePreview state={state} locales={contentLocales} />
        <section aria-label={t('status.label')} className={`${panelCls} flex flex-col gap-4 max-lg:order-first`}>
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
          <VideoControl state={state} runner={runner} connected={connected} />
          <ControlBar
            state={state}
            runner={runner}
            connected={connected}
            tieSelection={tie === null ? null : tieSelection}
            tieSlots={tie === null ? null : tie.slots}
          />
          <ActionsMenu state={state} locales={locales} connected={connected} disabled={runner.pending !== null} />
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
        </div>
        <div className={`flex flex-col gap-4 ${show('fix')}`}>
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
      </div>
      <div className={`lg:col-span-4 ${show('teams')}`}>
        <TeamList state={state} locales={locales} runner={runner} connected={connected} />
      </div>
    </div>
  )
}

const STATE_KEYS = ['lobby', 'question_shown', 'slide_shown', 'answering', 'paused', 'locked', 'revealed', 'scoreboard', 'stage_results'] as const
type StateKey = (typeof STATE_KEYS)[number]
function isStateKey(status: string): status is StateKey {
  return (STATE_KEYS as readonly string[]).includes(status)
}
function stateKey(status: string): StateKey | 'unknown' {
  return isStateKey(status) ? status : 'unknown'
}
