import { useLayoutEffect, useRef, type RefObject } from 'react'

/** Puan tablosu giriş animasyonu (`d-enter`, 420 ms) bitince sıra hareketi başlar (DESIGN §6). */
export const FLIP_ENTRY_DELAY_MS = 450
/** Sıra hareketi süresi; puan sayacı da aynı pencerede akar. */
export const FLIP_MS = 820

/** Eğri tek kaynaktan, index.css tokenından okunur (linear() desteği orada ayrılır). */
function easeToken(name: '--ease-spring' | '--ease-in-out'): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || 'ease-out'
}

/** Web Animations yoksa (jsdom, eski tarayıcı) hareket hiç kurulmaz; öğeler doğrudan son halinde çizilir. */
export function canAnimate(): boolean {
  return typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function'
}

interface Point {
  x: number
  y: number
}

/**
 * Sıra değişiminde `[data-flip]` çocukları eski yerinden yenisine kayar (yalnız transform; DESIGN §6).
 * `orderKey` değişince çalışır. İlk çizimde `initialOrder` verilirse (soru öncesi sıra, anahtar listesi)
 * satırlar o sıradaki yuvalarından başlar: scoreboard her girişte yeniden kurulduğu için sıra değişimi buradan görünür.
 * Yükselen satır yolda hafifçe kalkar ve öne geçer. Azaltılmış harekette ya da `animate` yoksa anında dizilir.
 */
export function useFlip(
  container: RefObject<HTMLElement | null>,
  orderKey: string,
  enabled: boolean,
  initialOrder: readonly string[] | null = null,
): void {
  const previous = useRef(new Map<string, Point>())
  // Yalnız ilk çizimde okunur; sonraki render'larda değişmesi efekti yeniden çalıştırmaz.
  const initial = useRef(initialOrder)

  useLayoutEffect(() => {
    const root = container.current
    if (root === null) return
    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-flip]'))
    const next = new Map<string, Point>()
    for (const el of items) {
      const key = el.dataset.flip
      if (key === undefined) continue
      const r = el.getBoundingClientRect()
      next.set(key, { x: r.left, y: r.top })
    }

    let from = previous.current
    let delay = 0
    if (from.size === 0 && initial.current !== null) {
      // DOM sırası yeni sıradır; soru öncesi i. grup, yeni sıradaki i. yuvadan başlar.
      const slots = items.map((el) => next.get(el.dataset.flip ?? ''))
      from = new Map()
      initial.current.forEach((id, i) => {
        const slot = slots[i]
        if (slot !== undefined) from.set(id, slot)
      })
      delay = FLIP_ENTRY_DELAY_MS
    }
    initial.current = null

    if (enabled && canAnimate()) {
      const spring = easeToken('--ease-spring')
      const inOut = easeToken('--ease-in-out')
      for (const el of items) {
        const key = el.dataset.flip ?? ''
        const was = from.get(key)
        const now = next.get(key)
        if (was === undefined || now === undefined) continue
        const dx = was.x - now.x
        const dy = was.y - now.y
        if (dx === 0 && dy === 0) continue
        const start = `translate(${String(dx)}px, ${String(dy)}px)`
        const rising = dy > 0 || (dy === 0 && dx > 0)
        if (rising) el.style.zIndex = '1'
        const animation = el.animate(
          rising
            ? [{ transform: start }, { transform: 'translate(0, -0.3rem) scale(1.03)', offset: 0.7 }, { transform: 'none' }]
            : [{ transform: start }, { transform: 'none' }],
          { duration: FLIP_MS, delay, easing: rising ? spring : inOut, fill: 'backwards' },
        )
        if (rising)
          animation.onfinish = () => {
            el.style.removeProperty('z-index')
          }
      }
    }
    previous.current = next
  }, [container, orderKey, enabled])
}
