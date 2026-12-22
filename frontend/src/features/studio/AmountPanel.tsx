import { useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon } from '@/components/Icon'

import { amountText, readAmount, stepAmount, type AmountKind, type AmountRule } from './amount'
import { btnIcon, btnSecondary, errorCls, helpCls } from './ui'

interface Props {
  kind: AmountKind
  name: string
  rule: AmountRule
  value: number
  onChange: (n: number) => void
  /** Değerin altındaki bilgi satırı. */
  note: string
}

/** Süre ve Puan panelinin gövdesi: yazılabilen büyük değer, − / + (↑ / ↓) ve hazır değerler. */
export function AmountPanel({ kind, name, rule, value, onChange, note }: Props): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  // Yazılırken ham metin tutulur; geçerli oldukça değere işlenir, alandan çıkınca biçimli değere döner.
  const [draft, setDraft] = useState<string | null>(null)
  const read = draft === null ? value : readAmount(kind, draft)
  const valid = read !== null && read >= rule.min && read <= rule.max
  const text = (n: number): string => amountText(i18n, kind, n)
  const set = (n: number): void => {
    setDraft(null)
    onChange(n)
  }
  const step = (dir: -1 | 1): void => {
    set(stepAmount(kind, value, dir, rule))
  }
  const round = (dir: -1 | 1): JSX.Element => (
    <button
      type="button"
      className={`${btnIcon} size-14 shrink-0`}
      disabled={dir < 0 ? value <= rule.min : value >= rule.max}
      aria-label={t(dir < 0 ? 'amount.decrease' : 'amount.increase', { name })}
      onClick={() => {
        step(dir)
      }}
    >
      <Icon name={dir < 0 ? 'minus' : 'plus'} className="size-6" />
    </button>
  )
  return (
    <>
      <div className="mb-3 flex items-center gap-2.5">
        {round(-1)}
        <input
          type="text"
          inputMode={kind === 'points' ? 'numeric' : 'text'}
          autoComplete="off"
          aria-label={name}
          aria-invalid={!valid}
          aria-describedby={`${uid}-hint`}
          className="h-17 min-w-0 flex-1 rounded-2 border-(length:--bw-1) border-field-edge bg-field text-center text-3xl font-extrabold tracking-tight aria-[invalid=true]:border-bad"
          value={draft ?? text(value)}
          onFocus={(e) => {
            e.target.select()
          }}
          onBlur={() => {
            setDraft(null)
          }}
          onChange={(e) => {
            setDraft(e.target.value)
            const n = readAmount(kind, e.target.value)
            if (n !== null && n >= rule.min && n <= rule.max) onChange(n)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') setDraft(null)
            else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
              e.preventDefault()
              step(e.key === 'ArrowUp' ? 1 : -1)
            }
          }}
        />
        {round(1)}
      </div>
      <p id={`${uid}-hint`} aria-live="polite" className={`mb-3 min-h-5.5 text-center ${valid ? helpCls : errorCls}`}>
        {valid ? `${draft === null ? '' : `${text(read)}. `}${note}` : t(kind === 'time' ? 'amount.time_error' : 'amount.points_error', { min: text(rule.min), max: text(rule.max) })}
      </p>
      <div role="group" aria-label={t('amount.presets', { name })} className="flex flex-wrap justify-center gap-1.5">
        {rule.presets.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={n === value}
            className={`${btnSecondary} px-3.5 aria-pressed:border-transparent aria-pressed:bg-ink aria-pressed:text-paper`}
            onClick={() => {
              set(n)
            }}
          >
            {kind === 'points' ? n.toLocaleString(i18n.language) : text(n)}
          </button>
        ))}
        {kind === 'points' && value * 2 <= rule.max && (
          <button
            type="button"
            className={`${btnSecondary} px-3.5`}
            onClick={() => {
              set(value * 2)
            }}
          >
            {t('amount.double')}
          </button>
        )}
      </div>
    </>
  )
}
