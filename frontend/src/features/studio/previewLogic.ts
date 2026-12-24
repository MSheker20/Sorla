import type { DisplayQuestion, DisplaySlide, DisplayState, DisplayVideo, Theme, VersusMatch } from '@/api/types'
import { parseDecimal } from '@/lib/decimal'

import { DEFAULT_TIME, filledEntries, parseYouTubeId, toInt, type QuestionFormValues, type SlideFormValues, type VideoValues } from './contentLogic'

export interface PreviewInput {
  values: QuestionFormValues
  lang: string
  defaultLocale: string
  ordinal: number
  total: number
  imageUrl: string | null
  /** Yalnız "O mu bu mu": giriş görselinin adresi. */
  mediaUrl?: (assetId: string | null) => string | null
  revealed: boolean
  theme?: Theme
}

/** Önizleme tablosu; sunucudaki `buildBracket` ile aynı dizilim (bay'i ilk girişler alır). */
export function previewBracket(ids: readonly string[]): VersusMatch[] {
  const rounds = Math.ceil(Math.log2(ids.length))
  const byes = 2 ** rounds - ids.length
  const out: VersusMatch[] = []
  for (let round = 1; round <= rounds; round++) {
    for (let slot = 0; slot < 2 ** (rounds - round); slot++) {
      const seat = (n: number): string | null => {
        if (round === 1) return ids[slot < byes ? slot + n * ids.length : 2 * slot - byes + n] ?? null
        return round === 2 && 2 * slot + n < byes ? (ids[2 * slot + n] ?? null) : null
      }
      const bye = round === 1 && slot < byes
      out.push({
        id: `${String(round)}-${String(slot)}`,
        round,
        slot,
        entry_a_id: seat(0),
        entry_b_id: seat(1),
        winner_entry_id: bye ? seat(0) : null,
        decided_by: bye ? 'bye' : null,
        revote_used: false,
      })
    }
  }
  return out
}

/** Önizlemede video oynamaz: aralık verilmez, kesme barı oynatıldıkça oynatıcı yeniden yüklenmesin. */
function previewVideo(values: VideoValues): DisplayVideo | undefined {
  const id = parseYouTubeId(values.videoUrl)
  return id === null ? undefined : { id, playing: false }
}

export function previewSlide(values: SlideFormValues, locale: string, imageUrl: string | null): DisplaySlide {
  const title = values.title[locale]?.trim() ?? ''
  const video = values.imageAssetId === null ? previewVideo(values) : undefined
  return {
    id: 'preview',
    ...(title === '' ? {} : { title: { text: title, locale } }),
    ...(imageUrl === null ? {} : { image_url: imageUrl }),
    ...(video === undefined ? {} : { video }),
  }
}

export function previewState({ values, lang, defaultLocale, ordinal, total, imageUrl, mediaUrl, revealed, theme }: PreviewInput): DisplayState {
  const text = (map: Record<string, string>) => {
    const locale = map[lang]?.trim() ? lang : defaultLocale
    return { text: map[locale] ?? '', locale }
  }
  const seconds = toInt(values.timeLimit)
  const timeLimitMs = (seconds !== null && Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_TIME) * 1000
  // Oylamada pasaj ve medya yoktur; tip değişince formda kalan değerler gösterilmez.
  const versus = values.type === 'versus'
  const entries = versus ? filledEntries(values) : []
  const matches = entries.length < 2 ? [] : previewBracket(entries.map((e) => e.key))
  const match = matches.find((m) => m.decided_by === null)
  const passage = text(versus ? {} : values.passage)
  const explanation = text(values.explanation)
  const question: DisplayQuestion = {
    sq_id: 'preview',
    type: values.type,
    ordinal,
    total,
    text: text(values.text),
    ...(passage.text.trim() ? { passage } : {}),
    image_url: versus ? undefined : (imageUrl ?? undefined),
    image_layout: values.imageLayout,
    text_size: values.textSize,
    font: values.font,
    options: values.type === 'numeric' ? [] : versus ? entries.filter((e) => e.key === match?.entry_a_id || e.key === match?.entry_b_id).map((e, i) => ({ id: e.key, label: 'AB'[i] ?? '', text: text(e.text) })) : values.options.map((option, i) => ({
      id: option.id ?? option.key,
      label: 'ABCDEF'[i] ?? '?',
      text: text(option.text),
    })),
  }
  if (match !== undefined) {
    question.versus = {
      match_id: match.id,
      entries: entries.map((e) => ({ id: e.key, text: text(e.text), image_url: mediaUrl?.(e.imageAssetId) ?? undefined })),
      matches,
    }
  }
  const video = imageUrl || versus ? undefined : previewVideo(values)
  if (video !== undefined) question.video = video
  if (revealed && values.type !== 'versus') {
    if (explanation.text.trim()) question.explanation = explanation
    if (values.type === 'numeric') {
      const value = parseDecimal(values.correctValue)
      if (value !== null) question.correct_value = value
    } else {
      question.correct_option_ids = values.correctKeys.flatMap((key) => {
        const option = values.options.find((option) => option.key === key)
        return option ? [option.id ?? option.key] : []
      })
      const first = question.correct_option_ids[0]
      if (first !== undefined) question.correct_option_id = first
    }
  }
  return {
    server_now: new Date(0).toISOString(),
    session: {
      // Oylamada düğme tablodan eşleşmeye geçirir; süre akmasın diye kalan süre boştur.
      status: revealed ? (versus ? 'answering' : 'revealed') : 'question_shown',
      version: 5,
      rev: 5,
      deadline_at: null,
      remaining_ms: versus ? null : timeLimitMs,
      time_limit_ms: timeLimitMs,
      host_connected: true,
      content_locale: lang,
      ordinal,
      total_questions: total,
    },
    question,
    teams: [],
    ...(revealed && !versus ? { option_counts: {} } : {}),
    ...(theme !== undefined ? { theme } : {}),
  }
}
