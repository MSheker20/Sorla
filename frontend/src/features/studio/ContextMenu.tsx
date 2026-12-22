import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon, type IconName } from '@/components/Icon'

import { ContextMenuContext, keepsNativeMenu, type MenuItem, type OpenMenu } from './menuContext'

interface MenuState {
  x: number
  y: number
  label: string
  items: MenuItem[]
  head: { detail: string; tint?: string | undefined } | undefined
  opener: HTMLElement | null
}

const ITEM =
  'flex min-h-11 w-full items-center gap-3 rounded-1 px-3 text-left text-sm font-semibold hover:bg-hover focus-visible:bg-hover focus-visible:-outline-offset-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-40'

/** Stüdyo sağ tık menüsü (DESIGN §5.4); menüdeki her işlem sayfada düğme olarak da vardır. */
export function ContextMenuProvider({ children }: { children: ReactNode }): JSX.Element {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const open = useCallback<OpenMenu>((e, label, items, head) => {
    if (e.defaultPrevented || keepsNativeMenu(e)) return
    e.preventDefault()
    const target = e.target as Element
    // Klavyeyle açılışta imleç konumu yoktur: menü odaktaki öğenin altında çıkar.
    const r = e.clientX === 0 && e.clientY === 0 ? target.getBoundingClientRect() : null
    setMenu({
      x: r?.left ?? e.clientX,
      y: r?.bottom ?? e.clientY,
      label,
      items,
      head,
      opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    })
  }, [])
  const close = useCallback(() => {
    setMenu(null)
  }, [])
  return (
    <ContextMenuContext value={open}>
      {children}
      {menu !== null && <Menu key={`${String(menu.x)}:${String(menu.y)}:${menu.label}`} menu={menu} onClose={close} />}
    </ContextMenuContext>
  )
}

function Menu({ menu, onClose }: { menu: MenuState; onClose: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const ref = useRef<HTMLDivElement>(null)
  const [asking, setAsking] = useState<MenuItem | null>(null)

  // Görünür alanda kalır; her görünüm (liste/onay) ilk öğeye odaklanır. Onayda ilk öğe güvenli seçenektir.
  useLayoutEffect(() => {
    const el = ref.current
    if (el === null) return
    const r = el.getBoundingClientRect()
    el.style.left = `${String(Math.max(8, Math.min(menu.x, window.innerWidth - r.width - 8)))}px`
    el.style.top = `${String(Math.max(8, Math.min(menu.y, window.innerHeight - r.height - 8)))}px`
    el.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus()
  }, [menu, asking])

  useEffect(() => {
    const outside = (e: Event): void => {
      if (!(e.target instanceof Node) || ref.current?.contains(e.target) !== true) onClose()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('scroll', outside, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('blur', onClose)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('scroll', outside, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])

  const run = (item: MenuItem): void => {
    // Odak önce geri verilir: işlem kendi odağını (diyalog, düzenleyici) sonra kurar.
    menu.opener?.focus()
    onClose()
    item.onSelect()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      menu.opener?.focus()
      onClose()
      return
    }
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLElement)
    const n = items.length
    const to = e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (to < 0) return
    e.preventDefault()
    items[to]?.focus()
  }
  const entry = (icon: IconName, label: string, onClick: () => void, disabled = false, tone?: MenuItem['tone']): JSX.Element => (
    <button
      key={label}
      type="button"
      role="menuitem"
      tabIndex={-1}
      aria-disabled={disabled || undefined}
      className={`${ITEM} ${tone === 'danger' ? 'text-bad' : ''}`}
      onClick={() => {
        if (!disabled) onClick()
      }}
    >
      <Icon name={icon} className={`size-[1.25rem] ${tone === 'main' ? 'text-accent' : ''}`} />
      {label}
    </button>
  )

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={asking?.confirm?.message ?? menu.label}
      className="fixed z-(--z-overlay) flex w-66 flex-col rounded-2 border-(length:--bw-2) border-edge card-fade p-1.5 text-ink shadow-(--shadow-stamp)"
      style={{ left: menu.x, top: menu.y, ...(menu.head?.tint === undefined ? {} : { '--tint': menu.head.tint }) }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {asking?.confirm === undefined ? (
        <>
          {menu.head !== undefined && (
            <p role="presentation" className="mb-1 border-b-(length:--bw-1) border-line px-3 pt-1 pb-2 text-sm">
              <b className="block truncate text-md">{menu.label}</b>
              <span className="block truncate text-ink-muted">{menu.head.detail}</span>
            </p>
          )}
          {menu.items.map((item) => (
            <Fragment key={item.label}>
              {item.group === true && <hr className="my-1 border-t-(length:--bw-1) border-line" />}
              {entry(
                item.icon,
                item.label,
                () => {
                  if (item.confirm !== undefined) setAsking(item)
                  else run(item)
                },
                item.disabled,
                item.tone,
              )}
            </Fragment>
          ))}
        </>
      ) : (
        <>
          <p className="px-3 py-2 text-sm text-ink-muted">{asking.confirm.message}</p>
          {entry('arrow-left', t('common.cancel'), () => {
            menu.opener?.focus()
            onClose()
          })}
          {entry(
            'trash',
            asking.confirm.yes,
            () => {
              run(asking)
            },
            false,
            'danger',
          )}
        </>
      )}
    </div>
  )
}
