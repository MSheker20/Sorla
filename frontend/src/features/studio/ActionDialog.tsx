import { useRef, useState, type JSX, type ReactNode, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/Dialog'

import { ErrorAlert } from './ErrorAlert'
import { btnDanger, btnPrimary, btnSecondary } from './ui'

interface Props {
  title: string
  submitLabel: string
  danger?: boolean
  disabled?: boolean
  /** Hata fırlatırsa pencere ve girilenler kalır; çözülürse çağıran pencereyi kapatır. */
  onSubmit: () => Promise<void>
  onClose: () => void
  children: ReactNode
}

/** Tek işlemli pencere: çift gönderim engeli, hata duyurusu ve Vazgeç. */
export function ActionDialog({ title, submitLabel, danger = false, disabled = false, onSubmit, onClose, children }: Props): JSX.Element {
  const { t } = useTranslation('studio')
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const submit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current || disabled) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      await onSubmit()
    } catch (err) {
      setError(err)
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          void submit(e)
        }}
      >
        {children}
        <ErrorAlert error={error} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={danger ? btnDanger : btnPrimary} disabled={pending || disabled}>
            {submitLabel}
          </button>
          <button type="button" className={btnSecondary} onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
