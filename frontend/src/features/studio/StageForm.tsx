import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Competition, Stage } from '@/api/types'

import {
  MAX_ADVANCE,
  MAX_STAGE_TITLE,
  stagePayload,
  stageValues,
  validateStage,
  type Errors,
  type StageFormValues,
} from './contentLogic'
import { UnsavedGuard } from './UnsavedChanges'
import { useDirty } from './useUnsavedChanges'
import { errorText, studioText } from './errorText'
import { LocalizedFields } from './LocalizedFields'
import { createStage, invalidateContent, patchStage, studioKeys } from './studioApi'
import { ANSWER_MODES } from './studioLogic'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls } from './ui'

interface StageFormProps {
  competition: Competition
  /** Yoksa yeni etap oluşturulur. */
  stage?: Stage
  scoringRules: readonly string[]
  /** Etabın sonda olup olmadığı (yeni etap sona eklenir). Sondaki etaptan ilerleme sorun sayılır. */
  isLast: boolean
  onDone: (saved: Stage) => void
  onCancel: () => void
}

/** Etap oluştur/düzenle formu. `pending` olmayan etapta yalnız ad değişir (PC §8.4). */
export function StageForm({ competition, stage, scoringRules, isLast, onDone, onCancel }: StageFormProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const locales = competition.content_locales
  const def = competition.default_locale
  const [values, setValues] = useState<StageFormValues>(() => stageValues(stage, scoringRules[0] ?? 'fixed'))
  const [errors, setErrors] = useState<Errors>({})
  const submitting = useRef(false)
  const { dirty } = useDirty(values)
  const locked = stage !== undefined && stage.status !== 'pending'
  const dyn = (key: string, opts?: Record<string, unknown>): string => studioText(i18n, key, opts)
  const patch = (p: Partial<StageFormValues>): void => {
    setValues((v) => ({ ...v, ...p }))
  }

  const save = useMutation({
    mutationFn: (v: StageFormValues) =>
      stage === undefined
        ? createStage(competition.id, stagePayload(v, locales, 'create'))
        : patchStage(stage.id, locked ? { title: stagePayload(v, locales, 'patch').title } : stagePayload(v, locales, 'patch')),
    onSuccess: async (saved) => {
      await invalidateContent(qc, competition.id, [studioKeys.stages(competition.id)])
      onDone(saved)
    },
    onSettled: () => {
      submitting.current = false
    },
  })

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault()
    if (submitting.current) return
    const found = validateStage(values, locales, def)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    submitting.current = true
    save.mutate(values)
  }

  const advanceErr = errors.advance
  const summary =
    Object.keys(errors).length > 0
      ? t('form.error.fix_fields')
      : save.isError
        ? errorText(i18n, isApiError(save.error) ? save.error.code : 'unknown')
        : null
  const ruleOptions = scoringRules.includes(values.scoringRule) ? scoringRules : [values.scoringRule, ...scoringRules]

  return (
    <form
      noValidate
      aria-label={stage === undefined ? t('stage.new') : t('stage.edit')}
      className="flex max-w-2xl flex-col gap-5 rounded-2 border-(length:--bw-1) border-line bg-paper-2 p-5"
      onSubmit={submit}
    >
      <UnsavedGuard dirty={dirty && !save.isSuccess} />
      <h2 className="text-lg font-bold">{stage === undefined ? t('stage.new') : t('stage.edit')}</h2>
      {locked && <p className={helpCls}>{t('stage.locked_note')}</p>}
      <LocalizedFields
        labelKey="stage.title_in"
        locales={locales}
        defaultLocale={def}
        values={values.title}
        onChange={(title) => {
          patch({ title })
        }}
        max={MAX_STAGE_TITLE}
        errorPrefix="title"
        errors={errors}
        required
      />

      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-mode`} className={labelCls}>
          {t('stage.answer_mode')}
        </label>
        <select
          id={`${uid}-mode`}
          className={`${inputCls} max-w-xs`}
          value={values.answerMode}
          disabled={locked}
          onChange={(e) => {
            const mode = ANSWER_MODES.find((m) => m === e.target.value)
            patch({ answerMode: mode ?? '' })
          }}
        >
          <option value="">{t('stage.inherit', { mode: dyn(`answer_mode.${competition.answer_mode}`) })}</option>
          {ANSWER_MODES.map((m) => (
            <option key={m} value={m}>
              {dyn(`answer_mode.${m}`)}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-rule`} className={labelCls}>
          {t('stage.scoring_rule')}
        </label>
        <select
          id={`${uid}-rule`}
          className={`${inputCls} max-w-xs`}
          value={values.scoringRule}
          disabled={locked}
          onChange={(e) => {
            patch({ scoringRule: e.target.value })
          }}
        >
          {ruleOptions.map((r) => (
            <option key={r} value={r}>
              {i18n.exists(`scoring_rule.${r}`, { ns: 'studio' }) ? dyn(`scoring_rule.${r}`) : r}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="flex flex-col gap-3" aria-describedby={`${uid}-adv-help`}>
        <legend className={labelCls}>{t('stage.progress')}</legend>
        <label className="flex min-h-10 items-center gap-2 text-md">
          <input
            type="checkbox"
            className="size-5 accent-accent"
            checked={values.advance}
            disabled={locked}
            onChange={(e) => {
              patch({ advance: e.target.checked })
            }}
          />
          {t('stage.advance_toggle')}
        </label>
        {values.advance && (
          <>
            <div className="flex flex-col gap-2">
              <label htmlFor={`${uid}-adv`} className={labelCls}>
                {t('stage.advance_count')}
              </label>
              <input
                id={`${uid}-adv`}
                type="text"
                inputMode="numeric"
                className={`${inputCls} max-w-32`}
                value={values.advanceCount}
                disabled={locked}
                aria-invalid={advanceErr !== undefined}
                aria-describedby={`${uid}-adv-msg`}
                onChange={(e) => {
                  patch({ advanceCount: e.target.value })
                }}
              />
              <p id={`${uid}-adv-msg`} className={advanceErr !== undefined ? errorCls : helpCls}>
                {advanceErr !== undefined ? dyn(`form.error.${advanceErr}`, { min: 1, max: MAX_ADVANCE }) : t('stage.advance_hint', { max: MAX_ADVANCE })}
              </p>
            </div>
            <label className="flex min-h-10 items-center gap-2 text-md">
              <input
                type="checkbox"
                className="size-5 accent-accent"
                checked={values.carry}
                disabled={locked}
                onChange={(e) => {
                  patch({ carry: e.target.checked })
                }}
              />
              {t('stage.carry_points')}
            </label>
          </>
        )}
        <p id={`${uid}-adv-help`} className={values.advance && isLast ? 'text-sm font-semibold text-warn' : helpCls}>
          {values.advance && isLast ? t('stage.advance_last_warning') : t('stage.progress_help')}
        </p>
      </fieldset>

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
