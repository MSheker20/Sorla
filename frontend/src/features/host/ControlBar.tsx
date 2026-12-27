import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'
import { useIsWide } from '@/hooks/useIsWide'
import { useCountdown } from '@/hooks/useLiveState'
import { isCeremonyView } from '@/lib/ceremony'

import { ConfirmDialog } from './ConfirmDialog'
import { usePrimaryLabel, useSecondaryLabel } from './controlLabels'
import { MenuButton, type MenuItem } from './MenuButton'
import {
  answerProgress,
  availableControls,
  canEditAnswers,
  CONTROL_KEYS,
  formatClock,
  isInteractiveTarget,
  isSingleStage,
  MAX_EXTENSION_SEC,
  nextFinalView,
  ownsLetterKeys,
  secondaryActions,
  shortcutFor,
  stateKey,
  versusOf,
  type ControlId,
  type SecondaryAction,
} from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnPrimary, btnSecondary, kbdCls } from './ui'

const REOPEN_SECONDS = 30
const HOLD_MS = 600
/** Durum değişince birincil düğme bu kadar kilitli kalır: çift dokunuş bir sonraki adımı tetiklemesin. */
const SETTLE_MS = 350

interface ControlBarProps {
  state: HostState
  receivedAt: number
  runner: HostRunner
  connected: boolean
  /** `finalize` için gereken eşitlik kararı; null = karar gerekmiyor. */
  tieSelection: string[] | null
  tieSlots: number | null
  /** Kaydedilemeyen hızlı girişler; açmadan önce uyarılır. */
  unsaved: number
}

type Confirm = 'finalize' | 'end_game' | 'reveal' | 'skip_to_podium'

