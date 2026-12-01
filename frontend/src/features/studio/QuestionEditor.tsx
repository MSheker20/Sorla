import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Competition, Question, Stage } from '@/api/types'

import {
  MAX_EXPLANATION,
  MAX_OPTION,
  MAX_OPTIONS,
  MAX_PASSAGE,
  MAX_QUESTION,
  MIN_OPTIONS,
  POINTS_MAX,
  POINTS_MIN,
  TIME_MAX,
  TIME_MIN,
  missingTranslations,
  newOption,
  optionLetter,
  questionPayload,
  questionValues,
  validateQuestion,
  type Errors,
  type QuestionFormValues,
} from './contentLogic'
import { UnsavedGuard } from './UnsavedChanges'
import { useDirty } from './useUnsavedChanges'
import { errorText, studioText } from './errorText'
import { LocalizedFields } from './LocalizedFields'
import { MediaPicker } from './MediaParts'
import { createQuestion, invalidateContent, studioKeys, updateQuestion } from './studioApi'
import { ANSWER_MODES } from './studioLogic'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls } from './ui'

interface QuestionEditorProps {
  competition: Competition
  stage: Stage
  /** Yoksa yeni soru. Oynanmış soru bu bileşene verilmez (sunucu 409 `question_already_played`). */
  question?: Question
  onDone: (saved: Question) => void
  onCancel: () => void
}

