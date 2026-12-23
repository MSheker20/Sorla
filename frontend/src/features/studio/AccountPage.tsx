import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import { LanguageSwitch } from '@/components/LanguageSwitch'

import { ConfirmInline } from './ConfirmInline'
import { errorText } from './errorText'
import { PageTitle } from './PageTitle'
import { changePassword, revokeAllSessions } from './studioApi'
import { btnPrimary, errorCls, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'

const MIN_LEN = 10
const MAX_LEN = 128
const MAX_BYTES = 72

/** Sunucu kuralının aynası (PC §8.2): 10–128 karakter, en çok 72 bayt. */
function weak(pw: string): boolean {
  return Array.from(pw).length < MIN_LEN || Array.from(pw).length > MAX_LEN || new TextEncoder().encode(pw).length > MAX_BYTES
}

/** Rota: /studio/account — şifre değiştirme ve tüm oturumları iptal (yönetici yönetimi 2f'ye ayrılacak). */
export default function AccountPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { t: tc } = useTranslation()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [fieldError, setFieldError] = useState<'weak' | 'mismatch' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revokePassword, setRevokePassword] = useState('')
  const [revokeError, setRevokeError] = useState<string | null>(null)
  const [done, setDone] = useState<'password' | 'revoked' | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current) return
    setError(null)
    setDone(null)
    if (weak(next)) {
      setFieldError('weak')
      return
    }
    if (next !== repeat) {
      setFieldError('mismatch')
      return
    }
    setFieldError(null)
    busy.current = true
    setPending(true)
    try {
      await changePassword(current, next)
      setDone('password')
      setNext('')
      setRepeat('')
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      setCurrent('')
      busy.current = false
      setPending(false)
    }
  }

  const onRevoke = async (): Promise<void> => {
    if (busy.current) return
    busy.current = true
    setRevokeError(null)
    setDone(null)
    try {
      await revokeAllSessions(revokePassword)
      setDone('revoked')
    } catch (err) {
      setRevokeError(isApiError(err) ? err.code : 'unknown')
    } finally {
      setRevokePassword('')
      busy.current = false
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageTitle>{t('account.title')}</PageTitle>

      <section aria-labelledby="pw-heading" className={`${panelCls} flex flex-col gap-3`}>
        <h2 id="pw-heading" className={headingCls}>
          {t('account.password_title')}
        </h2>
        <form
          className="flex flex-col gap-2"
          noValidate
          onSubmit={(e) => {
            void onSubmit(e)
          }}
        >
          <label htmlFor="pw-current" className={labelCls}>
            {t('account.current_password')}
          </label>
          <input
            id="pw-current"
            type="password"
            autoComplete="current-password"
            value={current}
            aria-invalid={error === 'wrong_password'}
            className={`${inputCls} max-w-sm`}
            onChange={(e) => {
              setCurrent(e.target.value)
            }}
          />
          <label htmlFor="pw-new" className={labelCls}>
            {t('account.new_password')}
          </label>
          <input
            id="pw-new"
            type="password"
            autoComplete="new-password"
            value={next}
            aria-invalid={fieldError === 'weak' || error === 'weak_password'}
            aria-describedby="pw-new-help"
            className={`${inputCls} max-w-sm`}
            onChange={(e) => {
              setNext(e.target.value)
            }}
          />
          <p id="pw-new-help" className={fieldError === 'weak' ? errorCls : helpCls}>
            {t('account.password_rule')}
          </p>
          <label htmlFor="pw-repeat" className={labelCls}>
            {t('account.repeat_password')}
          </label>
          <input
            id="pw-repeat"
            type="password"
            autoComplete="new-password"
            value={repeat}
            aria-invalid={fieldError === 'mismatch'}
            aria-describedby="pw-repeat-msg"
            className={`${inputCls} max-w-sm`}
            onChange={(e) => {
              setRepeat(e.target.value)
            }}
          />
          <p id="pw-repeat-msg" className={errorCls}>
            {fieldError === 'mismatch' ? t('account.mismatch') : ''}
          </p>
          <div aria-live="assertive">
            {error !== null && (
              <p role="alert" className={errorCls}>
                {errorText(i18n, error)}
              </p>
            )}
            {done === 'password' && (
              <p role="status" className="text-sm font-semibold text-ok">
                {t('account.password_changed')}
              </p>
            )}
          </div>
          <p id="pw-warning" className={helpCls}>
            {t('account.password_warning')}
          </p>
          <div>
            <button type="submit" aria-describedby="pw-warning" className={btnPrimary} disabled={pending || current === '' || next === ''}>
              {t('account.password_submit')}
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="lang-heading" className={`${panelCls} flex flex-col gap-3`}>
        <h2 id="lang-heading" className={headingCls}>
          {tc('language.switch_label')}
        </h2>
        <div>
          <LanguageSwitch />
        </div>
      </section>

      <section aria-labelledby="revoke-heading" className={`${panelCls} flex flex-col gap-3`}>
        <h2 id="revoke-heading" className={headingCls}>
          {t('account.sessions_title')}
        </h2>
        <p className={helpCls}>{t('account.revoke_help')}</p>
        <label htmlFor="revoke-password" className={labelCls}>
          {t('account.revoke_password')}
        </label>
        <input
          id="revoke-password"
          type="password"
          autoComplete="current-password"
          value={revokePassword}
          aria-invalid={revokeError === 'wrong_password'}
          className={`${inputCls} max-w-sm`}
          onChange={(e) => {
            setRevokePassword(e.target.value)
          }}
        />
        <div>
          <ConfirmInline
            disabled={revokePassword === ''}
            label={t('account.revoke')}
            message={t('account.revoke_confirm')}
            confirmLabel={t('account.revoke_yes')}
            onConfirm={() => {
              void onRevoke()
            }}
          />
        </div>
        <div aria-live="polite">
          {revokeError !== null && (
            <p role="alert" className={errorCls}>
              {errorText(i18n, revokeError)}
            </p>
          )}
          {done === 'revoked' && (
            <p role="status" className="text-sm font-semibold text-ok">
              {t('account.revoked')}
            </p>
          )}
        </div>
      </section>
    </div>
  )
}
