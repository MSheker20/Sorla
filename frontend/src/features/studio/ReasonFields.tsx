import { useId, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { MAX_NOTE, REASONS, type ReasonDraft } from './explore'
import { choiceCls, inputCls, labelCls, radioCls } from './ui'

/** Sebep listesi ve isteğe bağlı not: bildirme, kaldırma ve silmede aynıdır (X24). */
export function ReasonFields({ legend, value, onChange }: { legend: string; value: ReasonDraft; onChange: (v: ReasonDraft) => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  return (
    <>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className={`${labelCls} mb-2`}>{legend}</legend>
        {REASONS.map((r, i) => (
          <label key={r} className={`${choiceCls} text-sm font-semibold`}>
            <input
              type="radio"
              name={`${uid}-reason`}
              className={radioCls}
              {...(i === 0 && { 'data-autofocus': true })}
              checked={value.reason === r}
              onChange={() => {
                onChange({ ...value, reason: r })
              }}
            />
            {t(`explore.reason.${r}`)}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-note`} className={labelCls}>
          {t('explore.report.note')}
        </label>
        <textarea
          id={`${uid}-note`}
          rows={2}
          maxLength={MAX_NOTE}
          className={`${inputCls} py-2`}
          value={value.note}
          onChange={(e) => {
            onChange({ ...value, note: e.target.value })
          }}
        />
      </div>
    </>
  )
}