/** Soru editörü: içerik dilleri başına metin/pasaj/şık, tek doğru şık, süre/puan, açıklama, cevap modu, soru görseli/sesi ve şık sesi (ses yalnız display'de çalar; burada yalnız stüdyo önizlemesi). */
export function QuestionEditor({ competition, stage, question, onDone, onCancel }: QuestionEditorProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const locales = competition.content_locales
  const def = competition.default_locale
  const [values, setValues] = useState<QuestionFormValues>(() => questionValues(question))
  const [errors, setErrors] = useState<Errors>({})
  const submitting = useRef(false)
  const { dirty } = useDirty(values)
  const dyn = (key: string, opts?: Record<string, unknown>): string => studioText(i18n, key, opts)
  const patch = (p: Partial<QuestionFormValues>): void => {
    setValues((v) => ({ ...v, ...p }))
  }

  const save = useMutation({
    mutationFn: (v: QuestionFormValues) =>
      question === undefined ? createQuestion(stage.id, questionPayload(v, locales)) : updateQuestion(question.id, questionPayload(v, locales)),
    onSuccess: async (saved) => {
      await invalidateContent(qc, competition.id, [studioKeys.questions(stage.id), studioKeys.stages(competition.id)])
      onDone(saved)
    },
    onSettled: () => {
      submitting.current = false
    },
  })

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault()
    if (submitting.current) return
    const found = validateQuestion(values, locales, def)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    submitting.current = true
    save.mutate(values)
  }

  const numberMsg = (key: 'time' | 'points', min: number, max: number): JSX.Element => {
    const code = errors[key]
    return (
      <p id={`${uid}-${key}-msg`} className={code !== undefined ? errorCls : helpCls}>
        {code !== undefined ? dyn(`form.error.${code}`, { min, max }) : t('question.range', { min, max })}
      </p>
    )
  }

  const missing = missingTranslations(values, locales, def)
  const summary =
    Object.keys(errors).length > 0
      ? t('form.error.fix_fields')
      : save.isError
        ? errorText(i18n, isApiError(save.error) ? save.error.code : 'unknown')
        : null
  const heading = question === undefined ? t('question.new') : t('question.edit')

  return (
    <form
      noValidate
      aria-label={heading}
      className="flex max-w-3xl flex-col gap-5 rounded-2 border-(length:--bw-1) border-line bg-paper-2 p-5"
      onSubmit={submit}
    >
      <UnsavedGuard dirty={dirty && !save.isSuccess} />
      <h2 className="text-lg font-bold">{heading}</h2>
      <p className={helpCls}>{t('question.correct_private')}</p>

      <LocalizedFields
        labelKey="question.text_in"
        locales={locales}
        defaultLocale={def}
        values={values.text}
        onChange={(text) => {
          patch({ text })
        }}
        max={MAX_QUESTION}
        errorPrefix="text"
        errors={errors}
        required
      />
      <LocalizedFields
        labelKey="question.passage_in"
        locales={locales}
        defaultLocale={def}
        values={values.passage}
        onChange={(passage) => {
          patch({ passage })
        }}
        max={MAX_PASSAGE}
        errorPrefix="passage"
        errors={errors}
        multiline
        rows={5}
      />

      <fieldset className="flex flex-col gap-3">
        <legend className={labelCls}>{t('question.media')}</legend>
        <p className={helpCls}>{t('question.media_help')}</p>
        <div className="grid gap-3 md:grid-cols-2">
          <MediaPicker
            kind="image"
            label={t('question.image')}
            value={values.imageAssetId}
            onChange={(id) => {
              patch({ imageAssetId: id })
            }}
          />
          <MediaPicker
            kind="audio"
            label={t('question.audio')}
            value={values.audioAssetId}
            onChange={(id) => {
              patch({ audioAssetId: id })
            }}
          />
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-4" aria-describedby={`${uid}-opts-help`}>
        <legend className={labelCls}>{t('question.options')}</legend>
        <p id={`${uid}-opts-help`} className={helpCls}>
          {t('question.options_help', { min: MIN_OPTIONS, max: MAX_OPTIONS })}
        </p>
        {values.options.map((o, i) => {
          const letter = optionLetter(i)
          return (
            <div
              key={o.key}
              role="group"
              aria-label={t('question.option_n', { letter })}
              className="flex flex-col gap-3 rounded-1 border-(length:--bw-1) border-line bg-paper p-3"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-lg font-bold" aria-hidden="true">
                  {letter}
                </span>
                <label className="flex min-h-10 items-center gap-2 text-md">
                  <input
                    type="radio"
                    name={`${uid}-correct`}
                    className="size-5 accent-accent"
                    checked={values.correctKey === o.key}
                    aria-label={t('question.correct_n', { letter })}
                    onChange={() => {
                      patch({ correctKey: o.key })
                    }}
                  />
                  {t('question.correct')}
                </label>
                <button
                  type="button"
                  className={`${btnSecondary} ml-auto`}
                  disabled={values.options.length <= MIN_OPTIONS}
                  aria-label={t('question.remove_option', { letter })}
                  onClick={() => {
                    const rest = values.options.filter((x) => x.key !== o.key)
                    patch({ options: rest, correctKey: values.correctKey === o.key ? (rest[0]?.key ?? '') : values.correctKey })
                  }}
                >
                  {t('question.remove')}
                </button>
              </div>
              <LocalizedFields
                labelKey="question.option_in"
                labelVars={{ letter }}
                locales={locales}
                defaultLocale={def}
                values={o.text}
                onChange={(text) => {
                  patch({ options: values.options.map((x) => (x.key === o.key ? { ...x, text } : x)) })
                }}
                max={MAX_OPTION}
                errorPrefix={`option.${o.key}`}
                errors={errors}
                required
              />
              <MediaPicker
                kind="audio"
                label={t('question.option_audio', { letter })}
                value={o.audioAssetId}
                onChange={(id) => {
                  patch({ options: values.options.map((x) => (x.key === o.key ? { ...x, audioAssetId: id } : x)) })
                }}
              />
            </div>
          )
        })}
        {errors.options !== undefined && <p className={errorCls}>{dyn(`form.error.${errors.options}`, { min: MIN_OPTIONS, max: MAX_OPTIONS })}</p>}
        {errors.correct !== undefined && <p className={errorCls}>{dyn(`form.error.${errors.correct}`)}</p>}
        <div>
          <button
            type="button"
            className={btnSecondary}
            disabled={values.options.length >= MAX_OPTIONS}
            onClick={() => {
              patch({ options: [...values.options, newOption()] })
            }}
          >
            {t('question.add_option')}
          </button>
        </div>
      </fieldset>

      <LocalizedFields
        labelKey="question.explanation_in"
        locales={locales}
        defaultLocale={def}
        values={values.explanation}
        onChange={(explanation) => {
          patch({ explanation })
        }}
        max={MAX_EXPLANATION}
        errorPrefix="explanation"
        errors={errors}
        multiline
        rows={3}
      />

      <div className="flex flex-wrap gap-5">
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-time`} className={labelCls}>
            {t('question.time_limit')}
          </label>
          <input
            id={`${uid}-time`}
            type="text"
            inputMode="numeric"
            className={`${inputCls} max-w-32`}
            value={values.timeLimit}
            aria-invalid={errors.time !== undefined}
            aria-describedby={`${uid}-time-msg`}
            onChange={(e) => {
              patch({ timeLimit: e.target.value })
            }}
          />
          {numberMsg('time', TIME_MIN, TIME_MAX)}
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-points`} className={labelCls}>
            {t('question.points')}
          </label>
          <input
            id={`${uid}-points`}
            type="text"
            inputMode="numeric"
            className={`${inputCls} max-w-32`}
            value={values.points}
            aria-invalid={errors.points !== undefined}
            aria-describedby={`${uid}-points-msg`}
            onChange={(e) => {
              patch({ points: e.target.value })
            }}
          />
          {numberMsg('points', POINTS_MIN, POINTS_MAX)}
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-mode`} className={labelCls}>
            {t('stage.answer_mode')}
          </label>
          <select
            id={`${uid}-mode`}
            className={`${inputCls} max-w-xs`}
            value={values.answerMode}
            onChange={(e) => {
              patch({ answerMode: ANSWER_MODES.find((m) => m === e.target.value) ?? '' })
            }}
          >
            <option value="">{t('question.inherit')}</option>
            {ANSWER_MODES.map((m) => (
              <option key={m} value={m}>
                {dyn(`answer_mode.${m}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div aria-live="polite">
        {missing.map((m) => (
          <p key={m.locale} className="text-sm font-semibold text-warn">
            {t('question.missing_translation', {
              language: dyn(`locale.${m.locale}`),
              parts: m.parts.map((p) => dyn(`question.part.${p}`)).join(', '),
            })}
          </p>
        ))}
      </div>
      <div aria-live="assertive">
        {summary !== null && (
          <p role="alert" className={errorCls}>
            {summary}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" className={btnPrimary} disabled={save.isPending}>
          {save.isPending ? t('form.saving') : t('detail.save')}
        </button>
        <button type="button" className={btnSecondary} onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  )
}
