import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { createDisplayKey, isApiError, listDisplayKeys, revokeDisplayKey } from '@/api/client'
import { QrCode } from '@/features/display/QrCode'

import { errorText } from './errorText'
import { btnDanger, btnPrimary, btnSecondary, headingCls, inputCls, panelCls } from './ui'

const keysQueryKey = ['host', 'display-keys'] as const

function codeOf(err: unknown): string {
  return isApiError(err) ? err.code : 'unknown'
}

/** Tam display adresi; ham anahtar yalnız bellekte (state) tutulur, hiçbir yere yazılmaz. */
function buildUrl(key: string): string {
  return `${window.location.origin}/display#k=${key}`
}

function fmtTime(iso: string | null, lang: string): string {
  if (iso === null) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(lang)
}

/** Host paneli "Display ekranı" bölümü: anahtar oluştur (adres bir kez gösterilir), listele, iptal et. */
export function DisplayKeys(): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const qc = useQueryClient()
  const [label, setLabel] = useState('')
  const [fresh, setFresh] = useState<{ id: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [revoking, setRevoking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const creating = useRef(false)

  const list = useQuery({ queryKey: keysQueryKey, queryFn: listDisplayKeys, retry: false })

  // gcTime 0: ham anahtar mutasyon önbelleğinde kalmaz; sonuç yalnız bileşen state'ine alınır.
  const create = useMutation({ mutationFn: (l: string) => createDisplayKey(l), gcTime: 0 })
  const revoke = useMutation({ mutationFn: (id: string) => revokeDisplayKey(id), gcTime: 0 })

  const onCreate = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (creating.current) return
    creating.current = true
    setError(null)
    setCopied(false)
    try {
      const res = await create.mutateAsync(label.trim())
      setFresh({ id: res.id, url: buildUrl(res.key) })
      setLabel('')
      await qc.invalidateQueries({ queryKey: keysQueryKey })
    } catch (err) {
      setError(codeOf(err))
    } finally {
      creating.current = false
    }
  }

  const onCopy = async (): Promise<void> => {
    if (fresh === null) return
    try {
      await navigator.clipboard.writeText(fresh.url)
      setCopied(true)
    } catch {
      setCopied(false)
      setError('clipboard_failed')
    }
  }

  const onRevoke = async (id: string): Promise<void> => {
    if (revoke.isPending) return
    setError(null)
    try {
      await revoke.mutateAsync(id)
      if (fresh?.id === id) setFresh(null)
      setRevoking(null)
      await qc.invalidateQueries({ queryKey: keysQueryKey })
    } catch (err) {
      setError(codeOf(err))
    }
  }

  return (
    <section aria-labelledby="display-keys-h" className={`${panelCls} flex flex-col gap-3`}>
      <h2 id="display-keys-h" className={headingCls}>
        {t('display_keys.title')}
      </h2>
      <p className="text-sm text-ink-muted">{t('display_keys.hint')}</p>

      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void onCreate(e)}>
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor="display-key-label" className="text-sm">
            {t('display_keys.label_field')}
          </label>
          <input
            id="display-key-label"
            className={inputCls}
            maxLength={60}
            autoComplete="off"
            value={label}
            onChange={(e) => {
              setLabel(e.target.value)
            }}
          />
        </div>
        <button type="submit" className={btnPrimary} disabled={create.isPending}>
          {create.isPending ? t('display_keys.creating') : t('display_keys.create')}
        </button>
      </form>

      {error !== null && (
        <p role="alert" className="text-bad">
          {error === 'clipboard_failed' ? t('display_keys.copy_failed') : errorText(i18n, error)}
        </p>
      )}

      {fresh !== null && (
        <div className="flex flex-col gap-3 rounded-1 border-(length:--bw-2) border-accent p-3" data-testid="fresh-key">
          <p className="font-semibold">{t('display_keys.once_warning')}</p>
          <div className="flex flex-wrap items-start gap-4">
            <QrCode value={fresh.url} label={t('display_keys.qr_label')} className="size-40 shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <label htmlFor="display-key-url" className="text-sm">
                {t('display_keys.url_label')}
              </label>
              <input
                id="display-key-url"
                readOnly
                className={`${inputCls} font-mono`}
                value={fresh.url}
                onFocus={(e) => {
                  e.currentTarget.select()
                }}
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnSecondary} onClick={() => void onCopy()}>
                  {t('display_keys.copy')}
                </button>
                <a className={btnSecondary} href={fresh.url} target="_blank" rel="noopener noreferrer">
                  {t('display_keys.open')}
                </a>
                <button
                  type="button"
                  className={btnSecondary}
                  onClick={() => {
                    setFresh(null)
                    setCopied(false)
                  }}
                >
                  {t('display_keys.hide')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <p role="status" className="sr-only">
        {copied ? t('display_keys.copied') : ''}
      </p>

      {list.error !== null && (
        <p aria-live="polite" className="text-bad">
          {errorText(i18n, codeOf(list.error))}
        </p>
      )}
      {list.data !== undefined && list.data.length === 0 && (
        <p className="text-sm text-ink-muted">{t('display_keys.empty')}</p>
      )}
      {list.data !== undefined && list.data.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('display_keys.list_label')}>
          {list.data.map((k) => (
            <li
              key={k.id}
              className="flex flex-wrap items-center gap-3 rounded-1 border-(length:--bw-1) border-line px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{k.label !== null && k.label !== '' ? k.label : t('display_keys.unnamed')}</p>
                <p className="font-mono text-xs text-ink-muted">
                  {t('display_keys.created', { time: fmtTime(k.created_at, i18n.language) })}
                  {' · '}
                  {k.last_seen_at === null
                    ? t('display_keys.never_used')
                    : t('display_keys.last_seen', { time: fmtTime(k.last_seen_at, i18n.language) })}
                </p>
              </div>
              {revoking === k.id ? (
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('display_keys.confirm_revoke')}>
                  <span className="text-sm">{t('display_keys.confirm_revoke')}</span>
                  <button
                    type="button"
                    className={btnDanger}
                    disabled={revoke.isPending}
                    onClick={() => void onRevoke(k.id)}
                  >
                    {t('display_keys.revoke_yes')}
                  </button>
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={revoke.isPending}
                    onClick={() => {
                      setRevoking(null)
                    }}
                  >
                    {t('display_keys.revoke_no')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={btnDanger}
                  onClick={() => {
                    setRevoking(k.id)
                  }}
                >
                  {t('display_keys.revoke')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
