import type { ContrastFailure, MediaKind, StudioTheme, Theme, ThemeInput } from '@/api/types'
import { PRESET_FONT_KEYS } from '@/lib/fonts'
import { isHexColor, parseThemeColors } from '@/lib/theme'
import { isThemeStyle, type ThemeStyle } from '@/themes'

import { COLOR_KEYS, type RawColors } from './contrastLogic'
import { runeCount } from './studioLogic'

export const MAX_THEME_NAME = 80
export const FONT_FAMILIES = ['system', ...PRESET_FONT_KEYS, 'system_ui', 'custom'] as const
export type FontFamily = (typeof FONT_FAMILIES)[number]

/** Tema varlık yuvaları (PC §3.4, DESIGN §7.1). `kind` sunucudaki `ThemeAsset.kind` ile birebir. */
export const IMAGE_SLOTS = ['logo', 'background_image'] as const
export const FONT_SLOTS = ['font_regular', 'font_bold'] as const
export const SOUND_SLOTS = [
  'sound_join',
  'sound_question',
  'sound_start',
  'sound_tick',
  'sound_tick_end',
  'sound_lock',
  'sound_answer',
  'sound_correct',
  'sound_wrong',
  'sound_board',
  'sound_stage',
  'sound_final',
  'sound_offline',
] as const

export function slotKind(slot: string): MediaKind {
  if ((IMAGE_SLOTS as readonly string[]).includes(slot)) return 'image'
  if ((FONT_SLOTS as readonly string[]).includes(slot)) return 'font'
  return 'audio'
}

export interface AssetSelection {
  id: string
  /** Önizleme için bilinen URL (yoksa boş; önizlemede kullanılmaz). */
  url: string
}

export interface ThemeFormValues {
  name: string
  colors: RawColors
  fontFamily: FontFamily
  style: ThemeStyle
  assets: Record<string, AssetSelection>
}

/** Yeni tema için başlangıç: yerleşik "Kâğıt" paletine yakın, S1–S3'ü geçen güvenli değerler. */
export const DEFAULT_COLORS: RawColors = {
  background: '#fbf7ee',
  surface: '#f1ebdc',
  text: '#1f1a14',
  primary: '#b8431a',
  on_primary: '#fbf7ee',
  accent: '#b8431a',
}

export function emptyThemeValues(): ThemeFormValues {
  return { name: '', colors: { ...DEFAULT_COLORS }, fontFamily: 'system', style: 'stamp', assets: {} }
}

export function themeValues(t: StudioTheme): ThemeFormValues {
  const colors = { ...DEFAULT_COLORS }
  for (const key of COLOR_KEYS) {
    const v = t.colors[key]
    if (typeof v === 'string') colors[key] = v
  }
  const assets: Record<string, AssetSelection> = {}
  for (const [kind, ref] of Object.entries(t.assets)) assets[kind] = { id: ref.media_id, url: ref.url }
  const font = FONT_FAMILIES.find((f) => f === t.font_family) ?? 'system'
  return { name: t.name, colors, fontFamily: font, style: isThemeStyle(t.style) ? t.style : 'stamp', assets }
}

export type ThemeErrorCode = 'required' | 'too_long' | 'invalid_hex' | 'font_required'
/** Alan yolu → kod: `name`, `color.<anahtar>`, `font_regular`. */
export type ThemeErrors = Record<string, ThemeErrorCode>

export function validateTheme(v: ThemeFormValues): ThemeErrors {
  const errors: ThemeErrors = {}
  const name = v.name.trim()
  if (name === '') errors.name = 'required'
  else if (runeCount(name) > MAX_THEME_NAME) errors.name = 'too_long'
  for (const key of COLOR_KEYS) if (!isHexColor(v.colors[key])) errors[`color.${key}`] = 'invalid_hex'
  if (v.fontFamily === 'custom' && v.assets.font_regular === undefined) errors.font_regular = 'font_required'
  return errors
}

/** Boş ad bulur: "Ad (kopya)", doluysa "Ad (kopya) 2"… (`suffix` boşsa "Ad", "Ad 2"…); sunucu sınırında kalır. */
export function copyName(name: string, suffix: string, taken: readonly string[]): string {
  for (let n = 1; ; n += 1) {
    const tail = [suffix, n === 1 ? '' : String(n)].filter((x) => x !== '').join(' ')
    const next = `${Array.from(name).slice(0, MAX_THEME_NAME - runeCount(tail) - 1).join('')} ${tail}`.trimEnd()
    if (!taken.includes(next)) return next
  }
}

