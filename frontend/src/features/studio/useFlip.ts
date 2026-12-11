import { useLayoutEffect, useRef, type RefObject } from 'react'

import { useReducedMotion } from '@/hooks/useReducedMotion'

/**
 * FLIP: `order` değişince `[data-flip]` çocukları eski yerlerinden yenisine kayar (Web Animations API).
 * `offsetTop` dönüşümden ve kaydırmadan etkilenmez; kap `relative` olmalı. Azaltılmış harekette animasyon yok.
 */
export function useFlip(listRef: RefObject<HTMLElement | null>, order: string): void {
  const reduced = useReducedMotion()
  const tops = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const list = listRef.current
    if (list === null) return
    const next = new Map<string, number>()
    for (const el of list.querySelectorAll<HTMLElement>('[data-flip]')) {
      const key = el.dataset.flip ?? ''
      const before = tops.current.get(key)
      next.set(key, el.offsetTop)
      const dy = before === undefined ? 0 : before - el.offsetTop
      if (dy !== 0 && !reduced && typeof el.animate === 'function') {
        el.animate([{ transform: `translateY(${String(dy)}px)` }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
      }
    }
    tops.current = next
  }, [listRef, order, reduced])
}
