import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayState, Theme } from '@/api/types'
import { QuestionStage } from '@/features/display/QuestionStage'

import { DisplayFrame } from './DisplayFrame'
import { studioText } from './errorText'

const noop = (): void => undefined

/** Örnek soruyu gerçek display bileşeniyle, verilen temada çizer. */
export function ThemeSample({ theme, still = false }: { theme: Theme; still?: boolean }): JSX.Element {
  const { t, i18n } = useTranslation(['studio', 'display'])
  const [receivedAt] = useState(() => Date.now())
  const text = (value: string): { text: string; locale: string } => ({ text: value, locale: i18n.language })
  const state: DisplayState = {
    server_now: new Date(0).toISOString(),
    session: {
      status: 'question_shown',
      version: 1,
      rev: 1,
      deadline_at: null,
      remaining_ms: 20_000,
      time_limit_ms: 20_000,
      host_connected: true,
      content_locale: i18n.language,
      ordinal: 3,
      total_questions: 10,
    },
    question: {
      sq_id: 'sample',
      type: 'multiple_choice',
      ordinal: 3,
      total: 10,
      text: text(t('theme.preview_question')),
      options: ['a', 'b', 'c', 'd'].map((id, i) => ({ id, label: 'ABCD'[i] ?? '', text: text(studioText(i18n, `theme.sample_option.${id}`)) })),
    },
    teams: [],
  }
  return (
    <DisplayFrame theme={theme} still={still} className="rounded-1 border-(length:--bw-1) border-line">
      <p className="text-center font-title text-d-title leading-none font-extrabold">{t('display:top.question', { ordinal: 3, total: 10 })}</p>
      <QuestionStage state={state} receivedAt={receivedAt} audioBlocked={false} onUnlockAudio={noop} />
    </DisplayFrame>
  )
}
