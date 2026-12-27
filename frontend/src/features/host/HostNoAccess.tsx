import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import { hasAdminAccess } from '@/api/session'
import { NoticeLink, NoticePage } from '@/components/NoticePage'
import { usePageTitle } from '@/hooks/usePageTitle'

import { errorText } from '@/lib/errorText'
import { hostContinueFromAdmin } from './hostApi'
import { btnPrimary } from './ui'

/**
 * Tam ekran "Bu cihazın kumanda yetkisi yok" (DESIGN §5.2 Yetki): host token'ı yok, geçersiz ya da çıkarıldı.
 * Giriş alanı yoktur. Admin oturumu olan cihazda "Stüdyodan devam et" yeni host oturumu açar.
 */
export function HostNoAccess({ gameId, ticketInvalid = false }: { gameId?: string; ticketInvalid?: boolean }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  usePageTitle(t('tab'))
  const canContinue = gameId !== undefined && gameId !== '' && hasAdminAccess()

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
    <NoticePage title={ticketInvalid ? t('no_access.invalid_ticket') : t('no_access.title')}>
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
        <NoticeLink to="/studio">{t('no_access.studio')}</NoticeLink>
      </div>
    </NoticePage>
  )
}