/** Gövde: güçlü stilde yalnız ad, logo ve kapak görseli gider (görünümü sunucu yazar, PC §3.4). Sorla'da renkler küçük harfe çevrilir; özel yazı tipi dışında font varlıkları atılır (sunucu `custom` ister). */
export function themePayload(v: ThemeFormValues): ThemeInput {
  if (v.style !== 'stamp') {
    const images = Object.entries(v.assets).filter(([kind]) => (IMAGE_SLOTS as readonly string[]).includes(kind))
    return { name: v.name.trim(), style: v.style, assets: Object.fromEntries(images.map(([kind, sel]) => [kind, sel.id])) }
  }
  const colors = parseThemeColors(v.colors)
  if (colors === null) throw new Error('theme colors invalid') // validateTheme geçmeden çağrılmaz
  const assets: Record<string, string> = {}
  for (const [kind, sel] of Object.entries(v.assets)) {
    if (v.fontFamily !== 'custom' && (FONT_SLOTS as readonly string[]).includes(kind)) continue
    assets[kind] = sel.id
  }
  return { name: v.name.trim(), colors, font_family: v.fontFamily, style: v.style, assets }
}

/** Canlı önizleme için `lib/theme` tipine çevirir; geçersiz renkte `colors` null (önizleme yerleşik görünümde kalır). */
export function previewTheme(v: ThemeFormValues): Theme {
  const assets: Record<string, string> = {}
  for (const [kind, sel] of Object.entries(v.assets)) if (sel.url !== '') assets[kind] = sel.url
  return { colors: parseThemeColors(v.colors), font_family: v.fontFamily, style: v.style, assets }
}

/** `ApiError.details.details` biçimini doğrular; bozuk gövde boş liste döner. */
export function parseContrastFailures(details: Readonly<Record<string, unknown>> | null | undefined): ContrastFailure[] {
  const raw = details?.details
  if (!Array.isArray(raw)) return []
  const out: ContrastFailure[] = []
  for (const item of raw as unknown[]) {
    if (typeof item !== 'object' || item === null) continue
    const f = item as Record<string, unknown>
    const pair = f.pair
    if (
      typeof f.rule === 'string' &&
      Array.isArray(pair) &&
      pair.length === 2 &&
      typeof pair[0] === 'string' &&
      typeof pair[1] === 'string' &&
      typeof f.ratio === 'number' &&
      typeof f.min === 'number'
    ) {
      out.push({ rule: f.rule, pair: [pair[0], pair[1]], ratio: f.ratio, min: f.min })
    }
  }
  return out
}

/** Seçilebilen ses paketleri: 13 yuvası dolu Sorla stilli sistem temaları (seed: sounds.go). Güçlü temaların sesi kendilerine özeldir. */
export function soundPacks(themes: StudioTheme[]): StudioTheme[] {
  return themes.filter((t) => t.system && t.style === 'stamp' && SOUND_SLOTS.every((slot) => t.assets[slot] !== undefined))
}

export const SOUND_PACK_DAMGA = 'damga'
export const SOUND_PACK_CUSTOM = 'custom'

/** Ses yuvalarını boşaltır: display yerleşik Damga sentezini çalar. Ses dışı varlıklar korunur. */
export function clearSounds(v: ThemeFormValues): ThemeFormValues {
  return { ...v, assets: Object.fromEntries(Object.entries(v.assets).filter(([kind]) => !kind.startsWith('sound_'))) }
}

/** Formdaki ses yuvalarının karşılığı: hiç ses yoksa Damga, 13 yuva bir paketle aynıysa paket kimliği, yoksa özel. */
export function currentSoundPack(v: ThemeFormValues, packs: StudioTheme[]): string {
  const sounds = SOUND_SLOTS.filter((slot) => v.assets[slot] !== undefined)
  if (sounds.length === 0) return SOUND_PACK_DAMGA
  const match = packs.find((p) => SOUND_SLOTS.every((slot) => p.assets[slot]?.media_id === v.assets[slot]?.id))
  return match?.id ?? SOUND_PACK_CUSTOM
}

/** Paketin ses yuvalarını forma yazar; ses dışı varlıklar (logo, yazı tipi) korunur. */
export function applySoundPack(v: ThemeFormValues, pack: StudioTheme): ThemeFormValues {
  const assets = { ...clearSounds(v).assets }
  for (const slot of SOUND_SLOTS) {
    const ref = pack.assets[slot]
    if (ref !== undefined) assets[slot] = { id: ref.media_id, url: ref.url }
  }
  return { ...v, assets }
}
