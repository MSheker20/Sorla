import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useState, type JSX, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'

import { hostLogout, isApiError } from '@/api/client'
import { hasAdminAccess } from '@/api/session'
import type { HostState } from '@/api/types'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { LiveAnnouncer } from '@/components/LiveAnnouncer'
import { ShortcutHelp } from '@/components/ShortcutHelp'
import { Wordmark } from '@/components/Wordmark'
import { useFeedback } from '@/features/feedback/useFeedback'
import { useHostState } from '@/hooks/useLiveState'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useWakeLock } from '@/hooks/useWakeLock'
import { isEmbedded } from '@/lib/embedded'
import { errorText } from '@/lib/errorText'

import { useHostAnnouncement } from './announce'
import { ControlBar } from './ControlBar'
import { ControllerList } from './Controllers'
import { DisplayDialog } from './DisplayDialog'
import { EndGame } from './EndGame'
import { FinalPanel } from './FinalPanel'
import { getHostGame, hostKeys } from './hostApi'
import { hasLiveSession, isSingleStage, isTerminalStatus, ownsLetterKeys, resolveTitle, pickText, stateKey } from './hostLogic'
import { PairDialog } from './PairDialog'
import { SessionView } from './SessionView'
import { StageStart } from './StageStart'
import { useCurrentShortcuts } from './useCurrentShortcuts'
import { useHostRunner } from './useHostRunner'
import { btnSecondary, kbdCls, panelCls, sectionHeadCls } from './ui'

const TOAST_MS = 5000

