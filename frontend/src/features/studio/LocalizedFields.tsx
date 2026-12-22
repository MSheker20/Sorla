import { useId, type JSX, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { Locale } from '@/api/types'

import type { Errors } from './contentLogic'
import { emphasisKeys } from './emphasis'
import { EmphasisBar } from './EmphasisBar'
import { studioText } from './errorText'
import { RichField } from './RichField'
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
  /** Kalın/italik düğmeleri ve Ctrl/⌘+B, I (PC §3.8). */
  rich?: boolean
  /** Sayaç ve kalın/italik düğmeleri çizilmez (soru metni: düğmeler kartın üst satırındadır). */
  bare?: boolean
  onFocus?: (fieldId: string) => void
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
  rich = false,
  bare = false,
  onFocus,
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
        const set = (next: string): void => {
          onChange({ ...values, [loc]: next })
        }
        const common = {
          id,
          lang: loc,
          value,
          disabled,
          'aria-invalid': code !== undefined,
          ...(onFocus !== undefined
            ? {
                onFocus: () => {
                  onFocus(id)
                },
              }
            : {}),
          'aria-describedby': `${id}-msg${describedBy === undefined ? '' : ` ${describedBy}`}`,
          onChange: (e: { target: { value: string } }) => {
            set(e.target.value)
          },
          ...(rich
            ? {
                onKeyDown: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                  emphasisKeys(e, set)
                },
              }
            : {}),
        }
        const label = studioText(i18n, labelKey, { ...labelVars, language: studioText(i18n, `locale.${loc}`) })
        return (
          <div key={loc} className="flex flex-col gap-2">
            <label htmlFor={id} className={labelClassName}>
              {label}
              {required && loc === defaultLocale ? ` (${t('form.required')})` : ''}
            </label>
            {rich ? (
              <RichField {...common} multiline={multiline} {...(multiline ? { rows } : {})} className={`${fieldClassName}${multiline ? ' py-2' : ''}`} />
            ) : multiline ? (
              <textarea {...common} rows={rows} className={`${fieldClassName} py-2`} />
            ) : (
              <input {...common} type="text" className={fieldClassName} />
            )}
            <div className="flex items-center gap-3">
              {rich && !bare && <EmphasisBar fieldId={id} label={label} onChange={set} />}
              <p id={`${id}-msg`} className={code !== undefined || count > max ? errorCls : bare ? 'sr-only' : helpCls}>
                {msg}
              </p>
            </div>
          </div>
        )
      })}
    </>
  )
}
