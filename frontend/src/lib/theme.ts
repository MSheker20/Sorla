import { useEffect, useLayoutEffect } from 'react'

import type { Theme } from '@/api/types'
import { isThemeStyle, preloadStyles, useThemeStyle, type ThemeStyle } from '@/themes'

import { isPresetFont, PRESET_FONT_KEYS, PRESET_FONTS } from './fonts'

/**
 * Özel tema uygulayıcısı (DESIGN §4.2). Sunucu yalnızca doğrular; token yazımı istemcidedir.
 * Güvenlik: CSS'e yalnızca bu dosyadaki allowlist'ten geçen değerler yazılır
 * (bilinen anahtar, `#RRGGBB`, bilinen yazı tipi anahtarı, aynı kökenli yol); serbest metin asla.
 */

const STYLE_ID = 'theme-overrides'
const HEX = /^#[0-9a-fA-F]{6}$/
/** Yalnızca yol/sorgu güvenli karakterleri; tırnak, parantez, boşluk, ters eğik çizgi yok. */
const SAFE_URL_PATH = /^\/[A-Za-z0-9._~\-/%]*(\?[A-Za-z0-9._~\-=&%]*)?$/

/** Tema anahtarı → CSS değişkeni (DESIGN §4.2). */
export const THEME_COLOR_TOKENS = {
  background: '--c-paper',
  surface: '--c-paper-2',
  text: '--c-ink',
  primary: '--c-accent',
  on_primary: '--c-on-accent',
  accent: '--c-accent-2',
} as const

export type ColorKey = keyof typeof THEME_COLOR_TOKENS
export const COLOR_KEYS = Object.keys(THEME_COLOR_TOKENS) as ColorKey[]

/** `font_family` allowlist'i: anahtar → `--f-sans` değeri (null = yerleşik ikili, değişken yazılmaz). */
const SYSTEM_UI_STACK = 'system-ui, sans-serif'
const CUSTOM_FAMILY = 'Sorla Custom'
const FONT_KEYS = ['system', 'system_ui', 'custom', ...PRESET_FONT_KEYS] as const

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value)
}

/** Yalnızca altı bilinen anahtarın tümü geçerli `#RRGGBB` ise döner (kısmi tema tutarsız kontrast üretir). */
export function parseThemeColors(colors: unknown): Record<ColorKey, string> | null {
  if (typeof colors !== 'object' || colors === null) return null
  const src = colors as Record<string, unknown>
  const out: Partial<Record<ColorKey, string>> = {}
  for (const key of COLOR_KEYS) {
    const v = src[key]
    if (!isHexColor(v)) return null
    out[key] = v.toLowerCase()
  }
  return out as Record<ColorKey, string>
}

function channel(v: number): number {
  const c = v / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** WCAG 2.x göreli parlaklık (0..1). */
export function relativeLuminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}

/** DESIGN §4.2: zemin parlaklığı ≥ 0.4 ise `paper` (açık), değilse `ink` (koyu). */
export function themeMode(background: string): 'paper' | 'ink' {
  return relativeLuminance(background) >= 0.4 ? 'paper' : 'ink'
}

/**
 * Aynı kökenli, güvenli karakterli bir varlık URL'sini döner; aksi hâlde null.
 * `/uploads/...` gibi göreli yollar ve aynı origin'e işaret eden mutlak URL'ler kabul edilir.
 */
export function safeAssetUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw === '' || raw.length > 512) return null
  let path = raw
  if (!raw.startsWith('/')) {
    let u: URL
    try {
      u = new URL(raw)
    } catch {
      return null
    }
    if (u.origin !== window.location.origin) return null
    path = `${u.pathname}${u.search}`
  }
  // `%2e%2e` gibi kodlanmış gezinme tarayıcıda `..` olarak çözülür: kodlanmış nokta/eğik çizgi/ters eğik çizgi reddedilir.
  if (path.startsWith('//') || path.includes('..') || /%(2e|2f|5c)/i.test(path)) return null
  return SAFE_URL_PATH.test(path) ? path : null
}

/** Temanın doğrulanmış arka plan görseli URL'si (yoksa null); yalnız display lobi ve finalinde kullanılır. */
export function themeBackgroundUrl(theme: Theme | null | undefined): string | null {
  return safeAssetUrl(theme?.assets.background_image)
}

/** Temanın doğrulanmış logo URL'si (yoksa null). */
export function themeLogoUrl(theme: Theme | null | undefined): string | null {
  return safeAssetUrl(theme?.assets.logo)
}

