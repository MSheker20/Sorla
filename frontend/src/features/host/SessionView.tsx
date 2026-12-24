import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'
import { useIsWide } from '@/hooks/useIsWide'

import { ActionsMenu } from './ActionsMenu'
import { CancelQuestion } from './CancelQuestion'
import { ControlBar } from './ControlBar'
import { CorrectionPanel } from './CorrectionPanel'
import { EndGame } from './EndGame'
import { answerProgress, canCorrectQuestion, canEditAnswers } from './hostLogic'
import { QuestionPane } from './QuestionPane'
import { RejoinRequests } from './RejoinRequests'
import { ScorePanel } from './ScorePanel'
import { SettingsPanel } from './SettingsPanel'
import { StageSummary } from './StageResults'
import { TeamPane, type Notify } from './TeamPane'
import { useAnswerWriter } from './useAnswerWriter'
import type { HostRunner } from './useHostRunner'
import { btnSecondary } from './ui'

const TABS = ['question', 'teams', 'fix'] as const
type Tab = (typeof TABS)[number]

interface SessionViewProps {
  state: HostState
  receivedAt: number
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
  notify: Notify
  /** "Düzelt ve ayarlar" (PC'de çekmece, telefonda sekme). */
  panelOpen: boolean
  onPanel: (open: boolean) => void
  /** Kısa bildirim; bölmelerin üstünde, kumanda çubuğunu örtmeden durur. */
  toast: ReactNode
  /** Panelin sonundaki cihaz/çıkış bağlantıları. */
  links: ReactNode
}

/** Durum değişince telefonda öne gelen sekme; null = olduğu yerde kalır. */
function tabForStatus(state: HostState): Tab | null {
  const status = state.session?.status ?? ''
  if (['lobby', 'question_shown', 'slide_shown', 'revealed'].includes(status)) return 'question'
  if (status === 'answering' || status === 'scoreboard') return 'teams'
  if (status === 'stage_results') return state.results?.tie == null ? 'question' : 'teams'
  return null
}