/** Oturum açıkken host paneli: durum canlı çekilir (SSE `changed` → yeniden çek). */
export function HostPanel({ gameId }: { gameId: string }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const navigate = useNavigate()
  const live = useHostState()
  const runner = useHostRunner()
  const game = useQuery({ queryKey: hostKeys.game(), queryFn: ({ signal }) => getHostGame(signal), retry: false })
  const [dialog, setDialog] = useState<'pair' | 'controllers' | 'display' | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [message, setMessage] = useState<{ text: string; undo: (() => void) | null } | null>(null)
  const state = live.data
  const locales = [i18n.language, 'tr', 'en']
  const title = game.data ? resolveTitle(game.data.game.title, locales) : ''
  usePageTitle(t('tab'), title)
  const session = state?.session ?? null
  const status = session?.status
  const live_ = hasLiveSession(state)
  useWakeLock(live_)
  // Demoda yarışma ekranı zaten yandadır; stüdyoya dönüş, çıkış ve cihaz bağlama çerçevede çalışmaz.
  const embedded = isEmbedded()
  const { openFeedback, popup: feedback } = useFeedback('host', { raised: true })
  const hasAdmin = hasAdminAccess() && !embedded
  const others = state?.host_devices.filter((d) => !d.is_self) ?? []
  const shortcuts = useCurrentShortcuts(state)

  // Yeni soru ve cevap girişi başlarken çekmece kapanır; grupların üstünü örtmesin.
  const [seenStatus, setSeenStatus] = useState(status)
  if (seenStatus !== status) {
    setSeenStatus(status)
    if (status === 'question_shown' || status === 'answering') setPanelOpen(false)
  }

  const notify = useCallback((text: string, undo?: () => void) => {
    setMessage({ text, undo: undo ?? null })
  }, [])
  const closeDialog = useCallback(() => {
    setDialog(null)
  }, [])

  // Kısayollar: W yansıtma ekranı, Q telefonu bağla, M düzelt paneli, Alt+S stüdyoya dön (DESIGN §5.5).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setPanelOpen(false)
        return
      }
      if (e.repeat || e.ctrlKey || e.metaKey || ownsLetterKeys(e.target)) return
      const key = e.key.toLowerCase()
      if (e.altKey && e.code === 'KeyS' && hasAdmin) {
        e.preventDefault()
        void navigate('/studio')
      } else if (e.altKey) return
      else if (key === 'w' && !embedded) setDialog('display')
      else if (key === 'q' && !embedded) setDialog('pair')
      else if (key === 'm' && live_) setPanelOpen((v) => !v)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [embedded, hasAdmin, live_, navigate])

  // Çakışma notu 3 sn görünür (DESIGN §5.2); hata notu elle kapatılır.
  const notice = runner.notice
  const dismiss = runner.dismiss
  useEffect(() => {
    if (notice?.kind !== 'conflict') return undefined
    const id = setTimeout(dismiss, 3000)
    return () => {
      clearTimeout(id)
    }
  }, [notice, dismiss])
  useEffect(() => {
    if (message === null) return undefined
    const id = setTimeout(() => {
      setMessage(null)
    }, TOAST_MS)
    return () => {
      clearTimeout(id)
    }
  }, [message])
  const onPaired = useCallback(() => {
    setDialog(null)
    notify(t('pair.paired'))
  }, [notify, t])
  const onDisplayConnected = useCallback(() => {
    setDialog(null)
    notify(t('display.now_connected'))
  }, [notify, t])

  // Fareyle/dokunarak basılan düğme odağı tutmaz: Boşluk hep kumanda çubuğunun birincil eylemidir (klavye odağı değişmez).
  const releasePointerFocus = (e: MouseEvent): void => {
    if (e.detail === 0 || !(e.target instanceof Element)) return
    const button = e.target.closest('button')
    if (button !== null && button.closest('[role="dialog"], [role="menu"]') === null) button.blur()
  }

  let noticeText = ''
  if (notice?.kind === 'conflict') {
    if (!notice.already) noticeText = t('notice.changed')
    else noticeText = notice.by !== null ? t('notice.already_by', { by: notice.by }) : t('notice.already')
  } else if (notice?.kind === 'error') noticeText = errorText(i18n, notice.code)
  const isError = notice?.kind === 'error'
  const toastText = noticeText !== '' ? noticeText : (message?.text ?? '')
  const undo = noticeText === '' ? (message?.undo ?? null) : null
  const toast: ReactNode = toastText !== '' && (
    <div
      role={isError ? 'alert' : 'status'}
      data-testid="host-toast"
      className={`absolute z-(--z-toast) flex items-center gap-4 rounded-1 px-4 py-2 font-semibold shadow-(--shadow-stamp) max-lg:inset-x-4 max-lg:top-2 lg:bottom-4 lg:left-5 lg:max-w-xl ${isError ? 'bg-bad text-on-status' : 'bg-ink text-paper'}`}
    >
      <span className="min-w-0 flex-1 py-1">{toastText}</span>
      {undo !== null && (
        <button
          type="button"
          className="min-h-11 shrink-0 font-bold underline underline-offset-2"
          onClick={() => {
            undo()
            setMessage(null)
          }}
        >
          {t('entry.undo')}
        </button>
      )}
      {isError && (
        <button type="button" className="min-h-11 shrink-0 font-bold underline underline-offset-2" onClick={dismiss}>
          {t('notice.dismiss')}
        </button>
      )}
    </div>
  )

  const links = !embedded && (
    <section aria-label={t('links.label')} className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
      {state !== undefined && (
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            setDialog('controllers')
          }}
        >
          {t('indicators.controllers', { count: others.length })}
        </button>
      )}
      {hasAdmin && (
        <Link to="/studio" className={btnSecondary} aria-keyshortcuts="Alt+S">
          {t('studio_back')}
        </Link>
      )}
      <button
        type="button"
        className={btnSecondary}
        onClick={() => {
          void hostLogout()
        }}
      >
        {t('logout')}
      </button>
      <LanguageSwitch />
    </section>
  )

  let body: JSX.Element
  if (live_ && state !== undefined) {
    body = (
      <SessionView
        key={session?.id ?? ''}
        state={state}
        receivedAt={live.receivedAt}
        locales={locales}
        runner={runner}
        connected={live.connected}
        notify={notify}
        panelOpen={panelOpen}
        onPanel={setPanelOpen}
        toast={toast}
        links={links}
      />
    )
  } else if (state?.summary !== undefined && session !== null) {
    const contentLocales = [session.content_locale, ...(session.default_locale === undefined ? [] : [session.default_locale]), ...locales]
    body = (
      <>
        <main id="host-main" tabIndex={-1} className="relative min-h-0 flex-1 overflow-y-auto focus:outline-none">
          <div className="flex flex-col gap-6 p-5">
            <FinalPanel state={state} summary={state.summary} locales={contentLocales} />
            {!embedded && (
              <section aria-labelledby="host-feedback" className={`${panelCls} flex flex-wrap items-center justify-between gap-4`}>
                <div>
                  <h2 id="host-feedback" className={sectionHeadCls}>
                    {t('feedback.title')}
                  </h2>
                  <p>{t('feedback.text')}</p>
                </div>
                <button type="button" className={btnSecondary} onClick={openFeedback}>
                  {t('feedback.button')}
                </button>
              </section>
            )}
            {links}
          </div>
          {toast}
        </main>
        <ControlBar state={state} receivedAt={live.receivedAt} runner={runner} connected={live.connected} tieSelection={null} tieSlots={null} unsaved={0} />
      </>
    )
  } else {
    const last = session !== null && isTerminalStatus(session.status) ? session.status : null
    body = (
      <main id="host-main" tabIndex={-1} className="relative min-h-0 flex-1 overflow-y-auto focus:outline-none">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 p-5">
          {state?.game.status === 'finished' && <p className="text-xl font-bold">{t('end.done')}</p>}
          {state?.game.status === 'open' && (
            <>
              <StageStart runner={runner} connected={live.connected} locales={locales} lastStatus={last} />
              <EndGame state={state} runner={runner} connected={live.connected} />
            </>
          )}
          {state === undefined && live.error !== null && (
            <p role="alert" className="text-bad">
              {errorText(i18n, isApiError(live.error) ? live.error.code : 'unknown')}
            </p>
          )}
          {state === undefined && live.error === null && (
            <p role="status" className="text-ink-muted">
              {t('status.loading')}
            </p>
          )}
          {links}
        </div>
        {toast}
      </main>
    )
  }

  let place = ''
  if (state?.summary !== undefined) place = t('state.finished')
  else if (live_ && status === 'lobby') place = t('state.lobby')
  else if (live_ && status === 'stage_results') place = t(`state.${stateKey(status, state !== undefined && isSingleStage(state))}`)
  else if (live_ && state?.question !== undefined) {
    place =
      state.question.tiebreak_team_ids != null
        ? t('question.tiebreak')
        : t('question.ordinal', { n: state.question.ordinal, total: state.question.total })
  }
  const displayOn = state?.display_connected === true

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-paper text-ink" data-game-id={gameId} data-opts={state?.theme?.style} onClick={releasePointerFocus}>
      <HostAnnouncer state={state} receivedAt={live.receivedAt} />
      <a
        href="#host-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-(--z-overlay) focus:bg-paper focus:p-3"
      >
        {t('skip_to_main')}
      </a>
      <header className="flex shrink-0 items-center gap-3 border-b-(length:--bw-2) border-line px-4 py-2 lg:px-5">
        <Wordmark className="text-md" />
        <h1 className="min-w-0 truncate text-md font-bold max-lg:sr-only">{title !== '' ? title : t('title')}</h1>
        <span className="flex-1 font-mono text-[0.9375rem] font-semibold whitespace-nowrap">{place}</span>
        <span role="status" className={live.connected ? 'sr-only' : 'text-sm font-bold text-warn'} data-connected={live.connected}>
          {live.connected ? t('connection.online') : t('connection.reconnecting')}
        </span>
        {state !== undefined && !embedded && (
          <button
            type="button"
            data-testid="display-chip"
            className={`${btnSecondary} whitespace-nowrap ${displayOn ? 'border-ok text-ok' : 'border-warn text-warn'}`}
            aria-haspopup="dialog"
            aria-keyshortcuts="W"
            onClick={() => {
              setDialog('display')
            }}
          >
            {t(displayOn ? 'indicators.display_on' : 'display.open')}
            <kbd aria-hidden="true" className={`${kbdCls} max-lg:hidden`}>
              W
            </kbd>
          </button>
        )}
        {!embedded && (
          <button
            type="button"
            className={`${btnSecondary} whitespace-nowrap max-lg:hidden`}
            aria-haspopup="dialog"
            aria-keyshortcuts="Q"
            onClick={() => {
              setDialog('pair')
            }}
          >
            {t('pair.open')}
          </button>
        )}
        {live_ && (
          <button
            type="button"
            className={`${btnSecondary} whitespace-nowrap max-lg:hidden`}
            aria-expanded={panelOpen}
            aria-keyshortcuts="M"
            onClick={() => {
              setPanelOpen((v) => !v)
            }}
          >
            {t('panel.title')}
            <kbd aria-hidden="true" className={kbdCls}>
              M
            </kbd>
          </button>
        )}
        <ShortcutHelp context="host" current={shortcuts} triggerClassName={`${btnSecondary} max-lg:hidden`} />
      </header>
      {body}
      {feedback}
      {dialog === 'pair' && <PairDialog otherDevices={others.length} onClose={closeDialog} onPaired={onPaired} />}
      {dialog === 'controllers' && <ControllerList onClose={closeDialog} />}
      {dialog === 'display' && <DisplayDialog onClose={closeDialog} onConnected={onDisplayConnected} />}
    </div>
  )
}

