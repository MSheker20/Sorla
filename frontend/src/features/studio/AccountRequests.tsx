import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { AccountRequest } from '@/api/types'

import { AccountActionDialog } from './AccountActionDialog'
import { ConfirmInline } from './ConfirmInline'
import { ErrorAlert } from './ErrorAlert'
import { formatDateTime, formatRelative } from './formatDate'
import { LoadFailed } from './LoadFailed'
import { listAccountRequests, rejectAccountRequest, studioKeys } from './studioApi'
import { useToast } from './toastContext'
import { btnPrimary, headingCls, helpCls, panelCls } from './ui'

/** Yönetim → İstekler: bekleyen hesap istekleri (yalnız site sahibi). */
export function AccountRequests(): JSX.Element {
  const { t } = useTranslation('studio')
  // Sekme her açıldığında yeniden okunur: bildirimden gelinince liste güncel olsun.
  const requests = useQuery({ queryKey: studioKeys.adminRequests(), queryFn: ({ signal }) => listAccountRequests(signal), retry: false, refetchOnMount: 'always' })
  // Diyalog satırda değil burada: onaylanan satır listeden düşse de bağlantı ekranda kalır.
  const [approving, setApproving] = useState<AccountRequest | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const focusHeading = (): void => {
    heading.current?.focus()
  }
  return (
    <section aria-labelledby="admin-requests" className="flex flex-col gap-4">
      <h2 id="admin-requests" ref={heading} tabIndex={-1} className={headingCls}>
        {t('admin.requests.title')}
      </h2>
      {requests.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {requests.isError && requests.data === undefined && <LoadFailed error={requests.error} retry={() => void requests.refetch()} />}
      {requests.data?.length === 0 && <p className={helpCls}>{t('admin.requests.empty')}</p>}
      {requests.data !== undefined && requests.data.length > 0 && (
        <ul aria-labelledby="admin-requests" className="flex flex-col gap-4">
          {requests.data.map((r) => (
            <RequestRow
              key={r.id}
              request={r}
              onApprove={() => {
                setApproving(r)
              }}
              onRejected={focusHeading}
            />
          ))}
        </ul>
      )}
      {approving !== null && (
        <AccountActionDialog
          action={{ kind: 'approve', request: approving }}
          account={undefined}
          onClose={() => {
            // Vazgeçilirse diyalog odağı açan düğmeye verir; satır gittiyse başlıkta kalır.
            focusHeading()
            setApproving(null)
          }}
        />
      )}
    </section>
  )
}

function RequestRow({ request: r, onApprove, onRejected }: { request: AccountRequest; onApprove: () => void; onRejected: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)

  const reject = async (): Promise<void> => {
    setPending(true)
    setError(null)
    try {
      await rejectAccountRequest(r.id)
      notify(t('admin.reject.done', { name: r.name }))
      await qc.invalidateQueries({ queryKey: studioKeys.admin() })
      onRejected()
    } catch (err) {
      setError(err)
      void qc.invalidateQueries({ queryKey: studioKeys.adminRequests() })
    } finally {
      setPending(false)
    }
  }

  return (
    <li className={`${panelCls} flex flex-col gap-3`}>
      <div className="flex flex-col gap-1">
        <h3 className="font-bold wrap-anywhere">{r.name}</h3>
        <p className="text-sm text-ink-muted wrap-anywhere">{r.email}</p>
        <p className="text-sm">
          {t(`account_request.place.${r.place}`)}
          {' · '}
          <time dateTime={r.created_at} title={formatDateTime(i18n.language, r.created_at)}>
            {formatRelative(i18n.language, r.created_at)}
          </time>
        </p>
        {r.note !== '' && <p className="text-sm whitespace-pre-line wrap-anywhere">{r.note}</p>}
        {r.email_taken && <p className="text-sm font-semibold text-warn">{t('admin.requests.email_taken')}</p>}
      </div>
      <div className="flex flex-wrap items-start gap-3">
        {!r.email_taken && (
          <button type="button" className={btnPrimary} aria-label={t('admin.approve.named', { name: r.name })} onClick={onApprove}>
            {t('admin.approve.button')}
          </button>
        )}
        <ConfirmInline
          label={t('admin.reject.button')}
          ariaLabel={t('admin.reject.named', { name: r.name })}
          message={t('admin.reject.help')}
          confirmLabel={t('admin.reject.confirm')}
          pending={pending}
          onConfirm={() => {
            void reject()
          }}
        />
      </div>
      <ErrorAlert error={error} />
    </li>
  )
}
