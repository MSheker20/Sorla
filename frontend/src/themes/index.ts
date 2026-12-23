import { lazy, useEffect, useSyncExternalStore, type ComponentType, type LazyExoticComponent } from 'react'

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

const loaded = new Set<ThemeStyle>(['stamp'])
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

async function loadStyle(style: ThemeStyle): Promise<void> {
  try {
    await PACKS[style]?.css()
    loaded.add(style)
    listeners.forEach((l) => {
      l()
    })
  } catch {
    // Paket inemezse `stamp` kalır; sonraki istek yeniden dener.
  }
}

/** Bütün stil paketlerini (CSS + arka plan) önceden indirir: oyun ortasında tema değişince ekran arada `stamp`e düşmesin. */
export function preloadStyles(): void {
  for (const style of THEME_STYLES) {
    void loadStyle(style)
    PACKS[style]?.backdrop?.().catch(() => undefined)
  }
}

/** İstenen stilin paketini indirir; hazır olana dek `stamp` döner (inmiş pakette beklemez). */
export function useThemeStyle(style: unknown): ThemeStyle {
  const wanted = isThemeStyle(style) ? style : 'stamp'
  // Çizim ile effect arasında inen paket de görülür (sayfa geçişinde effect'ler gecikir).
  const ready = useSyncExternalStore(subscribe, () => loaded.has(wanted))
  useEffect(() => {
    if (!ready) void loadStyle(wanted)
  }, [wanted, ready])
  return ready ? wanted : 'stamp'
}
