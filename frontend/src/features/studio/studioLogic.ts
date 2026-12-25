import type { AnswerMode, GameSummary, LocalizedText, Locale, Quiz, QuizInput } from '@/api/types'

export const CONTENT_LOCALES: readonly Locale[] = ['tr', 'en']
export const ANSWER_MODES: readonly AnswerMode[] = ['players', 'host', 'both']
export const MAX_TITLE = 80
export const MAX_DESCRIPTION = 1000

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

export interface QuizFormValues {
  title: Record<string, string>
  description: Record<string, string>
  contentLocales: Locale[]
  defaultLocale: Locale
  answerMode: AnswerMode
  playersEnabled: boolean
  optionsWithTimer: boolean
  grandFinal: boolean
  /** Boş = yerleşik tema. */
  themeId: string
  coverAssetId: string | null
}

export function emptyFormValues(uiLocale: string): QuizFormValues {
  const loc = uiLocale === 'en' ? 'en' : 'tr'
  return {
    title: {},
    description: {},
    contentLocales: [loc],
    defaultLocale: loc,
    answerMode: 'players',
    playersEnabled: true,
    optionsWithTimer: false,
    grandFinal: true,
    themeId: '',
    coverAssetId: null,
  }
}

export function valuesFromQuiz(q: Quiz): QuizFormValues {
  return {
    title: { ...q.title },
    description: { ...q.description },
    contentLocales: [...q.content_locales],
    defaultLocale: q.default_locale,
    answerMode: q.answer_mode,
    playersEnabled: q.players_enabled,
    optionsWithTimer: q.options_with_timer,
    grandFinal: q.grand_final,
    themeId: q.theme_id ?? '',
    coverAssetId: q.cover_asset_id,
  }
}

/** Seçili diller içinde geçerli varsayılan dil (türetilir; state'e konmaz). */
export function effectiveDefault(values: QuizFormValues): Locale {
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
export function validateForm(values: QuizFormValues): FieldErrors {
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

/** İstek gövdesi: seçili olmayan dillerin metinleri atılır (sunucu `unsupported_locale` verir). `null` tema/kapak temizler. */
export function toPayload(values: QuizFormValues): QuizInput {
  return {
    title: pick(values.title, values.contentLocales),
    description: pick(values.description, values.contentLocales),
    content_locales: [...values.contentLocales],
    default_locale: effectiveDefault(values),
    answer_mode: values.answerMode,
    players_enabled: values.playersEnabled,
    options_with_timer: values.optionsWithTimer,
    grand_final: values.grandFinal,
    theme_id: values.themeId === '' ? null : values.themeId,
    cover_asset_id: values.coverAssetId,
  }
}

/** Silme onayı için sunucunun beklediği başlık: varsayılan dilde kırpılmış tam metin. */
export function confirmTitleOf(q: Quiz): string {
  return (q.title[q.default_locale] ?? '').trim()
}


/** Yalnız oylamadan oluşan oyun puansızdır: grup istatistiği ve sonuç kartı anlamsız olur. */
export function isVoteOnly(s: GameSummary): boolean {
  return s.possible === 0 && s.versus_winners.length > 0
}

/** Quizin tahmini süresi (dk): her soruya süresi ile okuma ve cevap açma için 20 sn. */
export function quizMinutes(questions: readonly { time_limit_sec: number }[]): number {
  return Math.max(1, Math.round(questions.reduce((sum, q) => sum + q.time_limit_sec + 20, 0) / 60))
}
