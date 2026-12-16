import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { PairingTicket } from '@/api/types'
import { Dialog } from '@/components/Dialog'
import { QrCode } from '@/features/display/QrCode'

import { errorText } from '@/lib/errorText'
import { createPairingTicket } from './hostApi'
import { clockText, useSecondsLeft } from './useSecondsLeft'
import { btnPrimary, btnSecondary } from './ui'

interface PairDialogProps {
  /** Diğer (is_self olmayan) host cihazı sayısı; artınca telefon bağlanmış demektir. */
  otherDevices: number
  onClose: () => void
  onPaired: () => void
}

/** "Telefonu bağla": 2 dk'lık tek kullanımlık QR; yalnız diyalog açıkken çizilir (DESIGN §5.2). */
export function PairDialog({ otherDevices, onClose, onPaired }: PairDialogProps): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const [ticket, setTicket] = useState<PairingTicket | null>(null)
  const [error, setError] = useState<string | null>(null)
  const baseline = useRef(otherDevices)
  const requested = useRef(false)
  const left = useSecondsLeft(ticket?.expires_at ?? null)

  const load = useCallback(() => {
    setError(null)
    setTicket(null)
    createPairingTicket().then(setTicket, (err: unknown) => {
      setError(isApiError(err) ? err.code : 'unknown')
    })
  }, [])

  useEffect(() => {
    if (requested.current) return
    requested.current = true
    load()
  }, [load])

  useEffect(() => {
    if (otherDevices > baseline.current) onPaired()
  }, [otherDevices, onPaired])

  const expired = left === 0
  return (
    <Dialog title={t('pair.title')} onClose={onClose} className="max-w-md">
      <p className="text-sm text-ink-muted">{t('pair.hint')}</p>
      {error !== null && (
        <p role="alert" className="font-semibold text-bad">
          {errorText(i18n, error)}
        </p>
      )}
      {ticket !== null && (
        <div className="flex flex-col items-center gap-3">
          <QrCode
            value={ticket.pair_url}
            label={t('pair.qr_label')}
            className={`size-80 max-w-full ${expired ? 'opacity-30' : ''}`}
          />
          <p role="timer" className="font-mono text-lg font-bold">
            {expired ? t('pair.expired') : t('pair.expires_in', { time: clockText(left ?? 0) })}
          </p>
        </div>
      )}
      {ticket === null && error === null && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      <p className="text-sm font-semibold text-warn">{t('pair.warning')}</p>
      <div className="flex flex-wrap justify-end gap-3">
        {(expired || error !== null) && (
          <button type="button" className={btnPrimary} onClick={load}>
            {t('pair.regenerate')}
          </button>
        )}
        <button type="button" className={btnSecondary} onClick={onClose}>
          {t('pair.close')}
        </button>
      </div>
    </Dialog>
  )
}
