/** Hazır yazı tipleri (DESIGN §3.2): anahtar → CSS ailesi. Dosyalar `index.css`'te; yalnız kullanılınca iner. */
export const PRESET_FONTS = {
  nunito: "'Nunito Variable', system-ui, sans-serif",
  lexend: "'Lexend Variable', system-ui, sans-serif",
  lora: "'Lora Variable', Georgia, serif",
  fredoka: "'Fredoka', 'Fredoka Ek', system-ui, sans-serif",
} as const

export type PresetFont = keyof typeof PRESET_FONTS
export const PRESET_FONT_KEYS = Object.keys(PRESET_FONTS) as PresetFont[]

export function isPresetFont(key: unknown): key is PresetFont {
  return typeof key === 'string' && Object.hasOwn(PRESET_FONTS, key)
}

/** Soru başına yazı tipi: `theme` temanınki, `system` Sorla'nın yerleşik ailesi. */
export const QUESTION_FONTS = ['theme', 'system', ...PRESET_FONT_KEYS] as const
export type QuestionFont = (typeof QUESTION_FONTS)[number]

/** Sorunun ailesi; tema yazı tipi kullanılacaksa (ya da anahtar bilinmiyorsa) undefined. */
export function questionFontFamily(font: string | undefined): string | undefined {
  if (font === 'system') return "'Archivo Variable', system-ui, sans-serif"
  return isPresetFont(font) ? PRESET_FONTS[font] : undefined
}
