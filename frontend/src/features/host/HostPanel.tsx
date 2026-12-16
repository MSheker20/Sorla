import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'

import { hostLogout, isApiError } from '@/api/client'
import { getToken } from '@/api/session'
import type { HostState } from '@/api/types'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { LiveAnnouncer } from '@/components/LiveAnnouncer'
import { ShortcutHelp } from '@/components/ShortcutHelp'
import { useHostState } from '@/hooks/useLiveState'

import { useHostAnnouncement } from './announce'
import { ControllerList } from './Controllers'
import { errorText } from '@/lib/errorText'
import { getHostGame, hostKeys } from './hostApi'
import { hasLiveSession, isInteractiveTarget, isTerminalStatus, resolveTitle } from './hostLogic'
import { DisplayFallback } from './OpenDisplay'
import { PairDialog } from './PairDialog'
import { SessionView } from './SessionView'
import { StageStart } from './StageStart'
import { useHostRunner } from './useHostRunner'
import { useOpenDisplay } from './useOpenDisplay'
import { btnSecondary } from './ui'

/** Oturum açıkken host paneli: durum canlı çekilir (SSE `changed` → yeniden çek). */
export function HostPanel({ gameId }: { gameId: string }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const navigate = useNavigate()
  const live = useHostState()
  const runner = useHostRunner()
  const game = useQuery({ queryKey: hostKeys.game(), queryFn: ({ signal }) => getHostGame(signal), retry: false })
  const display = useOpenDisplay()
  const [dialog, setDialog] = useState<'pair' | 'controllers' | null>(null)
  const [pairedNote, setPairedNote] = useState(false)
  const state = live.data
  const locales = [i18n.language, 'tr', 'en']
  const title = game.data ? resolveTitle(game.data.game.title, locales) : ''
  const session = state?.session ?? null
  const live_ = hasLiveSession(state)
  const hasAdmin = getToken('admin') !== null
  const others = state?.host_devices.filter((d) => !d.is_self) ?? []

  const openDisplay = display.open
  // Kısayollar: W ekranı aç, Q telefonu bağla, Alt+S stüdyoya dön (DESIGN §5.5). Alan/diyalog odaktayken çalışmaz.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat || e.ctrlKey || e.metaKey || isInteractiveTarget(e.target)) return
      if (e.altKey && e.code === 'KeyS' && hasAdmin) {
        e.preventDefault()
        void navigate('/studio')
      } else if (e.altKey) return
      else if (e.code === 'KeyW') openDisplay()
      else if (e.code === 'KeyQ') setDialog('pair')
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [openDisplay, hasAdmin, navigate])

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
    if (!pairedNote) return undefined
    const id = setTimeout(() => {
      setPairedNote(false)
    }, 4000)
    return () => {
      clearTimeout(id)
    }
  }, [pairedNote])
  const onPaired = useCallback(() => {
    setDialog(null)
    setPairedNote(true)
  }, [])

  let body: JSX.Element
  if (state === undefined) {
    body =
      live.error !== null ? (
        <p role="alert" className="text-bad">
          {errorText(i18n, isApiError(live.error) ? live.error.code : 'unknown')}
        </p>
      ) : (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )
  } else if (live_) {
    body = (
      <SessionView
        key={session?.id ?? ''}
        state={state}
        receivedAt={live.receivedAt}
        locales={locales}
        runner={runner}
        connected={live.connected}
      />
    )
  } else {
    const last = session !== null && isTerminalStatus(session.status) ? session.status : null
    body = <StageStart runner={runner} connected={live.connected} locales={locales} lastStatus={last} />
  }

  let noticeText = ''
  if (notice?.kind === 'conflict') {
    if (!notice.already) noticeText = t('notice.changed')
    else noticeText = notice.by !== null ? t('notice.already_by', { by: notice.by }) : t('notice.already')
  } else if (notice?.kind === 'error') noticeText = errorText(i18n, notice.code)

  return (
    <div className="min-h-dvh bg-paper text-ink" data-game-id={gameId}>
      <HostAnnouncer state={state} receivedAt={live.receivedAt} />
      <ShortcutHelp context="host" />
      <a
        href="#host-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-(--z-overlay) focus:bg-paper focus:p-3"
      >
        {t('skip_to_main')}
      </a>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-3">
        <span className="font-mono text-sm font-bold">Sorla</span>
        <h1 className="min-w-0 flex-1 basis-40 truncate text-lg font-bold">{title !== '' ? title : t('title')}</h1>
        {live_ && state?.question !== undefined && (
          <span className="font-mono text-sm text-ink-muted">
            {state.question.tiebreak_team_ids != null
              ? t('question.tiebreak')
              : t('question.ordinal', { n: state.question.ordinal, total: state.question.total })}
          </span>
        )}
        {state !== undefined && (
          <>
            <span
              data-testid="display-chip"
              className={`font-mono text-sm ${state.display_connected ? '' : 'rounded-1 border-(length:--bw-1) border-warn px-2 text-warn'}`}
            >
              {state.display_connected ? t('indicators.display_on') : t('indicators.display_off')}
            </span>
            <button type="button" className={`${btnSecondary} font-mono`} onClick={() => {
                setDialog('controllers')
              }}>
              {t('indicators.controllers', { count: others.length })}
            </button>
          </>
        )}
        <button
          type="button"
          className={`${btnSecondary} max-lg:hidden`}
          aria-keyshortcuts="W"
          disabled={display.pending}
          onClick={display.open}
        >
          {t('display.open')} <kbd className="font-mono text-xs">W</kbd>
        </button>
        <button
          type="button"
          className={`${btnSecondary} max-lg:hidden`}
          aria-keyshortcuts="Q"
          onClick={() => {
            setDialog('pair')
          }}
        >
          {t('pair.open')} <kbd className="font-mono text-xs">Q</kbd>
        </button>
        <span role="status" className="font-mono text-sm" data-connected={live.connected}>
          {live.connected ? t('connection.online') : t('connection.reconnecting')}
        </span>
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
        <DisplayFallback blocked={display.blocked} error={display.error} onDismiss={display.dismiss} />
      </header>
      <main id="host-main" tabIndex={-1} className="mx-auto flex max-w-[90rem] flex-col gap-4 p-5">
        {(noticeText !== '' || pairedNote) && (
          <div
            role={notice?.kind === 'error' ? 'alert' : 'status'}
            aria-live={notice?.kind === 'error' ? 'assertive' : 'polite'}
            className={`flex items-center gap-3 rounded-1 border-(length:--bw-2) p-3 font-semibold ${notice?.kind === 'error' ? 'border-bad' : 'border-ink'}`}
          >
            <span className="min-w-0 flex-1">{noticeText !== '' ? noticeText : t('pair.paired')}</span>
            {notice?.kind === 'error' && (
              <button type="button" className={btnSecondary} onClick={runner.dismiss}>
                {t('notice.dismiss')}
              </button>
            )}
          </div>
        )}
        {body}
        {session?.last_transition != null && live_ && (
          <p className="font-mono text-sm text-ink-muted">
            {t('log.last', { action: session.last_transition.action, actor: session.last_transition.actor_type ?? '' })}
          </p>
        )}
        <div className="self-start">
          <LanguageSwitch />
        </div>
      </main>
      {dialog === 'pair' && (
        <PairDialog
          otherDevices={others.length}
          onClose={() => {
            setDialog(null)
          }}
          onPaired={onPaired}
        />
      )}
      {dialog === 'controllers' && (
        <ControllerList
          onClose={() => {
            setDialog(null)
          }}
        />
      )}
    </div>
  )
}

const STATE_KEYS = ['question_shown', 'answering', 'paused', 'locked', 'revealed', 'scoreboard', 'stage_results'] as const
/**
 * Duyuru bölgesi ayrı yaprak bileşendir: geri sayım (250 ms) yalnız bunu yeniden çizer, panelin
 * tamamını değil (DisplayAnnouncer ile aynı desen).
 */
function HostAnnouncer({ state, receivedAt }: { state: HostState | undefined; receivedAt: number }): JSX.Element {
  const { t } = useTranslation('host')
  const announced = useHostAnnouncement(state, receivedAt)
  const a = announced.announcement
  let text = ''
  if (a?.kind === 'state') text = t('announce.state', { state: t(`state.${announcedStateKey(a.status)}`) })
  else if (a?.kind === 'remaining') text = t('announce.remaining', { count: a.seconds })
  else if (a?.kind === 'time_up') text = t('announce.time_up')
  return <LiveAnnouncer message={text} nonce={announced.nonce} />
}

function announcedStateKey(status: string): (typeof STATE_KEYS)[number] {
  return STATE_KEYS.find((k) => k === status) ?? 'question_shown'
}
