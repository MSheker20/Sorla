import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { useLocation } from 'react-router'

interface Panel<T> {
  open: boolean
  toggle: () => void
  /** Kapatır ve odağı düğmeye döndürür. */
  close: () => void
  /** Düğmeyi ve paneli saran kutu: dışına basınca panel kapanır. */
  box: RefObject<T | null>
  trigger: RefObject<HTMLButtonElement | null>
}

/** Menüdeki açılır panel (Hesap, Bildirimler): dışına basınca ve Esc ile kapanır. */
export function usePanel<T extends HTMLElement>(): Panel<T> {
  const { pathname } = useLocation()
  const [openAt, setOpenAt] = useState<string | null>(null)
  // Panel açıldığı sayfaya bağlıdır: bağlantıyla başka sayfaya geçince kendiliğinden kapanır.
  const open = openAt === pathname
  const box = useRef<T>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const close = useCallback((): void => {
    setOpenAt(null)
    trigger.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return undefined
    const outside = (e: Event): void => {
      if (!(e.target instanceof Node) || box.current?.contains(e.target) !== true) setOpenAt(null)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close])

  return {
    open,
    toggle: () => {
      setOpenAt(open ? null : pathname)
    },
    close,
    box,
    trigger,
  }
}
