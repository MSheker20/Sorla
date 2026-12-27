import { useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon } from '@/components/Icon'

import { ToastContext, type Notify, type ToastAction } from './toastContext'

const TOAST_MS = 5000
const ACTION_MS = 10_000

interface ToastItem {
  id: number
  message: string
  action: ToastAction | undefined
}

/**
 * Kısa süreli, erişilebilir bildirimler (role=status, aria-live=polite). Tek canlı bölge her zaman bağlıdır;
 * iletiler içine eklenir.
 */
export function ToastProvider({ children }: { children: ReactNode }): JSX.Element {
  const [items, setItems] = useState<ToastItem[]>([])
  const seq = useRef(0)
  const dismiss = useCallback((id: number): void => {
    setItems((list) => list.filter((x) => x.id !== id))
  }, [])
  const notify = useCallback<Notify>((message, action) => {
    seq.current += 1
    const id = seq.current
    setItems((list) => [...list.slice(-2), { id, message, action }])
  }, [])

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        // Editörün paneli açıkken üste çıkar: 10 sn duran bildirim panelin alt satırını örtmesin.
        className="pointer-events-none fixed inset-x-4 bottom-[calc(--spacing(20.5)+var(--safe-b))] z-(--z-toast) flex flex-col items-center gap-2 [:root:has([data-tool-panel])_&]:top-4 [:root:has([data-tool-panel])_&]:bottom-auto"
      >
        {items.map((item) => (
          <Toast key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

/** Süre, fare ya da klavye odağı üstündeyken durur; ayrılınca kaldığı yerden sürer. */
function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const { id, message, action } = item
  const left = useRef(action === undefined ? TOAST_MS : ACTION_MS)
  const [over, setOver] = useState(false)
  const [focused, setFocused] = useState(false)
  const held = over || focused
  useEffect(() => {
    if (held) return undefined
    const from = Date.now()
    const timer = setTimeout(() => {
      onDismiss(id)
    }, left.current)
    return () => {
      clearTimeout(timer)
      left.current -= Date.now() - from
    }
  }, [held, id, onDismiss])

  return (
    <div
      className="pointer-events-auto flex max-w-full items-center gap-3 rounded-[1.5rem] bg-ink py-1.5 pr-2 pl-5 text-sm font-semibold text-paper"
      onMouseEnter={() => {
        setOver(true)
      }}
      onMouseLeave={() => {
        setOver(false)
      }}
      onFocus={() => {
        setFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
      }}
    >
      <p className="min-w-0 py-1.5">{message}</p>
      {action !== undefined && (
        <button
          type="button"
          className="inline-flex min-h-9.5 shrink-0 items-center gap-1.5 rounded-pill bg-paper px-3.5 font-bold text-ink hover:brightness-90"
          onClick={() => {
            onDismiss(id)
            action.run()
          }}
        >
          <Icon name="arrow-back-up" className="size-4.5" />
          {action.label}
        </button>
      )}
      <button
        type="button"
        className="grid size-9.5 shrink-0 place-items-center rounded-pill hover:bg-paper/15"
        aria-label={t('toast.dismiss')}
        onClick={() => {
          onDismiss(id)
        }}
      >
        <Icon name="x" className="size-4.5" />
      </button>
    </div>
  )
}
