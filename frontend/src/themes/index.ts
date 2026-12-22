import { lazy, useEffect, useState, type ComponentType, type LazyExoticComponent } from 'react'

/**
 * Tema stili motoru (DESIGN §4.1a). Stil paketi = `themes/<stil>/` klasörü: `style.css` (`[data-style='<stil>']` altında
 * token ve hareket ezmeleri) ve isteğe bağlı `Backdrop.tsx` (yalnız display). Paket seçilince iner; inene dek ya da
 * inemezse Sorla'nın kendi görünümü (`stamp`) kalır. Listede olmayan stil hiç yüklenmez.
 */
export type ThemeStyle = 'stamp' | 'minimal' | 'chalk' | 'cyberpunk' | 'arcade' | 'studio' | 'space'
/** Paketi hazır, seçilebilen stiller; stüdyodaki sıra budur. */
export const THEME_STYLES: readonly ThemeStyle[] = ['stamp', 'minimal', 'chalk', 'cyberpunk', 'arcade', 'studio', 'space']

export interface BackdropProps {
  /** Kıpırdamaz: azaltılmış hareket, hafif mod ya da küçük önizleme. */
  still: boolean
}

interface StylePack {
  css: () => Promise<unknown>
  backdrop?: () => Promise<{ default: ComponentType<BackdropProps> }>
}

const PACKS: Partial<Record<ThemeStyle, StylePack>> = {
  minimal: { css: () => import('./minimal/style.css') },
  chalk: { css: () => import('./chalk/style.css'), backdrop: () => import('./chalk/Backdrop') },
  cyberpunk: { css: () => import('./cyberpunk/style.css'), backdrop: () => import('./cyberpunk/Backdrop') },
  arcade: { css: () => import('./arcade/style.css'), backdrop: () => import('./arcade/Backdrop') },
  studio: { css: () => import('./studio/style.css'), backdrop: () => import('./studio/Backdrop') },
  space: { css: () => import('./space/style.css'), backdrop: () => import('./space/Backdrop') },
}

export function isThemeStyle(value: unknown): value is ThemeStyle {
  return (THEME_STYLES as readonly unknown[]).includes(value)
}

const Nothing = (): null => null

/** Arka plan inemezse ekran düşmez, düz zemin kalır. */
export const BACKDROPS: Partial<Record<ThemeStyle, LazyExoticComponent<ComponentType<BackdropProps>>>> = Object.fromEntries(
  Object.entries(PACKS).flatMap(([style, { backdrop }]) =>
    backdrop === undefined ? [] : [[style, lazy(() => backdrop().catch(() => ({ default: Nothing })))]],
  ),
)

/** İstenen stilin paketini indirir; hazır olana dek `stamp` döner. */
export function useThemeStyle(style: unknown): ThemeStyle {
  const wanted = isThemeStyle(style) ? style : 'stamp'
  const [ready, setReady] = useState<ThemeStyle>('stamp')
  useEffect(() => {
    const pack = PACKS[wanted]
    if (pack === undefined) return
    let live = true
    pack.css().then(
      () => {
        if (live) setReady(wanted)
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [wanted])
  return ready === wanted ? wanted : 'stamp'
}
