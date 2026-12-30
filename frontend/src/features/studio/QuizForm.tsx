import { useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Locale } from '@/api/types'

import { errorText, studioText } from './errorText'
import { MediaPicker } from './MediaParts'
import { ThemeField } from './ThemeField'
import { useToast } from './toastContext'
import { UnsavedGuard } from './UnsavedChanges'
import { useDirty } from './useUnsavedChanges'
import {
  ANSWER_MODES,
  CONTENT_LOCALES,
  MAX_DESCRIPTION,
  MAX_TITLE,
  effectiveDefault,
  runeCount,
  validateForm,
  type QuizFormValues,
  type FieldErrors,
  type FieldKey,
} from './studioLogic'
import { btnPrimary, errorCls, helpCls, inputCls, labelCls } from './ui'

interface QuizFormProps {
  initial: QuizFormValues
  submitLabel: string
  /** Kayıt çağrısı; sunucu hata kodunu ApiError olarak fırlatır. Başarıda çözülür. */
  onSubmit: (values: QuizFormValues) => Promise<void>
  /** Başarı sonrası kısa bildirim metni (örn. "Kaydedildi"). */
  successText?: string
  /** Yanıt modu, tema, kapak ve grup ekranı "Diğer ayarlar" altında kapalı başlar (form kısalır). */
  collapseExtras?: boolean
}

interface QuizFieldsProps {
  values: QuizFormValues
  errors: FieldErrors
  onChange: (patch: Partial<QuizFormValues>) => void
  /** Yanıt modu, tema, kapak ve grup ekranı "Diğer ayarlar" altında kapalı başlar (form kısalır). */
  collapseExtras?: boolean
}

/** Quiz ve yarışma formlarının ortak alanları. */
export function QuizFields({ values, errors, onChange: update, collapseExtras = false }: QuizFieldsProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const dyn = (key: string, opts?: Record<string, unknown>): string => studioText(i18n, key, opts)
  const def = effectiveDefault(values)
  const toggleLocale = (loc: Locale, on: boolean): void => {
    const next = on ? [...values.contentLocales, loc] : values.contentLocales.filter((l) => l !== loc)
    // Sıra sabit: CONTENT_LOCALES sırası.
    update({ contentLocales: CONTENT_LOCALES.filter((l) => next.includes(l)) })
  }

  const errText = (key: FieldKey, max?: number): string | null => {
    const code = errors[key]
    return code === undefined ? null : studioText(i18n, `form.error.${code}`, { max })
  }

  // Yanıt modu, tema, kapak ve grup ekranı: kısa formda "Diğer ayarlar" altında.
  const extras = (
    <>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-mode`} className={labelCls}>
            {t('form.answer_mode')}
          </label>
          <select
            id={`${uid}-mode`}
            className={`${inputCls} max-w-xs`}
            value={values.answerMode}
            aria-describedby={`${uid}-mode-help`}
            onChange={(e) => {
              const mode = ANSWER_MODES.find((m) => m === e.target.value)
              if (mode !== undefined) update({ answerMode: mode })
            }}
          >
            {ANSWER_MODES.map((m) => (
              <option key={m} value={m}>
                {dyn(`answer_mode.${m}`)}
              </option>
            ))}
          </select>
          <p id={`${uid}-mode-help`} className={helpCls}>
            {dyn(`answer_mode_help.${values.answerMode}`)}
          </p>
        </div>

        <ThemeField
          value={values.themeId}
          onChange={(themeId) => {
            update({ themeId })
          }}
        />

        <MediaPicker
          kind="image"
          label={t('form.cover')}
          value={values.coverAssetId}
          onChange={(id) => {
            update({ coverAssetId: id })
          }}
        />

        <label className="flex min-h-10 items-center gap-2 text-md">
          <input
            type="checkbox"
            className="size-5 accent-accent"
            checked={values.playersEnabled}
            onChange={(e) => {
              update({ playersEnabled: e.target.checked })
            }}
          />
          {t('form.players_enabled')}
        </label>

        <div className="flex flex-col gap-1">
          <label className="flex min-h-10 items-center gap-2 text-md">
            <input
              type="checkbox"
              className="size-5 accent-accent"
              checked={values.optionsWithTimer}
              aria-describedby={`${uid}-timer-help`}
              onChange={(e) => {
                update({ optionsWithTimer: e.target.checked })
              }}
            />
            {t('form.options_with_timer')}
          </label>
          <p id={`${uid}-timer-help`} className={helpCls}>
            {t('form.options_with_timer_help')}
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <label className="flex min-h-10 items-center gap-2 text-md">
            <input
              type="checkbox"
              className="size-5 accent-accent"
              checked={values.grandFinal}
              aria-describedby={`${uid}-final-help`}
              onChange={(e) => {
                update({ grandFinal: e.target.checked })
              }}
            />
            {t('form.grand_final')}
          </label>
          <p id={`${uid}-final-help`} className={helpCls}>
            {t('form.grand_final_help')}
          </p>
        </div>
    </>
  )

  return (
    <>
      <fieldset className="flex flex-col gap-3" aria-describedby={`${uid}-locales-help`}>
        <legend className={labelCls}>{t('form.content_locales')}</legend>
        <div className="flex flex-wrap gap-4">
          {CONTENT_LOCALES.map((loc) => (
            <label key={loc} className="flex min-h-10 items-center gap-2 text-md">
              <input
                type="checkbox"
                checked={values.contentLocales.includes(loc)}
                className="size-5 accent-accent"
                onChange={(e) => {
                  toggleLocale(loc, e.target.checked)
                }}
              />
              {dyn(`locale.${loc}`)}
            </label>
          ))}
        </div>
        <p id={`${uid}-locales-help`} className={helpCls}>
          {t('form.content_locales_help')}
        </p>
        {errText('locales') !== null && <p className={errorCls}>{errText('locales')}</p>}
      </fieldset>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-default`} className={labelCls}>
          {t('form.default_locale')}
        </label>
        <select
          id={`${uid}-default`}
          className={`${inputCls} max-w-xs`}
          value={def}
          onChange={(e) => {
            update({ defaultLocale: e.target.value })
          }}
        >
          {values.contentLocales.map((loc) => (
            <option key={loc} value={loc}>
              {dyn(`locale.${loc}`)}
            </option>
          ))}
        </select>
      </div>

      {values.contentLocales.map((loc) => {
        const titleId = `${uid}-title-${loc}`
        const tErr = errText(`title.${loc}`, MAX_TITLE)
        const title = values.title[loc] ?? ''
        return (
          <div key={loc} className="flex flex-col gap-2">
            <label htmlFor={titleId} className={labelCls}>
              {dyn('form.title_in', { language: dyn(`locale.${loc}`) })}
              {loc === def ? ` (${t('form.required')})` : ''}
            </label>
            <input
              id={titleId}
              type="text"
              lang={loc}
              value={title}
              aria-invalid={tErr !== null}
              aria-describedby={`${titleId}-msg`}
              className={inputCls}
              onChange={(e) => {
                update({ title: { ...values.title, [loc]: e.target.value } })
              }}
            />
            <p id={`${titleId}-msg`} className={tErr !== null ? errorCls : helpCls}>
              {tErr ?? t('form.counter', { current: runeCount(title), max: MAX_TITLE })}
            </p>
          </div>
        )
      })}

      {values.contentLocales.map((loc) => {
        const descId = `${uid}-desc-${loc}`
        const dErr = errText(`description.${loc}`, MAX_DESCRIPTION)
        const desc = values.description[loc] ?? ''
        return (
          <div key={loc} className="flex flex-col gap-2">
            <label htmlFor={descId} className={labelCls}>
              {dyn('form.description_in', { language: dyn(`locale.${loc}`) })}
            </label>
            <textarea
              id={descId}
              lang={loc}
              rows={3}
              value={desc}
              aria-invalid={dErr !== null}
              aria-describedby={`${descId}-msg`}
              className={`${inputCls} py-2`}
              onChange={(e) => {
                update({ description: { ...values.description, [loc]: e.target.value } })
              }}
            />
            <p id={`${descId}-msg`} className={dErr !== null ? errorCls : helpCls}>
              {dErr ?? t('form.counter', { current: runeCount(desc), max: MAX_DESCRIPTION })}
            </p>
          </div>
        )
      })}

      {collapseExtras ? (
        <details>
          <summary className={`${labelCls} cursor-pointer`}>{t('form.more_settings')}</summary>
        <div className="mt-5 flex flex-col gap-5">{extras}</div>
        </details>
      ) : (
        extras
      )}
    </>
  )
}

