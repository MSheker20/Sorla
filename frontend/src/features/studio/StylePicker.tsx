import { useQuery } from '@tanstack/react-query'
import { useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayState, Theme } from '@/api/types'
import { QuestionStage } from '@/features/display/QuestionStage'
import { THEME_STYLES } from '@/themes'

import { DisplayFrame } from './DisplayFrame'
import { studioText } from './errorText'
import { listThemes, studioKeys } from './studioApi'
import type { ThemeFormValues } from './themeLogic'
import { applySuggestion, matchesSuggestion, styleTheme } from './themeStyles'
import { btnSecondary, helpCls, labelCls } from './ui'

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

/** Stil seçimi (DESIGN §4.1a): her kart örnek soruyu o stilde ve önerilen renklerle gösterir. */
export function StylePicker({
  values,
  onChange,
}: {
  values: ThemeFormValues
  onChange: (f: (v: ThemeFormValues) => ThemeFormValues) => void
}): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const themes = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes }).data ?? []
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className={labelCls}>{t('theme.style')}</legend>
      <p className={helpCls}>{t('theme.style_help')}</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
        {THEME_STYLES.map((style) => (
          <label
            key={style}
            className="flex cursor-pointer flex-col gap-2 rounded-2 border-(length:--bw-2) border-line bg-paper p-3 text-ink hover:border-ink has-checked:border-accent has-checked:bg-paper-2 has-checked:shadow-(--shadow-stamp-accent) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name={`${uid}-style`}
              value={style}
              checked={values.style === style}
              aria-describedby={`${uid}-${style}`}
              className="sr-only"
              onChange={() => {
                onChange((v) => ({ ...v, style }))
              }}
            />
            <ThemeSample theme={styleTheme(style)} still />
            <span className="font-bold">
              {values.style === style && <span aria-hidden="true">✓ </span>}
              {studioText(i18n, `theme.style_name.${style}`)}
            </span>
            <span id={`${uid}-${style}`} className={helpCls}>
              {studioText(i18n, `theme.style_desc.${style}`)}
            </span>
          </label>
        ))}
      </div>
      {!matchesSuggestion(values, themes) && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              onChange((v) => applySuggestion(v, themes))
            }}
          >
            {t('theme.style_apply')}
          </button>
          <p className={helpCls}>{t('theme.style_apply_help')}</p>
        </div>
      )}
    </fieldset>
  )
}