/** Sabit kumanda çubuğu: durum ve süre solda, ikincil eylemler ve hep aynı yerdeki tek birincil düğme sağda (DESIGN §5.2). */
export function ControlBar({ state, receivedAt, runner, connected, tieSelection, tieSlots, unsaved }: ControlBarProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const wide = useIsWide()
  const primaryLabelOf = usePrimaryLabel()
  const secondaryLabel = useSecondaryLabel()
  const [confirming, setConfirming] = useState<Confirm | null>(null)
  const [holding, setHolding] = useState(false)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const swallowClick = useRef(false)

  const single = isSingleStage(state)
  const session = state.session
  const status = session?.status ?? ''
  const versus = versusOf(state)
  // Oylamada durum aynı kalıp eşleşme ya da kazanan değişebilir.
  const step = `${versus?.match.id ?? ''}:${versus?.match.winner_entry_id ?? ''}:${status}:${state.question?.sq_id ?? ''}:${state.slide?.id ?? ''}:${session?.final_view ?? ''}`
  const [seenStep, setSeenStep] = useState(step)
  const [settling, setSettling] = useState(false)
  if (seenStep !== step) {
    setSeenStep(step)
    setSettling(true)
    setConfirming(null)
  }
  const cancelHold = useCallback((): void => {
    if (holdTimer.current !== null) clearTimeout(holdTimer.current)
    holdTimer.current = null
    setHolding(false)
  }, [])
  useEffect(() => {
    if (!settling) return undefined
    const id = setTimeout(() => {
      setSettling(false)
    }, SETTLE_MS)
    return () => {
      clearTimeout(id)
    }
  }, [settling, step])
  useEffect(() => cancelHold, [step, cancelHold])

  const primary = availableControls(state).find((c) => c.primary)?.id
  const progress = answerProgress(state)
  const waiting = progress.total - progress.answered
  const extension = state.question?.extension_seconds_used ?? 0
  // Birincilik eşitliğinde ortak birincilik de seçimdir: en az bir grup yeter.
  const firstTie = state.results?.tie?.final === true
  const tieUndecided = tieSlots !== null && (firstTie ? tieSelection?.length === 0 : tieSelection?.length !== tieSlots)
  const tieIncomplete = primary === 'finalize' && tieUndecided
  const busy = runner.pending !== null
  const unavailable = !connected || tieIncomplete
  const blocked = busy || settling || unavailable

  const fire = (id: ControlId, params: Record<string, unknown> = {}): void => {
    if (session === null) return
    setConfirming(null)
    if (id === 'reopen') params.seconds = REOPEN_SECONDS
    if (id === 'set_final_view') params.view = nextFinalView(state)
    if (id === 'resolve_tie') params.mode = 'coin'
    if (id === 'finalize' && tieSlots !== null) params.tie_resolution = { advancing_team_ids: tieSelection ?? [] }
    if (id === 'skip_to_podium') void runner.runAction(session.id, 'set_final_view', session.version, { view: 'podium' })
    else if (id === 'end_game') void runner.runAction(session.id, 'end_stage', session.version, { finalize: true })
    else void runner.runAction(session.id, id, session.version, params)
  }
  const addTime = (seconds: number): void => {
    if (session !== null && extension + seconds <= MAX_EXTENSION_SEC) {
      void runner.runAction(session.id, 'add_time', session.version, { seconds })
    }
  }
  const choose = (a: SecondaryAction): void => {
    if (a.id === 'add_time') addTime(a.seconds ?? 0)
    else if (a.id === 'finalize' || a.id === 'end_game' || a.id === 'reveal' || a.id === 'skip_to_podium') setConfirming(a.id)
    else fire(a.id)
  }
  const activatePrimary = (): void => {
    if (blocked || primary === undefined || primary === 'reveal') return
    if (primary === 'finalize' || primary === 'end_game') setConfirming(primary)
    else fire(primary)
  }
  const startHold = (): void => {
    if (blocked || primary !== 'reveal' || holdTimer.current !== null) return
    setHolding(true)
    holdTimer.current = setTimeout(() => {
      cancelHold()
      fire('reveal')
    }, HOLD_MS)
  }

  // Klavye: Boşluk birincil eylem (Cevabı aç'ta basılı tutulur), harfler ikincil eylemler (DESIGN §5.5).
  const onKey = (e: KeyboardEvent): void => {
    if (session === null || e.ctrlKey || e.metaKey || e.altKey || confirming !== null) return
    if (e.key === ' ') {
      if (isInteractiveTarget(e.target)) return
      e.preventDefault()
      if (e.repeat) return
      if (primary === 'reveal') startHold()
      else activatePrimary()
      return
    }
    if (e.repeat || ownsLetterKeys(e.target)) return
    const action = shortcutFor(state, e.key)
    if (action === null || action.kind === 'primary') return
    e.preventDefault()
    if (busy || !connected) return
    if (action.kind === 'add_time') addTime(action.seconds)
    else if (action.id === 'end_game') setConfirming('end_game')
    else fire(action.id)
  }
  const handlers = useRef({ onKey, cancelHold })
  // Layout effect: düğme etkin göründüğü an klavye de yeni durumu kullanır; basış yutulmaz.
  useLayoutEffect(() => {
    handlers.current = { onKey, cancelHold }
  })
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      handlers.current.onKey(e)
    }
    const up = (e: KeyboardEvent): void => {
      if (e.key === ' ') handlers.current.cancelHold()
    }
    const blur = (): void => {
      handlers.current.cancelHold()
    }
    document.addEventListener('keydown', down)
    document.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      document.removeEventListener('keydown', down)
      document.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])

  if (session === null || primary === undefined) return null

  const primaryLabel = primaryLabelOf(primary, state)
  const keyOf = (a: SecondaryAction): string | undefined => (a.id === 'add_time' ? (a.seconds === 10 ? '+' : undefined) : CONTROL_KEYS[a.id])
  const undecided = (a: SecondaryAction): boolean => a.id === 'finalize' && firstTie && tieUndecided
  const overLimit = (a: SecondaryAction): boolean => a.id === 'add_time' && extension + (a.seconds ?? 0) > MAX_EXTENSION_SEC

  let hint = ''
  if (!connected) hint = t('reasons.offline')
  else if (tieIncomplete) hint = firstTie ? t('reasons.first_undecided') : t('reasons.tie_incomplete', { count: tieSlots })
  else if (unsaved > 0 && canEditAnswers(status)) hint = t('hint.unsaved', { count: unsaved })
  else if (versus !== null && (status === 'question_shown' || status === 'locked' || status === 'revealed' || (status === 'answering' && waiting === 0))) {
    hint = t(status === 'question_shown' ? 'versus.hint_table' : status !== 'revealed' ? 'hint.locked' : versus.tie ? 'versus.hint_tie' : 'versus.hint_winner')
  } else if (status === 'lobby') {
    hint =
      state.game.join_mode === 'open'
        ? t('hint.joined', { count: state.teams.length })
        : t('hint.connected', { count: state.teams.filter((tm) => tm.connected_devices > 0).length })
  } else if (status === 'answering') hint = waiting > 0 ? t('hint.waiting', { count: waiting }) : t('hint.all_answered')
  else if (status === 'stage_results') hint = primary === 'start_tiebreak' ? t('hint.tied', { count: state.results?.tie?.team_ids.length ?? 0 }) : t('hint.final')
  else if (isCeremonyView(session.final_view)) hint = t(`ceremony.on_screen.${session.final_view}`)
  else if (status === 'finished') hint = t((session.final_view ?? 'podium') === 'podium' ? 'hint.final_podium' : 'hint.final_finding')
  else if (status === 'question_shown' || status === 'paused' || status === 'locked' || status === 'revealed' || status === 'scoreboard' || status === 'slide_shown') {
    hint = t(`hint.${status}`)
  }
  const hintWarn = !connected || tieIncomplete || (unsaved > 0 && canEditAnswers(status))

  const secondary = secondaryActions(state)
  const shown = secondary.filter((a) => a.prominent).slice(0, wide ? 2 : 1)
  const menu: MenuItem[] = secondary
    .filter((a) => !shown.includes(a) && !overLimit(a))
    .map((a) => {
      const shortcut = wide ? keyOf(a) : undefined
      return {
        id: `${a.id}${String(a.seconds ?? '')}`,
        label: secondaryLabel(a, state),
        ...(shortcut === undefined ? {} : { shortcut }),
        onSelect: () => {
          choose(a)
        },
      }
    })

  const onPrimaryKeyDown = (e: ReactKeyboardEvent): void => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    // Basılı tutarken gelen tuş tekrarı, açılan yeni adımı tetiklemesin.
    if (e.repeat || primary === 'reveal') e.preventDefault()
    if (!e.repeat) {
      swallowClick.current = primary === 'reveal'
      startHold()
    }
  }
  const onPrimaryKeyUp = (e: ReactKeyboardEvent): void => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    if (swallowClick.current) e.preventDefault()
    swallowClick.current = false
    cancelHold()
  }

  const endGame = {
    title: t('confirm.end_title'),
    body: t(status !== 'stage_results' && state.next_question !== undefined ? 'confirm.end_body_left' : 'confirm.end_body'),
    yes: t('confirm.end_yes'),
  }
  const confirmTexts = {
    end_game: endGame,
    finalize: single ? endGame : { title: t('confirm.finalize_title'), body: t('confirm.finalize_body'), yes: t('confirm.finalize_yes') },
    reveal: {
      title: t('confirm.reveal_title'),
      body: waiting > 0 ? t('confirm.reveal_body', { count: waiting }) : t('confirm.reveal_body_all'),
      yes: t('controls.reveal'),
    },
    skip_to_podium: { title: t('confirm.podium_title'), body: t('confirm.podium_body'), yes: t('controls.skip_to_podium') },
  }

  return (
    <section
      aria-label={t('controls.label')}
      className="relative flex shrink-0 flex-col gap-2 border-t-(length:--bw-2) border-edge bg-paper-2 px-4 pt-3 pb-[max(var(--s-4),env(safe-area-inset-bottom))] lg:flex-row lg:items-center lg:gap-6 lg:px-5"
    >
      <div className="flex min-h-12 items-center gap-3 lg:contents">
        <div className="whitespace-nowrap">
          <h2 className="text-sm font-medium text-ink-muted">{versus !== null && (status === 'revealed' || status === 'question_shown') ? t(status === 'revealed' ? 'versus.state_result' : 'versus.state_table') : t(`state.${stateKey(status, single)}`)}</h2>
          <TimeLeft state={state} receivedAt={receivedAt} />
        </div>
        {canEditAnswers(status) && (
          <div className="whitespace-nowrap lg:min-w-28" data-testid="answer-count">
            <span className="block text-sm text-ink-muted">{t(versus === null ? 'status.answers' : 'versus.votes')}</span>
            <span className="font-mono text-xl leading-tight font-semibold lg:text-2xl">
              {progress.answered}/{progress.total}
            </span>
          </div>
        )}
        {state.question?.tiebreak_team_ids != null && status !== 'stage_results' && status !== 'finished' && (
          <span className="rounded-1 border-(length:--bw-1) border-warn px-2 text-sm font-bold text-warn" data-testid="tiebreak-badge">
            {t('state.tiebreak_badge')}
          </span>
        )}
        {extension > 0 && (status === 'answering' || status === 'paused') && (
          <span className="text-sm text-ink-muted max-lg:hidden">{t('controls.extension', { used: extension, max: MAX_EXTENSION_SEC })}</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {shown.map((a) => {
            const shortcut = keyOf(a)
            return (
              <button
                key={`${a.id}${String(a.seconds ?? '')}`}
                type="button"
                className={`${btnSecondary} min-h-12 whitespace-nowrap lg:min-h-16`}
                aria-keyshortcuts={shortcut}
                disabled={busy || !connected || overLimit(a) || undecided(a)}
                title={overLimit(a) ? t('reasons.extension_limit') : undecided(a) ? t('reasons.first_undecided') : undefined}
                onClick={() => {
                  choose(a)
                }}
              >
                {secondaryLabel(a, state)}
                {shortcut !== undefined && (
                  <kbd aria-hidden="true" className={`${kbdCls} max-lg:hidden`}>
                    {shortcut}
                  </kbd>
                )}
              </button>
            )
          })}
          {menu.length > 0 && (
            <MenuButton
              label={t('controls.more')}
              className={`${btnSecondary} min-h-12 px-2 text-xl lg:min-h-16 lg:min-w-12`}
              placement="right-0 bottom-full mb-2"
              disabled={busy || !connected}
              items={menu}
            >
              <span aria-hidden="true">⋯</span>
            </MenuButton>
          )}
        </div>
      </div>
      <div className="relative lg:w-80 lg:shrink-0">
        <button
          type="button"
          data-testid="primary-action"
          aria-describedby="primary-hint"
          aria-keyshortcuts="Space"
          // Meşgulken `disabled` verilmez: odak ve düğmenin yeri korunur.
          aria-disabled={busy || settling ? true : undefined}
          aria-busy={busy}
          disabled={unavailable}
          data-holding={holding}
          className={`${btnPrimary} peer relative min-h-16 w-full touch-manipulation overflow-hidden pt-1 pb-6 select-none`}
          onPointerDown={() => {
            swallowClick.current = primary === 'reveal'
            startHold()
          }}
          onPointerUp={cancelHold}
          onPointerLeave={cancelHold}
          onPointerCancel={cancelHold}
          onKeyDown={onPrimaryKeyDown}
          onKeyUp={onPrimaryKeyUp}
          onBlur={cancelHold}
          onClick={(e) => {
            // Basılı tutma bittiğinde gelen tıklama, aynı yerdeki yeni eylemi çalıştırmasın.
            if (swallowClick.current && e.detail > 0) {
              swallowClick.current = false
              return
            }
            activatePrimary()
          }}
        >
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 bg-ink/40"
            style={{ width: holding ? '100%' : '0%', transition: holding ? `width ${String(HOLD_MS)}ms linear` : 'none' }}
          />
          <span className="relative text-lg leading-tight font-extrabold">{primaryLabel}</span>
        </button>
        {/* Düğmenin dışında: erişilebilir ad yalnız eylemdir, ipucu açıklamadır (axe label-content-name-mismatch). */}
        <span
          id="primary-hint"
          className={`pointer-events-none absolute inset-x-0 bottom-2 px-3 text-center text-sm leading-tight font-semibold text-on-accent transition-[translate] duration-(--dur-fast) ease-(--ease-out) peer-enabled:peer-active:translate-x-0.5 peer-enabled:peer-active:translate-y-0.5 peer-disabled:opacity-50 ${hintWarn ? 'underline decoration-2 underline-offset-2' : ''}`}
        >
          {hint}
        </span>
      </div>
      {confirming !== null && (
        <ConfirmDialog
          {...confirmTexts[confirming]}
          onClose={() => {
            setConfirming(null)
          }}
          onYes={() => {
            if (!busy && connected) fire(confirming)
          }}
        />
      )}
    </section>
  )
}

/** Kalan süre ve üst kenardaki süre çizgisi ayrı yapraktır: 250 ms'lik geri sayım yalnız bunu yeniden çizer. */
function TimeLeft({ state, receivedAt }: { state: HostState; receivedAt: number }): JSX.Element | null {
  const { t } = useTranslation('host')
  const session = state.session
  const answering = session?.status === 'answering'
  const remaining = session?.remaining_ms ?? null
  const ticking = useCountdown(answering ? remaining : null, receivedAt)
  const ms = answering ? ticking : remaining
  if (ms === null) return null
  const totalMs = ((state.question?.time_limit_sec ?? 0) + (state.question?.extension_seconds_used ?? 0)) * 1000
  const low = answering && ms <= 5000
  return (
    <>
      <span
        aria-hidden="true"
        className={`absolute top-0 left-0 h-[5px] ${low ? 'bg-warn' : 'bg-ink'}`}
        style={{ width: `${String(totalMs > 0 ? Math.min(100, Math.max(0, (ms / totalMs) * 100)) : 0)}%` }}
      />
      <span role="timer" aria-label={t('status.time_left')} className={`font-mono text-xl leading-tight font-semibold lg:text-2xl ${low ? 'text-warn' : ''}`}>
        {formatClock(ms)}
      </span>
    </>
  )
}