/** Quiz oluşturma ve yarışma formları; açık düğmeyle kaydeder (quiz ayarları: `QuizAutosaveForm`). Doğrulama istemcide ve sunucu kodlarıyla yapılır. */
export function QuizForm({ initial, submitLabel, onSubmit, successText, collapseExtras = false }: QuizFormProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const [values, setValues] = useState<QuizFormValues>(initial)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const notify = useToast()
  const { dirty, reset } = useDirty(values)
  const [pending, setPending] = useState(false)
  const submitting = useRef(false)

  const submit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (submitting.current) return
    const errors = validateForm(values)
    setFieldErrors(errors)
    setServerError(null)
    if (Object.keys(errors).length > 0) return
    submitting.current = true
    setPending(true)
    try {
      await onSubmit({ ...values, defaultLocale: effectiveDefault(values) })
      reset(values)
      if (successText !== undefined) notify(successText)
    } catch (err) {
      setServerError(isApiError(err) ? err.code : 'unknown')
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  const summary = Object.keys(fieldErrors).length > 0 ? t('form.error.fix_fields') : serverError !== null ? errorText(i18n, serverError) : null

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        void submit(e)
      }}
    >
      <QuizFields
        values={values}
        errors={fieldErrors}
        collapseExtras={collapseExtras}
        onChange={(patch) => {
          setValues((v) => ({ ...v, ...patch }))
        }}
      />

      <div aria-live="assertive">
        {summary !== null && (
          <p role="alert" className={errorCls}>
            {summary}
          </p>
        )}
      </div>
      <UnsavedGuard dirty={dirty} />
      <div>
        <button type="submit" className={btnPrimary} disabled={pending}>
          {pending ? t('form.saving') : submitLabel}
        </button>
      </div>
    </form>
  )
}
