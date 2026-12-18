import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/Dialog'

import { btnPrimary, btnSecondary } from './ui'

interface ConfirmDialogProps {
  title: string
  body: string
  yes: string
  onYes: () => void
  onClose: () => void
}

/** Tek soruluk onay; odak onay düğmesindedir. */
export function ConfirmDialog({ title, body, yes, onYes, onClose }: ConfirmDialogProps): JSX.Element {
  const { t } = useTranslation('host')
  return (
    <Dialog title={title} onClose={onClose} className="max-w-md">
      <p className="text-ink-muted">{body}</p>
      <button type="button" data-autofocus className={`${btnPrimary} min-h-12`} onClick={onYes}>
        {yes}
      </button>
      <button type="button" className={btnSecondary} onClick={onClose}>
        {t('confirm.cancel')}
      </button>
    </Dialog>
  )
}
