import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/Dialog'

import { btnDanger, btnSecondary } from './ui'

export interface Choice {
  label: string
  hint: string
  onSelect: () => void
}

interface ChoiceButtonProps {
  label: string
  title: string
  choices: readonly Choice[]
  disabled: boolean
}

/** Geri alınamayan bir eylemin düğmesi: basınca seçenekleri açıklamalarıyla sorar; seçim onay yerine geçer. */
export function ChoiceButton({ label, title, choices, disabled }: ChoiceButtonProps): JSX.Element {
  const { t } = useTranslation('host')
  const [open, setOpen] = useState(false)
  const close = (): void => {
    setOpen(false)
  }
  return (
    <>
      <button
        type="button"
        className={btnDanger}
        disabled={disabled}
        onClick={() => {
          setOpen(true)
        }}
      >
        {label}
      </button>
      {open && (
        <Dialog title={title} onClose={close} className="max-w-md">
          {choices.map((c) => (
            <button
              key={c.label}
              type="button"
              className={`${btnSecondary} flex min-h-14 flex-col items-start justify-center rounded-2! py-3 text-left whitespace-normal`}
              disabled={disabled}
              onClick={() => {
                close()
                c.onSelect()
              }}
            >
              <span className="font-bold">{c.label}</span>
              <span className="text-sm font-normal text-ink-muted">{c.hint}</span>
            </button>
          ))}
          <button type="button" className={btnSecondary} onClick={close}>
            {t('confirm.cancel')}
          </button>
        </Dialog>
      )}
    </>
  )
}
