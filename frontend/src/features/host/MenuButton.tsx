import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from 'react'

import { kbdCls } from './ui'

export interface MenuItem {
  id: string
  label: string
  /** Kısayol harfi; yalnız gösterim. */
  shortcut?: string
  onSelect: () => void
}

interface MenuButtonProps {
  label: string
  children: ReactNode
  className: string
  items: readonly MenuItem[]
  disabled: boolean
  /** Menünün düğmeye göre yeri (Tailwind sınıfları). */
  placement: string
}

/** ARIA menü düğmesi: oklar, Home/End, Esc; kapanınca odak düğmeye döner. */
export function MenuButton({ label, children, className, items, disabled, placement }: MenuButtonProps): JSX.Element {
  const uid = useId()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const focusAt = useRef(0)

  useEffect(() => {
    if (open) refs.current[focusAt.current]?.focus()
  }, [open])

  const close = (): void => {
    setOpen(false)
    trigger.current?.focus()
  }
  const openAt = (i: number): void => {
    focusAt.current = i
    setOpen(true)
  }
  const onTriggerKey = (e: KeyboardEvent): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    e.stopPropagation()
    openAt(e.key === 'ArrowDown' ? 0 : items.length - 1)
  }
  const onMenuKey = (e: KeyboardEvent): void => {
    const cur = refs.current.findIndex((el) => el === document.activeElement)
    const move = (i: number): void => {
      e.preventDefault()
      refs.current[(i + items.length) % items.length]?.focus()
    }
    if (e.key === 'ArrowDown') move(cur + 1)
    else if (e.key === 'ArrowUp') move(cur - 1)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(items.length - 1)
    else if (e.key === 'Escape') {
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab') setOpen(false)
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
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${uid}-menu` : undefined}
        disabled={disabled}
        onClick={() => {
          if (open) setOpen(false)
          else openAt(0)
        }}
        onKeyDown={onTriggerKey}
      >
        {children}
      </button>
      {open && (
        <div
          id={`${uid}-menu`}
          role="menu"
          aria-label={label}
          className={`absolute z-(--z-overlay) flex min-w-64 flex-col rounded-2 border-(length:--bw-2) border-ink bg-paper p-1 shadow-(--shadow-stamp) ${placement}`}
          onKeyDown={onMenuKey}
        >
          {items.map((item, i) => (
            <button
              key={item.id}
              ref={(el) => {
                refs.current[i] = el
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="flex min-h-11 items-center justify-between gap-3 rounded-1 px-3 text-left text-md font-semibold hover:bg-paper-2 focus:bg-paper-2"
              onClick={() => {
                // Odak önce düğmeye döner; açılan diyalog kapanınca odağı oraya geri verir.
                close()
                item.onSelect()
              }}
            >
              {item.label}
              {item.shortcut !== undefined && (
                <kbd aria-hidden="true" className={kbdCls}>
                  {item.shortcut}
                </kbd>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
