import { useEffect, useId, useRef, useState, type JSX, type ReactNode } from 'react'

import type { Theme } from '@/api/types'
import '@/features/display/display.css'
import { buildThemeCss, parseThemeColors, themeMode } from '@/lib/theme'
import { useThemeStyle } from '@/themes'
import { OptionStyleContext } from '@/themes/optionShapes'
import { StyleBackdrop } from '@/themes/StyleBackdrop'

const W = 1920
const H = 1080

interface Props {
  theme: Theme | undefined
  /** Küçük kartlar: hareket oynamaz, son hal çizilir. */
  still?: boolean
  className?: string
  /** Kutunun içeriği projeksiyonda kesiliyorsa haber verir. */
  onClipped?: (clipped: boolean) => void
  children: ReactNode
}

/** Gerçek display bileşenlerini 1920×1080'de çizip kaba sığdırır; tema ve stil yalnız bu kutuya uygulanır. */
export function DisplayFrame({ theme, still = false, className = '', onClipped, children }: Props): JSX.Element {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  const style = useThemeStyle(theme?.style)
  const colors = parseThemeColors(theme?.colors)

  useEffect(() => {
    const el = box.current
    if (el === null || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => {
      if (e !== undefined) setScale(e.contentRect.width / W)
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
    }
  }, [])

  useEffect(() => {
    const el = box.current
    if (el === null || onClipped === undefined) return
    // FitToHeight en küçük ölçekte bile sığdıramazsa `data-clipped` yazar.
    const check = (): void => {
      onClipped(el.querySelector('[data-clipped]') !== null)
    }
    check()
    const mo = new MutationObserver(check)
    mo.observe(el, { attributes: true, attributeFilter: ['data-clipped'], subtree: true, childList: true })
    return () => {
      mo.disconnect()
    }
  }, [onClipped])

  return (
    <div ref={box} className={`relative aspect-video w-full overflow-hidden ${className}`}>
      <style>{buildThemeCss(theme, `[data-frame="${id}"]`)}</style>
      {/* Kopya içerik: odak ve ekran okuyucu formda kalır. */}
      <div
        data-display-preview=""
        data-frame={id}
        data-style={style}
        data-opts={theme?.style}
        data-still={still ? '' : undefined}
        // Sabit anlamsal renkler (doğru, uyarı, şık) temanın açık/koyu haline göre bu kutuda yeniden hesaplanır.
        data-theme={colors === null ? 'paper' : themeMode(colors.background)}
        inert
        aria-hidden="true"
        className="absolute top-0 left-0 isolate flex flex-col gap-6 overflow-hidden bg-paper px-(--safe-x) py-(--safe-y) font-sans text-ink [--d-opt-row:12.5rem]"
        style={{ width: W, height: H, transform: `scale(${String(scale)})`, transformOrigin: '0 0', visibility: scale === 0 ? 'hidden' : undefined }}
      >
        <StyleBackdrop style={style} still={still} />
        <OptionStyleContext value={theme?.style}>{children}</OptionStyleContext>
      </div>
    </div>
  )
}
