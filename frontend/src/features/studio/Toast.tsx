import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ToastContext, type Notify } from './toastContext'

const TOAST_MS = 5000

interface ToastItem {
  id: number
  message: string
}

/**
 * Kısa süreli, erişilebilir bildirimler (role=status, aria-live=polite). Tek canlı bölge her zaman
 * bağlıdır; iletiler içine eklenir. Hareket yalnız `motion-safe` ile geçiş yapar (hareket azaltma saygısı).
 */
export function ToastProvider({ children }: { children: ReactNode }): JSX.Element {
  const { t } = useTranslation('studio')
  const [items, setItems] = useState<ToastItem[]>([])
  const seq = useRef(0)
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  const dismiss = useCallback((id: number): void => {
    const timer = timers.current.get(id)
    if (timer !== undefined) clearTimeout(timer)
    timers.current.delete(id)
    setItems((list) => list.filter((x) => x.id !== id))
  }, [])

  const notify = useCallback<Notify>(
    (message) => {
      seq.current += 1
      const id = seq.current
      setItems((list) => [...list.slice(-2), { id, message }])
      timers.current.set(
        id,
        setTimeout(() => {
          dismiss(id)
        }, TOAST_MS),
      )
    },
    [dismiss],
  )

  useEffect(() => {
    const map = timers.current
    return () => {
      map.forEach((timer) => {
        clearTimeout(timer)
      })
      map.clear()
    }
  }, [])

  const value = useMemo(() => notify, [notify])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-4 bottom-4 z-(--z-overlay) flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className="pointer-events-auto flex items-start gap-3 rounded-1 border-(length:--bw-1) border-ok bg-paper px-4 py-3 text-sm font-semibold text-ink motion-safe:transition-opacity motion-safe:duration-(--dur-fast)"
          >
            <p className="min-w-0 flex-1">{item.message}</p>
            <button
              type="button"
              className="min-h-6 min-w-6 rounded-1 text-ink-muted hover:text-ink"
              aria-label={t('toast.dismiss')}
              onClick={() => {
                dismiss(item.id)
              }}
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
