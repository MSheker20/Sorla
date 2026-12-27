import { useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError, type ApiError } from '@/api/client'
import type { AccountRequest, AdminAccount, PasswordLink } from '@/api/types'
import { Dialog } from '@/components/Dialog'
import { Icon } from '@/components/Icon'

import { ErrorAlert } from './ErrorAlert'
import { formatDateTime } from './formatDate'
import { approveAccountRequest, createAccount, createPasswordLink, setAccountDisabled, studioKeys } from './studioApi'
import { useToast } from './toastContext'
import { btnDanger, btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls } from './ui'

/** Açık diyalog. Hesap kimlikle tutulur: diyalog açıkken tazelenen satırı (açık oyun sayısı) gösterir. */
export type AccountAction = { kind: 'create' } | { kind: 'approve'; request: AccountRequest } | { kind: 'link' | 'disable' | 'enable'; id: string }

/** Hesap değiştiren işlemin onayı: her seferinde site sahibinin kendi şifresini ister (PC §8.2a). */
export function AccountActionDialog({ action, account, onClose }: { action: AccountAction; account: AdminAccount | undefined; onClose: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const uid = useId()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<ApiError | 'unknown' | null>(null)
  const [link, setLink] = useState<PasswordLink | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const { kind } = action
  const code = error === null || error === 'unknown' ? error : error.code

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      if (action.kind === 'create') setLink(await createAccount({ email: email.trim(), name: name.trim() }, password))
      else if (action.kind === 'approve') setLink(await approveAccountRequest(action.request.id, password))
      else if (action.kind === 'link') setLink(await createPasswordLink(action.id, password))
      else {
        await setAccountDisabled(action.id, action.kind === 'disable', password)
        notify(t(`admin.${action.kind}.done`, { name: account?.name ?? '' }))
        onClose()
      }
    } catch (err) {
      setError(isApiError(err) ? err : 'unknown')
    } finally {
      busy.current = false
      setPending(false)
      void qc.invalidateQueries({ queryKey: studioKeys.admin() })
    }
  }

  if (link !== null) return <LinkDialog link={link} onClose={onClose} />

  const field = (id: 'email' | 'name' | 'password', value: string, set: (v: string) => void, invalid: boolean): JSX.Element => (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${uid}-${id}`} className={labelCls}>
        {t(`admin.field.${id}`)}
      </label>
      <input
        id={`${uid}-${id}`}
        type={id === 'name' ? 'text' : id}
        autoComplete={id === 'password' ? 'current-password' : 'off'}
        value={value}
        aria-invalid={invalid}
        aria-describedby={`${uid}-msg`}
        {...(id === (kind === 'create' ? 'name' : 'password') ? { 'data-autofocus': true } : {})}
        className={inputCls}
        onChange={(e) => {
          set(e.target.value)
        }}
      />
    </div>
  )

  return (
    <Dialog title={kind === 'create' ? t('admin.create') : t(`admin.${kind}.named`, { name: action.kind === 'approve' ? action.request.name : (account?.name ?? '') })} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          void onSubmit(e)
        }}
      >
        <p className={helpCls}>{kind === 'create' ? t('admin.create_help') : t(`admin.${kind}.help`)}</p>
        {action.kind === 'approve' && (
          <p className="text-sm wrap-anywhere">
            <strong>{action.request.name}</strong> · {action.request.email}
          </p>
        )}
        {kind === 'disable' && account !== undefined && account.open_game_count > 0 && (
          <p role="status" className="font-semibold text-warn">
            {t('admin.open_games', { count: account.open_game_count })}
          </p>
        )}
        {kind === 'create' && (
          <>
            {field('name', name, setName, code === 'invalid_name')}
            {field('email', email, setEmail, code === 'invalid_email' || code === 'email_taken')}
          </>
        )}
        {field('password', password, setPassword, code === 'wrong_password')}
        <div id={`${uid}-msg`}>
          {code === 'rate_limited' && error !== null && error !== 'unknown' ? (
            <p role="alert" className={errorCls}>
              {t('admin.rate_limited', { count: error.retryAfterSec ?? 60 })}
            </p>
          ) : (
            <ErrorAlert error={error} />
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            className={kind === 'disable' ? btnDanger : btnPrimary}
            disabled={pending || password === '' || (kind === 'create' && (email.trim() === '' || name.trim() === ''))}
          >
            {kind === 'create' ? t('admin.create') : t(`admin.${kind}.button`)}
          </button>
          <button type="button" className={btnSecondary} onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

/** Üretilen bağlantı yalnız burada görünür; sunucu yalnız özetini saklar. */
function LinkDialog({ link, onClose }: { link: PasswordLink; onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const input = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)

  const copy = async (): Promise<void> => {
    // Pano yalnız güvenli bağlamda (https/localhost) vardır.
    const clipboard = navigator.clipboard as Clipboard | undefined
    try {
      if (clipboard === undefined) throw new Error('no clipboard')
      await clipboard.writeText(link.url)
      setCopied('yes')
    } catch {
      setCopied('no')
      input.current?.select()
    }
  }

  return (
    <Dialog key="link" title={t('admin.link_ready')} onClose={onClose}>
      <p className={helpCls}>{t('admin.link_help', { date: formatDateTime(i18n.language, link.expires_at) })}</p>
      <label htmlFor={`${uid}-url`} className={labelCls}>
        {t('admin.field.link')}
      </label>
      <input id={`${uid}-url`} ref={input} readOnly value={link.url} className={inputCls} />
      <p role="status" className="text-sm font-semibold">
        {copied === null ? '' : copied === 'yes' ? t('admin.copied') : t('admin.copy_failed')}
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          data-autofocus
          className={btnPrimary}
          onClick={() => {
            void copy()
          }}
        >
          <Icon name="copy" />
          {t('admin.copy')}
        </button>
        <button type="button" className={btnSecondary} onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Dialog>
  )
}