/** Temanın yazı tipi: gereken `@font-face` kuralları ve aile (null = yerleşik). */
export function fontCss(theme: Theme): { faces: string; sans: string | null } {
  const key = (FONT_KEYS as readonly string[]).includes(theme.font_family) ? theme.font_family : 'system'
  if (key === 'system_ui') return { faces: '', sans: SYSTEM_UI_STACK }
  if (isPresetFont(key)) return { faces: '', sans: PRESET_FONTS[key] }
  if (key === 'custom') {
    const regular = safeAssetUrl(theme.assets.font_regular)
    if (regular === null) return { faces: '', sans: null }
    const bold = safeAssetUrl(theme.assets.font_bold)
    let faces = `@font-face{font-family:'${CUSTOM_FAMILY}';font-weight:400;font-display:block;src:url('${regular}');}`
    faces += `@font-face{font-family:'${CUSTOM_FAMILY}';font-weight:700;font-display:block;src:url('${bold ?? regular}');}`
    return { faces, sans: `'${CUSTOM_FAMILY}', ${SYSTEM_UI_STACK}` }
  }
  return { faces: '', sans: null }
}

/** Tema için üretilen CSS; geçerli bir şey yoksa boş dize. Saf fonksiyon (test edilebilir). */
export function buildThemeCss(theme: Theme | null | undefined, selector = ':root'): string {
  if (!theme) return ''
  const decls: string[] = []
  const colors = parseThemeColors(theme.colors)
  if (colors !== null) {
    for (const key of COLOR_KEYS) decls.push(`${THEME_COLOR_TOKENS[key]}:${colors[key]}`)
    decls.push('--c-ink-muted:color-mix(in oklab, var(--c-ink) 70%, var(--c-paper))')
    decls.push('--c-line:color-mix(in oklab, var(--c-ink) 25%, var(--c-paper))')
    const light = themeMode(colors.background) === 'paper'
    decls.push(`color-scheme:${light ? 'light' : 'dark'}`)
    // Derleme (Lightning CSS) light-dark()'ı bu iki değişkenle çoklar; yazılmazsa koyu temada doğru/uyarı/şık renkleri açık set kalır.
    decls.push(`--lightningcss-light:${light ? 'initial' : ' '}`, `--lightningcss-dark:${light ? ' ' : 'initial'}`)
  }
  const font = fontCss(theme)
  if (font.sans !== null) decls.push(`--f-sans:${font.sans}`)
  if (decls.length === 0) return ''
  return `${font.faces}${selector}{${decls.join(';')}}`
}

/**
 * `<style id="theme-overrides">` yazar (DESIGN §4.2). Katmansız olduğundan `@layer tokens` değerlerini ezer.
 * `color-scheme` doğrudan yazılır: `data-theme` özniteliğine dokunulmaz (ekran kromu onu yönetir),
 * `light-dark()` sabit anlamsal renkleri yine doğru çözülür.
 */
export function applyTheme(theme: Theme | null | undefined): void {
  const css = buildThemeCss(theme)
  if (css === '') {
    clearTheme()
    return
  }
  let el = document.getElementById(STYLE_ID)
  if (el === null) {
    el = document.createElement('style')
    el.id = STYLE_ID
    document.head.appendChild(el)
  }
  if (el.textContent !== css) el.textContent = css
}

export function clearTheme(): void {
  document.getElementById(STYLE_ID)?.remove()
}

/** Bileşen yaşadığı sürece temayı ve stilini uygular; tema değişince yeniler, sökülünce temizler. Etkin stili döner.
 * Layout effect: bekleme ekranından soruya geçişin ilk karesi temasız çizilmesin. */
export function useThemeOverride(theme: Theme | null | undefined): ThemeStyle {
  useLayoutEffect(() => {
    applyTheme(theme)
    return clearTheme
  }, [theme])
  // Tema soru soru değişebilir (PC §3.8).
  useEffect(preloadStyles, [])
  // Şık şekli ve rengi pakete bağlı değildir: paketi inmeyen telefon da ekranla aynı şıkkı gösterir.
  const opts = isThemeStyle(theme?.style) ? theme.style : 'stamp'
  useLayoutEffect(() => {
    if (opts === 'stamp') return
    document.documentElement.dataset.opts = opts
    return () => {
      delete document.documentElement.dataset.opts
    }
  }, [opts])
  const style = useThemeStyle(theme?.style)
  useLayoutEffect(() => {
    if (style === 'stamp') return
    document.documentElement.dataset.style = style
    return () => {
      delete document.documentElement.dataset.style
    }
  }, [style])
  return style
}
