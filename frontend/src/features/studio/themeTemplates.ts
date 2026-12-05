import type { RawColors } from './contrastLogic'

/** Hazır tema şablonları (DESIGN §4.1): istemci verisidir; seçilince yeni `Theme` olarak kopyalanır, şablon değişmez. */
export interface ThemeTemplate {
  /** `studio:theme.template.<id>` çeviri anahtarı. */
  id: string
  colors: RawColors
}

/** Her şablon S1–S3 ve K4–K6 eşiklerini geçer (themeTemplates.test.ts). İlki varsayılandır (Kâğıt). */
export const THEME_TEMPLATES: readonly ThemeTemplate[] = [
  {
    id: 'paper',
    colors: { background: '#fbf7ee', surface: '#f1ebdc', text: '#1f1a14', primary: '#b8431a', on_primary: '#fbf7ee', accent: '#b8431a' },
  },
  {
    id: 'ink',
    colors: { background: '#14110d', surface: '#221d17', text: '#f3ecdc', primary: '#e0894f', on_primary: '#14110d', accent: '#e0894f' },
  },
  {
    id: 'chalkboard',
    colors: { background: '#131c18', surface: '#1f2c26', text: '#f1f3ee', primary: '#e9c46a', on_primary: '#131c18', accent: '#9ccfb0' },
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
