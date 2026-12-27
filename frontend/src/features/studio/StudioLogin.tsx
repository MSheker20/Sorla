import { useEffect, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { Wordmark } from '@/components/Wordmark'
import { usePageTitle } from '@/hooks/usePageTitle'

import { AccountRequestForm } from './AccountRequestForm'
import { errorText } from './errorText'
import { adminLogin } from './studioApi'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls } from './ui'

function clock(sec: number): string {
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`
}

/** Hesap isteme formunu açan adres parçası; açılış sayfası buraya bağlanır. */
const REQUEST_HASH = '#hesap-iste'

/** Yönetici girişi (PC §8.2). Başarıda token oturuma yazılır; üst bileşen oturum değişimini izler. */
export function StudioLogin({ expired }: { expired: boolean }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  usePageTitle(t('section_name'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Kilit için kalan saniye yalnız görsel; karar sunucudadır (423 + Retry-After).
  const [lockSec, setLockSec] = useState(0)
  const submitting = useRef(false)
  // Kartın giriş mi istek formu mu gösterdiği adrestedir.
  const location = useLocation()
  const navigate = useNavigate()
  const asking = location.hash === REQUEST_HASH
  const askButton = useRef<HTMLButtonElement>(null)
  const returned = useRef(false)
  const showRequest = (open: boolean): void => {
    returned.current = !open
    // Yol korunur: giriş, derin bağlantıda da aynı kartı gösterir.
    void navigate({ pathname: location.pathname, search: location.search, hash: open ? REQUEST_HASH : '' }, { replace: true })
  }
  useEffect(() => {
    if (asking || !returned.current) return
    returned.current = false
    askButton.current?.focus()
  }, [asking])

  const locked = lockSec > 0
  useEffect(() => {
    if (!locked) return undefined
    const id = setInterval(() => {
      setLockSec((s) => Math.max(0, s - 1))
    }, 1000)
    return () => {
      clearInterval(id)
    }
  }, [locked])

  const canSubmit = email.trim() !== '' && password !== '' && !locked && !pending

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (!canSubmit || submitting.current) return
    submitting.current = true
    setPending(true)
    setError(null)
    try {
      await adminLogin(email.trim(), password, remember)
    } catch (err) {
      const code = isApiError(err) ? err.code : 'unknown'
      if (code === 'account_locked') {
        setLockSec(Math.max(1, Math.ceil(isApiError(err) ? (err.retryAfterSec ?? 0) : 0)))
      }
      setError(code)
      setPassword('')
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  let message: string | null = null
  if (error === 'account_locked') message = t('login.locked', { time: clock(lockSec) })
  else if (error !== null) message = errorText(i18n, error)

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 bg-paper p-4 text-ink">
      <div className="w-full max-w-md rounded-2 border-(length:--bw-2) border-edge card-fade p-6 shadow-(--shadow-stamp)">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2">
            <Wordmark className="text-2xl" />
            <span className="text-sm whitespace-nowrap text-ink-muted">{t('section_name')}</span>
          </p>
        </div>
        {asking ? (
          <AccountRequestForm
            onBack={() => {
              showRequest(false)
            }}
          />
        ) : (
          <>
            <h1 className="text-2xl font-extrabold">{t('login.title')}</h1>
            {expired && (
              <p role="status" className="mt-3 font-semibold text-warn">
                {t('login.expired')}
              </p>
            )}
            <form
              className="mt-5 flex flex-col gap-3"
              noValidate
              onSubmit={(e) => {
                void onSubmit(e)
              }}
            >
              <label htmlFor="studio-email" className={labelCls}>
                {t('login.email')}
              </label>
              <input
                id="studio-email"
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                aria-invalid={error === 'invalid_credentials'}
                aria-describedby="studio-login-msg"
                className={inputCls}
                onChange={(e) => {
                  setEmail(e.target.value)
                }}
              />
              <label htmlFor="studio-password" className={labelCls}>
                {t('login.password')}
              </label>
              <input
                id="studio-password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                aria-invalid={error === 'invalid_credentials'}
                aria-describedby="studio-login-msg"
                className={inputCls}
                onChange={(e) => {
                  setPassword(e.target.value)
                }}
              />
              <div>
                <label className="flex min-h-11 items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={remember}
                    aria-describedby="studio-remember-help"
                    onChange={(e) => {
                      setRemember(e.target.checked)
                    }}
                  />
                  {t('login.remember')}
                </label>
                <p id="studio-remember-help" className={helpCls}>
                  {t('login.remember_help')}
                </p>
              </div>
              <div id="studio-login-msg" aria-live="assertive">
                {message !== null && (
                  <p role="alert" className={errorCls}>
                    {message}
                  </p>
                )}
              </div>
              <button type="submit" className={btnPrimary} disabled={!canSubmit}>
                {pending ? t('login.submitting') : t('login.submit')}
              </button>
            </form>
            <div className="mt-5 flex flex-col gap-2 border-t-(length:--bw-2) border-line pt-4">
              <p className="text-center font-semibold">{t('login.no_account')}</p>
              <button
                ref={askButton}
                type="button"
                className={btnSecondary}
                onClick={() => {
                  showRequest(true)
                }}
              >
                {t('account_request.title')}
              </button>
            </div>
          </>
        )}
      </div>
      <LanguageSwitch />
    </main>
  )
}
