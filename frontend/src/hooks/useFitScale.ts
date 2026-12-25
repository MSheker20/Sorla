import { useEffect, useState, type RefObject } from 'react'

/** Kutunun genişliğine sığdırmak için `width` px'lik içeriğin ölçeği; ölçülene dek 0. */
export function useFitScale(box: RefObject<HTMLElement | null>, width: number): number {
  const [scale, setScale] = useState(0)
  useEffect(() => {
    const el = box.current
    if (el === null || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => {
      if (e !== undefined) setScale(e.contentRect.width / width)
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
    }
  }, [box, width])
  return scale
}
