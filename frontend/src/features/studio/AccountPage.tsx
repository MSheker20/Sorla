import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'

import { isApiError } from '@/api/client'
import { LanguageSwitch } from '@/components/LanguageSwitch'

import { AccountPlan } from './AccountPlan'
import { AccountDevices } from './AccountDevices'
import { ConfirmInline } from './ConfirmInline'
import { errorText } from './errorText'
import { PageTitle } from './PageTitle'
import { passwordProblem } from './passwordRule'
import { changePassword, revokeAllSessions, studioKeys } from './studioApi'
import { btnPrimary, errorCls, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'

/** Rota: /studio/account — ad, paket, şifre değiştirme ve tüm oturumları iptal. */
export default function AccountPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { t: tc } = useTranslation()
  const qc = useQueryClient()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [fieldError, setFieldError] = useState<'weak_password' | 'password_too_heavy' | 'mismatch' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revokePassword, setRevokePassword] = useState('')
  const [revokeError, setRevokeError] = useState<string | null>(null)
  const [done, setDone] = useState<'password' | 'revoked' | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const weak = fieldError === 'weak_password' || fieldError === 'password_too_heavy'

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current) return
    setError(null)
    setDone(null)
    const problem = passwordProblem(next)
    if (problem !== null) {
      setFieldError(problem)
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
      void qc.invalidateQueries({ queryKey: studioKeys.devices() })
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
      void qc.invalidateQueries({ queryKey: studioKeys.devices() })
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

      <AccountPlan />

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
            aria-invalid={weak || error === 'weak_password'}
            aria-describedby="pw-new-help"
            className={`${inputCls} max-w-sm`}
            onChange={(e) => {
              setNext(e.target.value)
            }}
          />
          <p id="pw-new-help" className={weak ? errorCls : helpCls}>
            {weak ? errorText(i18n, fieldError) : t('account.password_rule')}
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
        <AccountDevices />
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
