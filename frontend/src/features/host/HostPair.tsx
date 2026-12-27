import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import { consumeHashParam } from '@/api/session'

import { NoticeLink, NoticePage } from '@/components/NoticePage'
import { usePageTitle } from '@/hooks/usePageTitle'
import { errorText } from '@/lib/errorText'
import { HostNoAccess } from './HostNoAccess'
import { hostPair } from './hostApi'

/** `/host/pair#t=<bilet>`: bilet adres çubuğundan hemen silinir, tüketilir; başarıda host rotasına gidilir (PC §8.8). */
export function HostPair(): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const navigate = useNavigate()
  usePageTitle(t('tab'))
  // Başlatıcı bir kez okur ve hash'i temizler; yeniden render bileti kaybetmez.
  const [ticket] = useState(() => consumeHashParam('t'))
  const [error, setError] = useState<string | null>(ticket === null ? 'invalid_ticket' : null)
  const started = useRef(false)

  useEffect(() => {
    if (ticket === null || started.current) return
    started.current = true
    hostPair(ticket, t('pair.device_label')).then(
      (res) => {
        void navigate(`/host/${encodeURIComponent(res.game_id)}`, { replace: true })
      },
      (err: unknown) => {
        setError(isApiError(err) ? err.code : 'unknown')
      },
    )
  }, [ticket, navigate, t])

  if (error === 'invalid_ticket') return <HostNoAccess ticketInvalid />
  if (error !== null) {
    return (
      <NoticePage alert title={errorText(i18n, error)}>
        <p>{t('no_access.phone_hint')}</p>
        <NoticeLink to="/studio">{t('no_access.studio')}</NoticeLink>
      </NoticePage>
    )
  }
  return (
    <main className="flex min-h-dvh items-center justify-center bg-paper p-4 text-ink">
      <p role="status">{t('pair.connecting')}</p>
    </main>
  )
}