/** Açık oturum: solda soru, sağda gruplar, altta sabit kumanda çubuğu. Oturum değişince yeniden kurulur (key). */
export function SessionView(props: SessionViewProps): JSX.Element | null {
  const { state, receivedAt, locales, runner, connected, notify, panelOpen, onPanel, toast, links } = props
  const { t } = useTranslation('host')
  const wide = useIsWide()
  const writer = useAnswerWriter(state, notify)
  const [tieSelection, setTieSelection] = useState<string[]>([])
  const [tab, setTab] = useState<Tab>(() => tabForStatus(state) ?? 'question')
  const [panelTeam, setPanelTeam] = useState('')
  const session = state.session
  const status = session?.status
  const [seenStatus, setSeenStatus] = useState(status)
  if (seenStatus !== status) {
    setSeenStatus(status)
    // Eşitlik seçimi yalnız o stage_results anına aittir.
    setTieSelection([])
    const next = tabForStatus(state)
    if (next !== null) setTab(next)
  }
  if (session === null || status === undefined) return null

  // Okuma sırası PC §3.1: oturum içerik dili → yarışmanın varsayılan dili → arayüz/sabit sıra.
  const contentLocales = [session.content_locale, ...(session.default_locale === undefined ? [] : [session.default_locale]), ...locales]
  const tie = state.results?.tie ?? null
  const question = state.question
  const results = status === 'stage_results'
  const progress = answerProgress(state)
  const showPanel = wide ? panelOpen : tab === 'fix'
  const tabLabel = (name: Tab): string => {
    if (name === 'question' && results) return t('tabs.summary')
    if (name === 'teams' && canEditAnswers(status)) return t('tabs.teams_count', { answered: progress.answered, total: progress.total })
    return t(`tabs.${name}`)
  }

  return (
    <>
      {!wide && (
        <div role="tablist" aria-label={t('tabs.label')} className="grid shrink-0 grid-cols-3 gap-2 px-4 py-2">
          {TABS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              tabIndex={tab === name ? 0 : -1}
              className="min-h-11 rounded-pill border-(length:--bw-2) border-edge text-[0.9375rem] font-bold whitespace-nowrap aria-selected:bg-ink aria-selected:text-paper"
              onClick={() => {
                setTab(name)
              }}
              onKeyDown={(e) => {
                // Sekme deseni (WAI-ARIA): Sol/Sağ komşu sekmeye geçer ve onu odaklar.
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                const step = e.key === 'ArrowRight' ? 1 : -1
                const next = TABS[(TABS.indexOf(name) + step + TABS.length) % TABS.length] ?? name
                setTab(next)
                e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus()
              }}
              data-tab={name}
            >
              {tabLabel(name)}
            </button>
          ))}
        </div>
      )}
      <RejoinRequests state={state} locales={locales} runner={runner} connected={connected} />
      <main id="host-main" tabIndex={-1} className="relative grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] focus:[box-shadow:none] focus:outline-none lg:grid-cols-[minmax(0,1fr)_33.75rem] lg:px-5">
        {(wide || tab === 'question') && (
          <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-4 py-5 lg:pr-5 lg:pl-0">
            {results ? <StageSummary state={state} locales={contentLocales} /> : null}
            {/* Sonuçta yalnız eşitlik turunun sorusu önizlenir; sorulmadan kalan normal sorular gösterilmez. */}
            {(!results || tie !== null) && (
              <QuestionPane state={results ? { ...state, question: undefined } : state} locales={contentLocales} runner={runner} connected={connected} />
            )}
          </div>
        )}
        {(wide || tab === 'teams') && (
          <div className="flex min-h-0 flex-col px-3 pt-2 lg:border-l-(length:--bw-2) lg:border-line lg:pr-0 lg:pl-4">
            <TeamPane
              state={state}
              locales={locales}
              contentLocales={contentLocales}
              runner={runner}
              connected={connected}
              writer={writer}
              notify={notify}
              onPoints={(teamId) => {
                setPanelTeam(teamId)
                setTab('fix')
                onPanel(true)
              }}
              tieSelection={tieSelection}
              onToggleTie={(id) => {
                setTieSelection((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
              }}
            />
          </div>
        )}
        {showPanel && (
          <section
            aria-label={t('panel.title')}
            className="flex min-h-0 flex-col gap-6 overflow-y-auto bg-paper-2 px-5 pt-4 pb-5 lg:absolute lg:inset-y-0 lg:right-0 lg:z-(--z-overlay) lg:w-[28.75rem] lg:border-l-(length:--bw-2) lg:border-edge"
          >
            <div className="flex items-center">
              <PanelHeading focus={wide} text={t('panel.title')} />
              {wide && (
                <button
                  type="button"
                  className={btnSecondary}
                  onClick={() => {
                    onPanel(false)
                  }}
                >
                  {t('pair.close')}
                </button>
              )}
            </div>
            <ScorePanel key={panelTeam} state={state} locales={locales} runner={runner} connected={connected} initialTeam={panelTeam} notify={notify} />
            {question !== undefined && canCorrectQuestion(state) && (
              <CorrectionPanel
                key={question.sq_id}
                session={session}
                question={question}
                locales={contentLocales}
                runner={runner}
                connected={connected}
                notify={notify}
              />
            )}
            <CancelQuestion state={state} runner={runner} connected={connected} />
            <SettingsPanel state={state} runner={runner} connected={connected} />
            <ActionsMenu state={state} locales={locales} connected={connected} runner={runner} />
            <EndGame state={state} runner={runner} connected={connected} />
            {links}
          </section>
        )}
        {toast}
      </main>
      <ControlBar
        state={state}
        receivedAt={receivedAt}
        runner={runner}
        connected={connected}
        tieSelection={tie === null ? null : tieSelection}
        tieSlots={tie === null ? null : tie.slots}
        unsaved={writer.unsaved}
      />
    </>
  )
}

/** Çekmece açılınca odak başlığa gelir: Boşluk birincil eylem kalır, Tab panele girer. */
function PanelHeading({ focus, text }: { focus: boolean; text: string }): JSX.Element {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focus) ref.current?.focus()
  }, [focus])
  return (
    <h2 ref={ref} tabIndex={-1} className="flex-1 text-xl font-bold focus:[box-shadow:none] focus:outline-none">
      {text}
    </h2>
  )
}
