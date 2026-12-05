import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { HoldButton } from './HoldButton'
import {
  availableControls,
  canAddTime,
  canSetLocale,
  localeOptions,
  isInteractiveTarget,
  MAX_EXTENSION_SEC,
  SHORTCUT_ADD_SECONDS,
  shortcutFor,
  type ControlId,
  type ControlSpec,
} from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnPrimary, btnSecondary } from './ui'

/** Ekranda görünen kısayol ipucu: yalnız o an çalışanlar. */
function ShortcutHints({ state }: { state: HostState }): JSX.Element {
  const { t } = useTranslation('host')
  const items: { key: string; label: string }[] = []
  const space = shortcutFor(state, ' ')
  if (space !== null) items.push({ key: t('shortcuts.space'), label: t('shortcuts.space_desc') })
  if (shortcutFor(state, 'l') !== null) items.push({ key: 'L', label: t('shortcuts.lock') })
  if (shortcutFor(state, 'n') !== null) items.push({ key: 'N', label: t('shortcuts.next') })
  if (shortcutFor(state, 's') !== null) items.push({ key: 'S', label: t('shortcuts.scoreboard') })
  if (shortcutFor(state, 't') !== null) items.push({ key: 'T', label: t('shortcuts.add_time', { n: SHORTCUT_ADD_SECONDS }) })
  if (state.session !== null && canSetLocale(state.session.status) && localeOptions(state).length > 1) {
    items.push({ key: 'D', label: t('shortcuts.locale') })
  }
  items.push({ key: 'M', label: t('shortcuts.score') }, { key: 'Z', label: t('shortcuts.undo') })
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted max-lg:hidden" data-testid="shortcut-hints">
      <span className="font-semibold">{t('shortcuts.label')}:</span>
      {items.map((i) => (
        <span key={i.key}>
          <kbd className="rounded-1 border-(length:--bw-1) border-line px-1 font-mono">{i.key}</kbd> {i.label}
        </span>
      ))}
      <span>{t('shortcuts.none')}</span>
    </p>
  )
}

const ADD_TIME_STEPS = [10, 30, 60] as const
const REOPEN_SECONDS = 30

interface ControlBarProps {
  state: HostState
  runner: HostRunner
  connected: boolean
  /** `finalize` için gereken eşitlik kararı; null = karar gerekmiyor. */
  tieSelection: string[] | null
  tieSlots: number | null
}

/** Yalnızca geçerli duruma izinli geçiş düğmeleri (PC §4.3); diğerleri hiç çizilmez. */
export function ControlBar({ state, runner, connected, tieSelection, tieSlots }: ControlBarProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const [confirming, setConfirming] = useState<ControlId | null>(null)
  const session = state.session
  const busy = runner.pending !== null
  const offline = !connected
  const extension = state.question?.extension_seconds_used ?? 0

  const fire = (id: ControlId): void => {
    if (session === null) return
    setConfirming(null)
    const params: Record<string, unknown> = {}
    if (id === 'reopen') params.seconds = REOPEN_SECONDS
    if (id === 'finalize' && tieSlots !== null) params.tie_resolution = { advancing_team_ids: tieSelection ?? [] }
    void runner.runAction(session.id, id, session.version, params)
  }

  // Klavye kısayolları (DESIGN §5.2): odak input/button değilken; reveal/abort/skip/finalize kısayolsuz.
  const onKey = (e: KeyboardEvent): void => {
    if (session === null || busy || offline || confirming !== null) return
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isInteractiveTarget(e.target)) return
    const action = shortcutFor(state, e.key)
    if (action === null) return
    e.preventDefault()
    if (action.kind === 'control') fire(action.id)
    else if (extension + action.seconds <= MAX_EXTENSION_SEC) {
      void runner.runAction(session.id, 'add_time', session.version, { seconds: action.seconds })
    }
  }
  const onKeyRef = useRef(onKey)
  useEffect(() => {
    onKeyRef.current = onKey
  })
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      onKeyRef.current(e)
    }
    document.addEventListener('keydown', handler)
    return () => {
      document.removeEventListener('keydown', handler)
    }
  }, [])

  if (session === null) return null

  const tieIncomplete = tieSlots !== null && tieSelection?.length !== tieSlots
  const controls = availableControls(state).filter((c) => c.id !== 'abort')

  const reasonFor = (id: ControlId): string | undefined => {
    if (offline) return t('reasons.offline')
    if (id === 'finalize' && tieIncomplete) return t('reasons.tie_incomplete', { count: tieSlots })
    return undefined
  }

  const render = (c: ControlSpec): JSX.Element => {
    const reason = reasonFor(c.id)
    const disabled = busy || reason !== undefined
    // Telefonda birincil eylem tam genişlik, 64 px, en üstte (başparmak bölgesi).
    const cls = c.primary ? `${btnPrimary} max-lg:order-first max-lg:min-h-16 max-lg:w-full` : btnSecondary
    const label = t(`controls.${c.id}`)
    if (c.id === 'reveal') {
      return (
        <HoldButton
          key={c.id}
          label={label}
          hint={t('controls.hold_hint')}
          className={cls}
          disabled={disabled}
          title={reason}
          onComplete={() => {
            fire('reveal')
          }}
        />
      )
    }
    const needsConfirm = c.id === 'skip' || c.id === 'finalize'
    return (
      <button
        key={c.id}
        type="button"
        className={cls}
        disabled={disabled}
        title={reason}
        aria-busy={runner.pending?.startsWith(`${c.id}@`) === true}
        onClick={() => {
          if (needsConfirm) setConfirming(c.id)
          else fire(c.id)
        }}
      >
        {label}
      </button>
    )
  }

  const confirmId = confirming !== null && controls.some((c) => c.id === confirming) ? confirming : null

  return (
    <section aria-label={t('controls.label')} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">{controls.map(render)}</div>
      <ShortcutHints state={state} />
      {canAddTime(session.status) && (
        <div role="group" aria-label={t('controls.add_time')} className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink-muted">
            {t('controls.extension', { used: extension, max: MAX_EXTENSION_SEC })}
          </span>
          {ADD_TIME_STEPS.map((sec) => (
            <button
              key={sec}
              type="button"
              className={btnSecondary}
              disabled={busy || offline || extension + sec > MAX_EXTENSION_SEC}
              title={extension + sec > MAX_EXTENSION_SEC ? t('reasons.extension_limit') : reasonFor('close')}
              onClick={() => {
                void runner.runAction(session.id, 'add_time', session.version, { seconds: sec })
              }}
            >
              +{sec} {t('controls.seconds_short')}
            </button>
          ))}
        </div>
      )}
      {confirmId !== null && (
        <div role="alertdialog" aria-label={t(`confirm.${confirmId === 'skip' ? 'skip' : 'finalize'}_title`)} className="flex flex-wrap items-center gap-3 rounded-1 border-(length:--bw-1) border-warn p-3">
          <p className="min-w-0 flex-1 text-sm">{t(`confirm.${confirmId === 'skip' ? 'skip' : 'finalize'}_body`)}</p>
          <button
            type="button"
            className={btnPrimary}
            disabled={busy}
            autoFocus
            onClick={() => {
              fire(confirmId)
            }}
          >
            {t('confirm.yes')}
          </button>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              setConfirming(null)
            }}
          >
            {t('confirm.cancel')}
          </button>
        </div>
      )}
    </section>
  )
}
