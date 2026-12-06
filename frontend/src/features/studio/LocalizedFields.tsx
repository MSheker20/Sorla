import { useId, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { Locale } from '@/api/types'

import type { Errors } from './contentLogic'
import { studioText } from './errorText'
import { runeCount } from './studioLogic'
import { errorCls, helpCls, inputCls, labelCls } from './ui'

interface LocalizedFieldsProps {
  /** `studio` anahtarı: `{{language}}` alır (örn. `question.text_in`). */
  labelKey: string
  locales: readonly Locale[]
  defaultLocale: Locale
  values: Record<string, string>
  onChange: (next: Record<string, string>) => void
  max: number
  /** Hata anahtarı öneki: alan hatası `${errorPrefix}.${locale}`. */
  errorPrefix: string
  errors: Errors
  multiline?: boolean
  rows?: number
  disabled?: boolean
  /** Varsayılan dil zorunlu mu (etiket "zorunlu" ekler). */
  required?: boolean
  /** `aria-describedby`'a eklenen ek yardım kimliği. */
  describedBy?: string
  /** Etiket anahtarına verilen ek değişkenler (örn. şık harfi). */
  labelVars?: Record<string, unknown>
  /** Verilirse yalnız bu dil gösterilir (editörün dil sekmesi). */
  only?: Locale
  /** Alan ve etiket sınıfı (varsayılan: ortak `inputCls`/`labelCls`). */
  fieldClassName?: string
  labelClassName?: string
}

/** Her içerik dili için bir metin alanı: etiket, rune sayacı, sunucu kurallarının istemci aynası hatası. */
export function LocalizedFields({
  labelKey,
  locales,
  defaultLocale,
  values,
  onChange,
  max,
  errorPrefix,
  errors,
  multiline = false,
  rows = 3,
  disabled = false,
  required = false,
  describedBy,
  labelVars,
  only,
  fieldClassName = inputCls,
  labelClassName = labelCls,
}: LocalizedFieldsProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  return (
    <>
      {locales.filter((loc) => only === undefined || loc === only).map((loc) => {
        const id = `${uid}-${loc}`
        const code = errors[`${errorPrefix}.${loc}`]
        const value = values[loc] ?? ''
        const count = runeCount(value.trim())
        const msg = code !== undefined ? studioText(i18n, `form.error.${code}`, { max }) : t('form.counter', { current: count, max })
        const common = {
          id,
          lang: loc,
          value,
          disabled,
          'aria-invalid': code !== undefined,
          'aria-describedby': `${id}-msg${describedBy === undefined ? '' : ` ${describedBy}`}`,
          onChange: (e: { target: { value: string } }) => {
            onChange({ ...values, [loc]: e.target.value })
          },
        }
        return (
          <div key={loc} className="flex flex-col gap-2">
            <label htmlFor={id} className={labelClassName}>
              {studioText(i18n, labelKey, { ...labelVars, language: studioText(i18n, `locale.${loc}`) })}
              {required && loc === defaultLocale ? ` (${t('form.required')})` : ''}
            </label>
            {multiline ? (
              <textarea {...common} rows={rows} className={`${fieldClassName} py-2`} />
            ) : (
              <input {...common} type="text" className={fieldClassName} />
            )}
            <p id={`${id}-msg`} className={code !== undefined || count > max ? errorCls : helpCls}>
              {msg}
            </p>
          </div>
        )
      })}
    </>
  )
}