const STATE_KEYS = ['question_shown', 'answering', 'paused', 'locked', 'revealed', 'scoreboard', 'stage_results'] as const
/**
 * Duyuru bölgesi ayrı yaprak bileşendir: geri sayım (250 ms) yalnız bunu yeniden çizer, panelin
 * tamamını değil (DisplayAnnouncer ile aynı desen).
 */
function HostAnnouncer({ state, receivedAt }: { state: HostState | undefined; receivedAt: number }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const announced = useHostAnnouncement(state, receivedAt)
  const a = announced.announcement
  let text = ''
  if (a?.kind === 'state') text = t('announce.state', { state: t(`state.${a.status === 'stage_results' && state !== undefined && isSingleStage(state) ? 'results' : announcedStateKey(a.status)}`) })
  else if (a?.kind === 'remaining') text = t('announce.remaining', { count: a.seconds })
  else if (a?.kind === 'time_up') text = t('announce.time_up')
  else if (a?.kind === 'versus') {
    const winner = state?.question?.options.find((o) => o.id === a.outcome)
    text = winner === undefined ? t('versus.tie_title') : t('versus.announce_winner', { name: pickText(winner.text, [state?.session?.content_locale ?? '', i18n.language]) })
  }
  return <LiveAnnouncer message={text} nonce={announced.nonce} />
}

function announcedStateKey(status: string): (typeof STATE_KEYS)[number] {
  return STATE_KEYS.find((k) => k === status) ?? 'question_shown'
}
