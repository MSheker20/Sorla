import { useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'

import { errorText } from './errorText'
import { btnSecondary, errorCls } from './ui'

/** Kimlikli indirme düğmesi: çift tıklamaya karşı korumalı; hata düğmenin yanında duyurulur. */
export function DownloadButton({ label, action, ariaLabel }: { label: string; action: () => Promise<void>; ariaLabel?: string }): JSX.Element {
  const { i18n } = useTranslation('studio')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)

  const onClick = async (): Promise<void> => {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        className={btnSecondary}
        disabled={pending}
        aria-busy={pending}
        {...(ariaLabel !== undefined ? { 'aria-label': ariaLabel } : {})}
        onClick={() => {
          void onClick()
        }}
      >
        {label}
      </button>
      <div aria-live="assertive">
        {error !== null && (
          <p role="alert" className={errorCls}>
            {errorText(i18n, error)}
          </p>
        )}
      </div>
    </div>
  )
}
