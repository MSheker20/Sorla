import { useLayoutEffect, useRef, type RefObject } from 'react'

/**
 * Sıra değişiminde `[data-flip]` çocukları eski yerinden yenisine kayar (yalnız transform; DESIGN §6).
 * `orderKey` değişince çalışır. Azaltılmış harekette ya da `animate` yoksa anında dizilir.
 */
export function useFlip(container: RefObject<HTMLElement | null>, orderKey: string, enabled: boolean): void {
  const previous = useRef(new Map<string, number>())

  useLayoutEffect(() => {
    const root = container.current
    if (root === null) return
    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-flip]'))
    const next = new Map<string, number>()
    for (const el of items) {
      const key = el.dataset.flip
      if (key === undefined) continue
      const top = el.getBoundingClientRect().top
      next.set(key, top)
      const was = previous.current.get(key)
      if (enabled && was !== undefined && was !== top && typeof el.animate === 'function') {
        el.animate(
          [{ transform: `translateY(${String(was - top)}px)` }, { transform: 'translateY(0)' }],
          { duration: 700, easing: 'cubic-bezier(0.6, 0, 0.2, 1)' },
        )
      }
    }
    previous.current = next
  }, [container, orderKey, enabled])
}
