import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { FeedbackMessage } from '@/api/types'
import { feedbackPageKey } from '@/features/feedback/feedbackPage'

import { ConfirmInline } from './ConfirmInline'
import { ErrorAlert } from './ErrorAlert'
import { formatDateTime, formatRelative } from './formatDate'
import { LoadFailed } from './LoadFailed'
import { deleteFeedback, listFeedback, resolveFeedback, studioKeys } from './studioApi'
import { useToast } from './toastContext'
import { btnPrimary, chipCls, headingCls, helpCls, panelCls } from './ui'

/** Yönetim → Geri bildirim: bekleyen ve son çözülen mesajlar (yalnız site sahibi, S75). */
export function Feedback(): JSX.Element {
  const { t } = useTranslation('studio')
  // Sekme her açıldığında yeniden okunur: bildirimden gelinince liste güncel olsun.
  const messages = useQuery({ queryKey: studioKeys.adminFeedback(), queryFn: ({ signal }) => listFeedback(signal), retry: false, refetchOnMount: 'always' })
  const heading = useRef<HTMLHeadingElement>(null)
  const focusHeading = (): void => {
    heading.current?.focus()
  }
  const waiting = messages.data?.filter((m) => m.resolved_at === null) ?? []
  const resolved = messages.data?.filter((m) => m.resolved_at !== null) ?? []
  return (
    <section aria-labelledby="admin-feedback" className="flex flex-col gap-4">
      <h2 id="admin-feedback" ref={heading} tabIndex={-1} className={headingCls}>
        {t('admin.feedback.waiting')}
      </h2>
      {messages.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {messages.isError && messages.data === undefined && <LoadFailed error={messages.error} retry={() => void messages.refetch()} />}
      {messages.data !== undefined && waiting.length === 0 && <p className={helpCls}>{t('admin.feedback.empty')}</p>}
      {waiting.length > 0 && (
        <ul aria-labelledby="admin-feedback" className="flex flex-col gap-4">
          {waiting.map((m) => (
            <Row key={m.id} message={m} onGone={focusHeading} />
          ))}
        </ul>
      )}
      {resolved.length > 0 && (
        <details>
          <summary id="admin-feedback-resolved" className="flex min-h-11 cursor-pointer items-center font-bold">
            {t('admin.feedback.resolved', { n: resolved.length })}
          </summary>
          <ul aria-labelledby="admin-feedback-resolved" className="mt-2 flex flex-col gap-4">
            {resolved.map((m) => (
              <Row key={m.id} message={m} onGone={focusHeading} />
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

function Row({ message: m, onGone }: { message: FeedbackMessage; onGone: () => void }): JSX.Element {
  const { t, i18n } = useTranslation(['studio', 'feedback'])
  const qc = useQueryClient()
  const notify = useToast()
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)

  const run = async (action: () => Promise<void>, done: string): Promise<void> => {
    setPending(true)
    setError(null)
    try {
      await action()
      notify(done)
      await qc.invalidateQueries({ queryKey: studioKeys.adminFeedback() })
      onGone()
    } catch (err) {
      setError(err)
      void qc.invalidateQueries({ queryKey: studioKeys.adminFeedback() })
    } finally {
      setPending(false)
    }
  }

  const page = feedbackPageKey(m.page)
  const context = [page === null ? m.page : t(`feedback:page.${page}`), m.version === '' ? '' : t('admin.feedback.version', { version: m.version }), m.device]
  return (
    <li className={`${panelCls} flex flex-col gap-3`}>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={chipCls}>{t(`feedback:kind.${m.kind}`)}</span>
          <h3 className="font-bold wrap-anywhere">{m.account_name}</h3>
          <time className="text-sm text-ink-muted" dateTime={m.created_at} title={formatDateTime(i18n.language, m.created_at)}>
            {formatRelative(i18n.language, m.created_at)}
          </time>
        </div>
        <p className="whitespace-pre-line wrap-anywhere">{m.message}</p>
        <p className="text-sm text-ink-muted wrap-anywhere" title={m.page}>
          {context.filter((x) => x !== '').join(' · ')}
        </p>
        {m.error !== '' && <p className="font-mono text-sm wrap-anywhere">{t('admin.feedback.error', { error: m.error })}</p>}
      </div>
      <div className="flex flex-wrap items-start gap-3">
        {m.resolved_at === null && (
          <button
            type="button"
            className={btnPrimary}
            disabled={pending}
            aria-label={t('admin.feedback.resolve_named', { name: m.account_name })}
            onClick={() => {
              void run(() => resolveFeedback(m.id), t('admin.feedback.resolve_done', { name: m.account_name }))
            }}
          >
            {t('admin.feedback.resolve')}
          </button>
        )}
        <ConfirmInline
          label={t('admin.feedback.delete')}
          ariaLabel={t('admin.feedback.delete_named', { name: m.account_name })}
          message={t('admin.feedback.delete_help')}
          confirmLabel={t('admin.feedback.delete_confirm')}
          pending={pending}
          onConfirm={() => {
            void run(() => deleteFeedback(m.id), t('admin.feedback.delete_done'))
          }}
        />
      </div>
      <ErrorAlert error={error} />
    </li>
  )
}
