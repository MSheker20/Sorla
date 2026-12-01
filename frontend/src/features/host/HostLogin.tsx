import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type SyntheticEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { getHostPublic, hostLogin, isApiError } from '@/api/client'
import { themeLogoUrl, useThemeOverride } from '@/lib/theme'

import { errorText } from './errorText'
import { hostKeys } from './hostApi'
import { resolveTitle } from './hostLogic'
import { btnPrimary, inputCls } from './ui'

const PIN_PATTERN = /^\d{6,8}$/

function clock(sec: number): string {
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`
}

/** PIN formu (PC §9.3). Başarıda token oturuma yazılır; üst bileşen oturum değişimini izler. */
export function HostLogin({ competitionId }: { competitionId: string }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const [pin, setPin] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Kilit için kalan saniye: yalnız yerel görsel; karar sunucudadır (423 + Retry-After).
  const [lockSec, setLockSec] = useState(0)
  const submitting = useRef(false)

  const info = useQuery({
    queryKey: hostKeys.publicInfo(competitionId),
    queryFn: () => getHostPublic(competitionId),
    retry: false,
  })

  // Özel tema yalnız PIN ekranında (PC §9.3); panel açılınca söküm temizler.
  useThemeOverride(info.data?.theme)
  const logoUrl = themeLogoUrl(info.data?.theme)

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

  const valid = PIN_PATTERN.test(pin)

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (!valid || locked || submitting.current) return
    submitting.current = true
    setPending(true)
    setError(null)
    try {
      await hostLogin(competitionId, pin)
    } catch (err) {
      const code = isApiError(err) ? err.code : 'unknown'
      if (code === 'pin_locked') setLockSec(Math.max(1, Math.ceil(isApiError(err) ? (err.retryAfterSec ?? 0) : 0)))
      setError(code)
      setPin('')
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  const title = info.data ? resolveTitle(info.data.title, [i18n.language, 'tr', 'en']) : ''
  const notSet = error === 'host_pin_not_set' || info.data?.host_pin_set === false
  let message: string | null = null
  if (error === 'pin_locked') message = t('login.locked', { time: clock(lockSec) })
  else if (error === 'host_pin_not_set') message = t('login.pin_not_set')
  else if (error !== null) message = errorText(i18n, error)

  return (
    <main className="flex min-h-dvh items-center justify-center bg-paper p-4 text-ink">
      <div className="w-full max-w-md">
        {logoUrl !== null && <img src={logoUrl} alt="" className="mb-4 h-16 w-auto max-w-full object-contain" />}
        <p className="font-mono text-sm font-semibold text-ink-muted">Sorla</p>
        <h1 className="mt-2 text-2xl font-extrabold">{t('login.title')}</h1>
        {title !== '' && <p className="mt-1 text-ink-muted">{title}</p>}
        {info.isError && (
          <p role="alert" className="mt-4 text-bad">
            {errorText(i18n, isApiError(info.error) ? info.error.code : 'unknown')}
          </p>
        )}
        {!info.isError && (
          <form
            className="mt-5 flex flex-col gap-3"
            onSubmit={(e) => {
              void onSubmit(e)
            }}
          >
            <label htmlFor="host-pin" className="text-sm font-semibold">
              {t('login.pin_label')}
            </label>
            <input
              id="host-pin"
              name="pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              disabled={notSet}
              aria-describedby="host-pin-help"
              aria-invalid={error === 'invalid_pin'}
              className={`${inputCls} font-mono tracking-[0.4em]`}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, ''))
              }}
            />
            <p id="host-pin-help" className="text-sm text-ink-muted">
              {t('login.pin_help')}
            </p>
            <div aria-live="assertive">
              {message !== null && (
                <p role="alert" className="font-semibold text-bad">
                  {message}
                </p>
              )}
              {message === null && info.data?.host_pin_set === false && (
                <p role="alert" className="font-semibold text-warn">
                  {t('login.pin_not_set')}
                </p>
              )}
            </div>
            <button type="submit" className={btnPrimary} disabled={!valid || locked || pending || notSet}>
              {pending ? t('login.submitting') : t('login.submit')}
            </button>
          </form>
        )}
      </div>
    </main>
  )
}
