import { useEffect, useLayoutEffect, useRef, type JSX, type ReactNode } from 'react'

/** Ölçek alt sınırı: bundan fazla küçültülmez (içerik yine de okunur kalsın diye). */
const MIN_SCALE = 0.7

interface FitToHeightProps {
  children: ReactNode
}

/**
 * İçerik kullanılabilir yükseklikten uzunsa tek düzgün ölçekle küçültür (taşma ve kırpma yerine).
 * Yalnız çok uzun soru + uzun şık gibi uç birleşimlerde devreye girer; normal içerikte ölçek 1'dir.
 * Ölçüm DOM'da yapılır (React durumu yok): her çizimde ve kapsayıcı boyu değişince yeniden hesaplanır.
 * Dikkat: `transform` sahibi olduğundan içindeki `position: fixed` öğeler bunun dışında çizilmelidir.
 */
export function FitToHeight({ children }: FitToHeightProps): JSX.Element {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)

  const fit = (): void => {
    const o = outer.current
    const i = inner.current
    if (o === null || i === null) return
    i.style.transform = ''
    i.style.width = ''
    const available = o.clientHeight
    const needed = i.scrollHeight
    if (available <= 0 || needed <= available) return
    i.style.transformOrigin = 'top left'
    const apply = (scale: number): number => {
      i.style.width = `${String(100 / scale)}%`
      i.style.transform = `scale(${String(scale)})`
      return i.offsetHeight * scale
    }
    // Ölçek büyüdükçe çizilen yükseklik artar (satır sarması kademelidir): sığan en büyük ölçeği ikili aramayla bul.
    let low = MIN_SCALE
    let high = 1
    for (let pass = 0; pass < 7; pass++) {
      const mid = (low + high) / 2
      if (apply(mid) <= available) low = mid
      else high = mid
    }
    apply(low)
  }

  // Her çizimden sonra (içerik değişmiş olabilir) yeniden sığdır.
  useLayoutEffect(fit)

  useEffect(() => {
    const o = outer.current
    if (o === null || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(fit)
    observer.observe(o)
    return () => {
      observer.disconnect()
    }
  }, [])

  return (
    <div ref={outer} className="relative min-h-0 flex-1 overflow-hidden">
      <div ref={inner}>{children}</div>
    </div>
  )
}
