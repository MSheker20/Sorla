import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Competition } from '@/api/types'

import { ConfirmInline } from './ConfirmInline'
import { ErrorAlert } from './ErrorAlert'
import { errorText } from './errorText'
import { formatDateTime } from './formatDate'
import {
  createDisplayKey,
  listDisplayKeys,
  listHostSessions,
  revokeDisplayKey,
  revokeHostSession,
  studioKeys,
} from './studioApi'
import { useToast } from './toastContext'
import { btnPrimary, btnSecondary, errorCls, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'

/** Yarışma detayında erişim: display anahtarları ve açık host oturumları (PC §8.8). */
export function AccessPanel({ competition: c }: { competition: Competition }): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  return (
    <section aria-labelledby={`${uid}-h`} className={`${panelCls} flex flex-col gap-6`}>
      <h2 id={`${uid}-h`} className={headingCls}>
        {t('access.title')}
      </h2>
      <DisplayKeys competition={c} />
      <HostSessions competition={c} />
    </section>
  )
}

function LoadState({ query }: { query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown } }): JSX.Element | null {
  const { t, i18n } = useTranslation('studio')
  if (query.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className={errorCls}>{errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}</p>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            void query.refetch()
          }}
        >
          {t('status.retry')}
        </button>
      </div>
    )
  }
  return null
}

interface Created {
  id: string
  url: string
}

function DisplayKeys({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const notify = useToast()
  const query = useQuery({ queryKey: studioKeys.displayKeys(c.id), queryFn: () => listDisplayKeys(c.id), retry: false })
  const [label, setLabel] = useState('')
  // Ham adres yalnız bellekte (state) tutulur; depoya, adrese ya da konsola yazılmaz.
  const [created, setCreated] = useState<Created | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submitting = useRef(false)

  const revoke = useMutation({
    mutationFn: (id: string) => revokeDisplayKey(c.id, id),
    onSuccess: async () => {
      notify(t('access.key_revoked'))
      await qc.invalidateQueries({ queryKey: studioKeys.displayKeys(c.id) })
    },
    onError: async () => {
      await qc.invalidateQueries({ queryKey: studioKeys.displayKeys(c.id) })
    },
  })

  const create = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setPending(true)
    setError(null)
    try {
      const res = await createDisplayKey(c.id, label.trim())
      setCreated({ id: res.id, url: res.display_url })
      setLabel('')
      await qc.invalidateQueries({ queryKey: studioKeys.displayKeys(c.id) })
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  const copy = async (): Promise<void> => {
    if (created === null) return
    try {
      await navigator.clipboard.writeText(created.url)
      notify(t('access.copied'))
    } catch {
      setError('copy_failed')
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-md font-bold">{t('access.keys_title')}</h3>
      <p className={helpCls}>{t('access.keys_help')}</p>

      <form
        noValidate
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          void create(e)
        }}
      >
        <div className="flex min-w-48 flex-1 flex-col gap-2">
          <label htmlFor={`${uid}-label`} className={labelCls}>
            {t('access.key_label')}
          </label>
          <input
            id={`${uid}-label`}
            type="text"
            maxLength={200}
            className={inputCls}
            value={label}
            onChange={(e) => {
              setLabel(e.target.value)
            }}
          />
        </div>
        <button type="submit" className={btnPrimary} disabled={pending}>
          {pending ? t('form.saving') : t('access.key_create')}
        </button>
      </form>

      <div aria-live="assertive">
        {error !== null && (
          <p role="alert" className={errorCls}>
            {error === 'copy_failed' ? t('access.copy_failed') : errorText(i18n, error)}
          </p>
        )}
      </div>

      {created !== null && (
        <div role="group" aria-label={t('access.created_title')} className="flex flex-col gap-3 rounded-1 border-(length:--bw-1) border-ok p-4">
          <p className="font-semibold">{t('access.created_title')}</p>
          <p className={helpCls}>{t('access.created_help')}</p>
          <label htmlFor={`${uid}-url`} className="sr-only">
            {t('access.created_url')}
          </label>
          <input id={`${uid}-url`} type="text" readOnly value={created.url} className={`${inputCls} font-mono`} onFocus={(e) => { e.currentTarget.select() }} />
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                void copy()
              }}
            >
              {t('access.copy')}
            </button>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setCreated(null)
              }}
            >
              {t('access.created_done')}
            </button>
          </div>
        </div>
      )}

      <ErrorAlert error={revoke.error} />
      <LoadState query={query} />
      {query.isSuccess && query.data.length === 0 && <p className={helpCls}>{t('access.keys_empty')}</p>}
      {query.isSuccess && query.data.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('access.keys_list')}>
          {query.data.map((k) => {
            const name = k.label !== null && k.label !== '' ? k.label : t('access.key_unlabeled')
            return (
              <li key={k.id} className="flex flex-wrap items-center gap-3 rounded-1 border-(length:--bw-1) border-line bg-paper px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{name}</p>
                  <p className={helpCls}>
                    {t('access.created_at', { at: formatDateTime(i18n.language, k.created_at) })} ·{' '}
                    {t('access.last_seen', { at: k.last_seen_at === null ? t('access.never') : formatDateTime(i18n.language, k.last_seen_at) })}
                  </p>
                </div>
                <ConfirmInline
                  label={t('access.revoke_named', { name })}
                  message={t('access.key_revoke_confirm', { name })}
                  confirmLabel={t('access.revoke_yes')}
                  pending={revoke.isPending}
                  onConfirm={() => {
                    revoke.mutate(k.id)
                  }}
                />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function HostSessions({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const query = useQuery({ queryKey: studioKeys.hostSessions(c.id), queryFn: () => listHostSessions(c.id), retry: false })
  const revoke = useMutation({
    mutationFn: (id: string) => revokeHostSession(c.id, id),
    onSuccess: async () => {
      notify(t('access.host_revoked'))
      await qc.invalidateQueries({ queryKey: studioKeys.hostSessions(c.id) })
    },
    onError: async () => {
      await qc.invalidateQueries({ queryKey: studioKeys.hostSessions(c.id) })
    },
  })

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-md font-bold">{t('access.host_title')}</h3>
      <p className={helpCls}>{t('access.host_help')}</p>
      <ErrorAlert error={revoke.error} />
      <LoadState query={query} />
      {query.isSuccess && query.data.length === 0 && <p className={helpCls}>{t('access.host_empty')}</p>}
      {query.isSuccess && query.data.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('access.host_list')}>
          {query.data.map((h) => {
            const name = h.label !== null && h.label !== '' ? h.label : t('access.host_unlabeled')
            return (
              <li key={h.id} className="flex flex-wrap items-center gap-3 rounded-1 border-(length:--bw-1) border-line bg-paper px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{name}</p>
                  <p className={helpCls}>
                    {t('access.created_at', { at: formatDateTime(i18n.language, h.created_at) })} ·{' '}
                    {t('access.last_seen', { at: formatDateTime(i18n.language, h.last_seen_at) })} ·{' '}
                    {t('access.expires', { at: formatDateTime(i18n.language, h.expires_at) })}
                  </p>
                </div>
                <ConfirmInline
                  label={t('access.revoke_named', { name })}
                  message={t('access.host_revoke_confirm', { name })}
                  confirmLabel={t('access.revoke_yes')}
                  pending={revoke.isPending}
                  onConfirm={() => {
                    revoke.mutate(h.id)
                  }}
                />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
