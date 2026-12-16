import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { DevicesDialog, RemoveTeamDialog, StageTeamsDialog, WithdrawDialog } from './TeamDialogs'
import { btnSecondary } from './ui'

const ITEMS = ['stage_teams', 'withdraw', 'devices', 'remove_team'] as const
type Item = (typeof ITEMS)[number]

interface ActionsMenuProps {
  state: HostState
  locales: readonly string[]
  connected: boolean
  disabled: boolean
}

/** "Eylemler ▾": hazır grup modunda etap grubu düzenleme, grup çekme ve çıkarma (DESIGN §5.2). ARIA menü düğmesi kalıbı. */
export function ActionsMenu({ state, locales, connected, disabled }: ActionsMenuProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const uid = useId()
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<Item | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const items = useRef<(HTMLButtonElement | null)[]>([])
  const focusAt = useRef(0)

  useEffect(() => {
    if (open) items.current[focusAt.current]?.focus()
  }, [open])

  if (state.game.join_mode !== 'teams' || state.session === null) return null

  const close = (): void => {
    setOpen(false)
    trigger.current?.focus()
  }
  const openAt = (i: number): void => {
    focusAt.current = i
    setOpen(true)
  }
  const onTriggerKey = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      openAt(0)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      openAt(ITEMS.length - 1)
    }
  }
  const onMenuKey = (e: KeyboardEvent): void => {
    const cur = items.current.findIndex((el) => el === document.activeElement)
    const move = (i: number): void => {
      e.preventDefault()
      items.current[(i + ITEMS.length) % ITEMS.length]?.focus()
    }
    if (e.key === 'ArrowDown') move(cur + 1)
    else if (e.key === 'ArrowUp') move(cur - 1)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(ITEMS.length - 1)
    else if (e.key === 'Escape') {
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab') setOpen(false)
  }
  const choose = (item: Item): void => {
    // Odak önce düğmeye döner; Dialog kapanınca odağı oraya geri verir.
    close()
    setDialog(item)
  }
  const closeDialog = (): void => {
    setDialog(null)
  }

  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={btnSecondary}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={`${uid}-menu`}
        disabled={disabled || !connected}
        onClick={() => {
          if (open) setOpen(false)
          else openAt(0)
        }}
        onKeyDown={onTriggerKey}
      >
        {t('actions.label')} ▾
      </button>
      {open && (
        <div
          id={`${uid}-menu`}
          role="menu"
          aria-label={t('actions.label')}
          className="absolute left-0 top-full z-(--z-overlay) mt-1 flex min-w-56 flex-col rounded-2 border-(length:--bw-2) border-ink bg-paper p-1 shadow-(--shadow-stamp)"
          onKeyDown={onMenuKey}
        >
          {ITEMS.map((item, i) => (
            <button
              key={item}
              ref={(el) => {
                items.current[i] = el
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="min-h-[2.75rem] rounded-1 px-3 text-left text-sm font-semibold hover:bg-paper-2 focus:bg-paper-2"
              onClick={() => {
                choose(item)
              }}
            >
              {t(`actions.${item}`)}
            </button>
          ))}
        </div>
      )}
      {dialog === 'stage_teams' && <StageTeamsDialog state={state} locales={locales} onClose={closeDialog} />}
      {dialog === 'withdraw' && <WithdrawDialog state={state} locales={locales} onClose={closeDialog} />}
      {dialog === 'devices' && <DevicesDialog state={state} locales={locales} onClose={closeDialog} />}
      {dialog === 'remove_team' && <RemoveTeamDialog state={state} locales={locales} onClose={closeDialog} />}
    </div>
  )
}
