import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { isApiError } from '@/api/client'
import { getToken } from '@/api/session'

import { errorText } from '@/lib/errorText'
import { hostContinueFromAdmin } from './hostApi'
import { btnPrimary, btnSecondary } from './ui'

/**
 * Tam ekran "Bu cihazın kumanda yetkisi yok" (DESIGN §5.2 Yetki): host token'ı yok, geçersiz ya da çıkarıldı.
 * Giriş alanı yoktur. Admin oturumu olan cihazda "Stüdyodan devam et" yeni host oturumu açar.
 */
export function HostNoAccess({ gameId, ticketInvalid = false }: { gameId?: string; ticketInvalid?: boolean }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canContinue = gameId !== undefined && gameId !== '' && getToken('admin') !== null

  const onContinue = (): void => {
    if (gameId === undefined || pending) return
    setPending(true)
    setError(null)
    hostContinueFromAdmin(gameId).then(
      () => {
        setPending(false)
      },
      (err: unknown) => {
        setPending(false)
        setError(isApiError(err) ? err.code : 'unknown')
      },
    )
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-paper p-4 text-ink">
      <div className="flex w-full max-w-md flex-col gap-4">
        <p className="font-mono text-sm font-semibold text-ink-muted">Sorla</p>
        <h1 className="text-2xl font-extrabold">{ticketInvalid ? t('no_access.invalid_ticket') : t('no_access.title')}</h1>
        <p>{t('no_access.phone_hint')}</p>
        {canContinue && <p className="text-ink-muted">{t('no_access.admin_hint')}</p>}
        {error !== null && (
          <p role="alert" className="font-semibold text-bad">
            {errorText(i18n, error)}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          {canContinue && (
            <button type="button" className={btnPrimary} disabled={pending} onClick={onContinue}>
              {t('no_access.continue')}
            </button>
          )}
          <Link to="/studio" className={btnSecondary}>
            {t('no_access.studio')}
          </Link>
        </div>
      </div>
    </main>
  )
}
