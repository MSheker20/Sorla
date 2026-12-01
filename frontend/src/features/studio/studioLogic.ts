import type { AnswerMode, Competition, LocalizedText, Locale } from '@/api/types'

export const CONTENT_LOCALES: readonly Locale[] = ['tr', 'en']
export const ANSWER_MODES: readonly AnswerMode[] = ['players', 'host', 'both']
export const MAX_TITLE = 80
export const MAX_DESCRIPTION = 1000
export const PIN_PATTERN = /^\d{6,8}$/

/** Rune sayısı (sunucu sınırı rune'dur; UTF-16 uzunluğu değil). */
export function runeCount(s: string): number {
  return Array.from(s).length
}

/** Metni tercih sırasına göre çözer; hiçbiri yoksa ilk dolu değer, o da yoksa boş. */
export function resolveText(text: LocalizedText | null | undefined, prefer: readonly string[]): string {
  if (!text) return ''
  for (const loc of prefer) {
    const v = text[loc]
    if (typeof v === 'string' && v.trim() !== '') return v
  }
  for (const v of Object.values(text)) if (v.trim() !== '') return v
  return ''
}

export interface CompetitionFormValues {
  title: Record<string, string>
  description: Record<string, string>
  contentLocales: Locale[]
  defaultLocale: Locale
  answerMode: AnswerMode
  playersEnabled: boolean
  /** Boş = yerleşik tema. */
  themeId: string
}

export function emptyFormValues(uiLocale: string): CompetitionFormValues {
  const loc = uiLocale === 'en' ? 'en' : 'tr'
  return { title: {}, description: {}, contentLocales: [loc], defaultLocale: loc, answerMode: 'players', playersEnabled: true, themeId: '' }
}

export function valuesFromCompetition(c: Competition): CompetitionFormValues {
  return {
    title: { ...c.title },
    description: { ...c.description },
    contentLocales: [...c.content_locales],
    defaultLocale: c.default_locale,
    answerMode: c.answer_mode,
    playersEnabled: c.players_enabled,
    themeId: c.theme_id ?? '',
  }
}

/** Seçili diller içinde geçerli varsayılan dil (türetilir; state'e konmaz). */
export function effectiveDefault(values: CompetitionFormValues): Locale {
  if (values.contentLocales.includes(values.defaultLocale)) return values.defaultLocale
  return values.contentLocales[0] ?? values.defaultLocale
}

export type FieldKey = 'locales' | `title.${string}` | `description.${string}`
/** Alan → i18n anahtarı soneki (`studio:form.error.<kod>`). */
export type FieldErrors = Partial<Record<FieldKey, 'required' | 'too_long' | 'no_locale'>>

export function pick(map: Record<string, string>, locales: readonly string[]): LocalizedText {
  const out: LocalizedText = {}
  for (const loc of locales) {
    const v = (map[loc] ?? '').trim()
    if (v !== '') out[loc] = v
  }
  return out
}

/** Sunucu kurallarının istemci aynası (PC §3.1): varsayılan dilde başlık zorunlu, uzunluk sınırları. */
export function validateForm(values: CompetitionFormValues): FieldErrors {
  const errors: FieldErrors = {}
  if (values.contentLocales.length < 1) {
    errors.locales = 'no_locale'
    return errors
  }
  const def = effectiveDefault(values)
  const title = pick(values.title, values.contentLocales)
  const desc = pick(values.description, values.contentLocales)
  if (title[def] === undefined) errors[`title.${def}`] = 'required'
  for (const [loc, v] of Object.entries(title)) if (runeCount(v) > MAX_TITLE) errors[`title.${loc}`] = 'too_long'
  for (const [loc, v] of Object.entries(desc)) if (runeCount(v) > MAX_DESCRIPTION) errors[`description.${loc}`] = 'too_long'
  return errors
}

export interface CompetitionPayload {
  title: LocalizedText
  description: LocalizedText
  content_locales?: Locale[]
  default_locale?: Locale
  answer_mode?: AnswerMode
  players_enabled: boolean
  theme_id?: string | null
}

/** İstek gövdesi: seçili olmayan dillerin metinleri atılır (sunucu `unsupported_locale` verir). */
export function toPayload(values: CompetitionFormValues, opts: { lockStructure: boolean; initialThemeId?: string }): CompetitionPayload {
  const body: CompetitionPayload = {
    title: pick(values.title, values.contentLocales),
    description: pick(values.description, values.contentLocales),
    players_enabled: values.playersEnabled,
  }
  // Tema yalnız değişince gönderilir; yerleşik temaya dönüş açıkça null'dır.
  if (values.themeId !== (opts.initialThemeId ?? '')) body.theme_id = values.themeId === '' ? null : values.themeId
  if (opts.lockStructure) return body
  return {
    ...body,
    content_locales: [...values.contentLocales],
    default_locale: effectiveDefault(values),
    answer_mode: values.answerMode,
  }
}

/** Silme onayı için sunucunun beklediği başlık: varsayılan dilde kırpılmış tam metin. */
export function confirmTitleOf(c: Competition): string {
  return (c.title[c.default_locale] ?? '').trim()
}
