import type { DisplayQuestion, DisplayState, Theme } from '@/api/types'
import { parseDecimal } from '@/lib/decimal'

import { DEFAULT_TIME, filledEntries, parseSeconds, parseYouTubeId, toInt, type QuestionFormValues } from './contentLogic'

export interface PreviewInput {
  values: QuestionFormValues
  lang: string
  defaultLocale: string
  ordinal: number
  total: number
  imageUrl: string | null
  revealed: boolean
  theme?: Theme
}

export function previewState({ values, lang, defaultLocale, ordinal, total, imageUrl, revealed, theme }: PreviewInput): DisplayState {
  const text = (map: Record<string, string>) => {
    const locale = map[lang]?.trim() ? lang : defaultLocale
    return { text: map[locale] ?? '', locale }
  }
  const seconds = toInt(values.timeLimit)
  const timeLimitMs = (seconds !== null && Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_TIME) * 1000
  // Oylamada pasaj ve medya yoktur; tip değişince formda kalan değerler gösterilmez.
  const versus = values.type === 'versus'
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
    options: values.type === 'numeric' ? [] : values.type === 'versus' ? filledEntries(values).slice(0, 2).map((e, i) => ({ id: e.key, label: 'AB'[i] ?? '', text: text(e.text) })) : values.options.map((option, i) => ({
      id: option.id ?? option.key,
      label: 'ABCDEF'[i] ?? '?',
      text: text(option.text),
    })),
  }
  const videoId = imageUrl || versus ? null : parseYouTubeId(values.videoUrl)
  if (videoId !== null) {
    const start = parseSeconds(values.videoStart)
    const end = parseSeconds(values.videoEnd)
    question.video = {
      id: videoId,
      playing: false,
      ...(start !== null && Number.isFinite(start) ? { start_sec: start } : {}),
      ...(end !== null && Number.isFinite(end) ? { end_sec: end } : {}),
    }
  }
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
      status: revealed ? 'revealed' : 'question_shown',
      version: 5,
      rev: 5,
      deadline_at: null,
      remaining_ms: timeLimitMs,
      time_limit_ms: timeLimitMs,
      host_connected: true,
      content_locale: lang,
      ordinal,
      total_questions: total,
    },
    question,
    teams: [],
    ...(revealed ? { option_counts: {} } : {}),
    ...(theme !== undefined ? { theme } : {}),
  }
}
