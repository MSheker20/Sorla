import type { i18n } from 'i18next'

import type { StudioTheme, Theme } from '@/api/types'
import { THEME_STYLES, type ThemeStyle } from '@/themes'

import { studioText } from './errorText'
import { COLOR_KEYS, type RawColors } from './contrastLogic'
import { emptyThemeValues, previewTheme, themeValues, type ThemeFormValues } from './themeLogic'

/** Sorla temasının hazır renkleri (DESIGN §4.1): istemci verisidir. */
export interface SorlaColor {
  /** `studio:theme.color_name.<id>` çeviri anahtarı. */
  id: string
  colors: RawColors
}

/** Her biri S1–S3 ve K4–K6 eşiklerini geçer (themeCatalog.test.ts). İlki yerleşik görünümdür (Kâğıt). */
export const SORLA_COLORS: readonly [SorlaColor, ...SorlaColor[]] = [
  {
    id: 'paper',
    colors: { background: '#fbf7ee', surface: '#f1ebdc', text: '#1f1a14', primary: '#b8431a', on_primary: '#fbf7ee', accent: '#b8431a' },
  },
  {
    id: 'ink',
    colors: { background: '#14110d', surface: '#221d17', text: '#f3ecdc', primary: '#e0894f', on_primary: '#14110d', accent: '#e0894f' },
  },
  {
    id: 'notebook',
    colors: { background: '#f4f8fc', surface: '#e4edf7', text: '#14202e', primary: '#1f5fae', on_primary: '#f4f8fc', accent: '#b4400a' },
  },
  {
    id: 'sand',
    colors: { background: '#f7f0e1', surface: '#eadfc6', text: '#2b2216', primary: '#8a5a14', on_primary: '#f7f0e1', accent: '#a3470f' },
  },
  {
    id: 'night',
    colors: { background: '#0f1420', surface: '#1a2132', text: '#eef2fa', primary: '#8db3ff', on_primary: '#0f1420', accent: '#ffb86b' },
  },
  {
    id: 'mint',
    colors: { background: '#f2faf6', surface: '#dff0e7', text: '#12261d', primary: '#1b7a54', on_primary: '#f2faf6', accent: '#a8501c' },
  },
  {
    id: 'brick',
    colors: { background: '#faf2ee', surface: '#f0dfd7', text: '#2a1713', primary: '#a8331f', on_primary: '#faf2ee', accent: '#7a3a12' },
  },
]

/** Renklerin karşılık geldiği hazır Sorla rengi; yoksa kullanıcının kendi rengidir. */
export function sorlaColorOf(colors: Readonly<Record<string, string>>): SorlaColor | undefined {
  return SORLA_COLORS.find((c) => COLOR_KEYS.every((k) => colors[k]?.toLowerCase() === c.colors[k]))
}

/** Galerideki bir kart: Sorla (renk seçilir), güçlü hazır tema ya da hesabın kendi teması. */
export type GalleryItem = { kind: 'sorla'; color: SorlaColor } | { kind: 'strong' | 'mine'; theme: StudioTheme }

/** Hazır güçlü temalar stil sırasıyla; sistem teması kurulu olmayan stil görünmez. */
export function strongThemes(themes: readonly StudioTheme[]): StudioTheme[] {
  return THEME_STYLES.flatMap((style) => (style === 'stamp' ? [] : (themes.find((t) => t.system && t.style === style) ?? [])))
}

/** Eski ses paketi temaları (Sade, Egzotik…): güçlü stilleri yoktur, galeride listelenmezler. */
export function isLegacyTheme(theme: StudioTheme): boolean {
  return theme.system && theme.style === 'stamp'
}

/** Temanın görünen adı: güçlü hazır temalarınki çeviriden gelir. */
export function themeName(i18n: i18n, theme: StudioTheme): string {
  return theme.system && !isLegacyTheme(theme) ? studioText(i18n, `theme.style_name.${itemStyle({ kind: 'strong', theme })}`) : theme.name
}

/** Temanın çizimde kullanılan bilgisi; kayıt yoksa (`undefined`) yerleşik Sorla. */
export function themeLook(i18n: i18n, theme: StudioTheme | undefined): { name: string; style: string; colors: RawColors; tint: string } {
  if (theme === undefined) {
    return { name: studioText(i18n, 'theme.style_name.stamp'), style: 'stamp', colors: SORLA_COLORS[0].colors, tint: 'var(--tint-stamp)' }
  }
  const colors = { ...SORLA_COLORS[0].colors, ...theme.colors }
  const strong = theme.system && !isLegacyTheme(theme)
  return { name: themeName(i18n, theme), style: theme.style, colors, tint: strong ? `var(--tint-${itemStyle({ kind: 'strong', theme })})` : colors.primary }
}

/** Tema şeridindeki tek sorunun zemini. */
export const themeSegment = (colors: RawColors): string => `linear-gradient(135deg, ${colors.background} 45%, ${colors.primary} 160%)`

export function itemValues(item: GalleryItem): ThemeFormValues {
  return item.kind === 'sorla' ? { ...emptyThemeValues(), colors: { ...item.color.colors } } : themeValues(item.theme)
}

export function itemStyle(item: GalleryItem): ThemeStyle {
  return itemValues(item).style
}

export function itemTheme(item: GalleryItem): Theme {
  return previewTheme(itemValues(item))
}
