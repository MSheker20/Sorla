import type { StudioTheme, Theme } from '@/api/types'
import type { ThemeStyle } from '@/themes'

import { COLOR_KEYS, type RawColors } from './contrastLogic'
import { applySoundPack, currentSoundPack, DEFAULT_COLORS, soundPacks, type FontFamily, type ThemeFormValues } from './themeLogic'

/** Stilin önerdiği görünüm: palet, gövde yazı tipi ve ses paketi (seed adı, sounds.go). Kullanıcı isterse uygular. */
export interface StyleSuggestion {
  colors: RawColors
  fontFamily: FontFamily
  soundPack: string
}

/** Paletler S1–S3 ve K4–K6 eşiklerini geçer (themeStyles.test.ts). */
export const STYLE_SUGGESTIONS: Record<ThemeStyle, StyleSuggestion> = {
  stamp: { colors: DEFAULT_COLORS, fontFamily: 'system', soundPack: 'Sorla Sade' },
  minimal: {
    colors: { background: '#ffffff', surface: '#f3f4f6', text: '#16181d', primary: '#2f4fb5', on_primary: '#ffffff', accent: '#2f4fb5' },
    fontFamily: 'system_ui',
    soundPack: 'Sorla Minimal',
  },
  chalk: {
    colors: { background: '#131c18', surface: '#1f2c26', text: '#f1f3ee', primary: '#e9c46a', on_primary: '#131c18', accent: '#9ccfb0' },
    fontFamily: 'nunito',
    soundPack: 'Sorla Kara Tahta',
  },
  cyberpunk: {
    colors: { background: '#100c18', surface: '#1e162e', text: '#f4efff', primary: '#22e6ff', on_primary: '#100c18', accent: '#ff5cc8' },
    fontFamily: 'system',
    soundPack: 'Sorla Cyberpunk',
  },
  arcade: {
    colors: { background: '#000000', surface: '#14142b', text: '#ffffff', primary: '#ffd400', on_primary: '#000000', accent: '#ff5470' },
    fontFamily: 'lexend',
    soundPack: 'Sorla Arcade',
  },
  studio: {
    colors: { background: '#170d12', surface: '#2a1820', text: '#fff6ee', primary: '#ff9d6b', on_primary: '#170d12', accent: '#ffc9a3' },
    fontFamily: 'system',
    soundPack: 'Sorla TV Stüdyosu',
  },
  space: {
    colors: { background: '#070b1a', surface: '#141b36', text: '#eef2fa', primary: '#8db3ff', on_primary: '#070b1a', accent: '#ffb86b' },
    fontFamily: 'system',
    soundPack: 'Sorla Uzay',
  },
}

export function styleTheme(style: ThemeStyle): Theme {
  const { colors, fontFamily } = STYLE_SUGGESTIONS[style]
  return { colors, font_family: fontFamily, style, assets: {} }
}

/** Önerilen görünümü forma yazar; logo, görsel ve ad korunur. Ses paketi sunucuda yoksa sesler değişmez. */
export function applySuggestion(v: ThemeFormValues, themes: StudioTheme[]): ThemeFormValues {
  const { colors, fontFamily, soundPack } = STYLE_SUGGESTIONS[v.style]
  const pack = soundPacks(themes).find((p) => p.name === soundPack)
  const next = { ...v, colors: { ...colors }, fontFamily }
  return pack === undefined ? next : applySoundPack(next, pack)
}

/** Form önerilen görünümde mi (düğme gizlenir). */
export function matchesSuggestion(v: ThemeFormValues, themes: StudioTheme[]): boolean {
  const { colors, fontFamily, soundPack } = STYLE_SUGGESTIONS[v.style]
  const packs = soundPacks(themes)
  const pack = packs.find((p) => p.name === soundPack)
  return (
    v.fontFamily === fontFamily &&
    COLOR_KEYS.every((key) => v.colors[key].toLowerCase() === colors[key]) &&
    (pack === undefined || currentSoundPack(v, packs) === pack.id)
  )
}

