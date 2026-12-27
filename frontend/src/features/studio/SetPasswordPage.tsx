import { useEffect, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import { consumeHashParam, hasAdminAccess } from '@/api/session'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { Wordmark } from '@/components/Wordmark'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useScreenChrome } from '@/hooks/useScreenChrome'

import { errorText } from './errorText'
import { passwordProblem } from './passwordRule'
import { getMe, redeemPasswordLink } from './studioApi'
import { btnPrimary, errorCls, helpCls, inputCls, labelCls } from './ui'

/**
 * Bu sekmede başka bir hesabın stüdyosu açık mı (ya da tarayıcı birini hatırlıyor mu)? Kayıt, bağlantının hesabına ait bütün oturumları düşürür: belirteç
 * hâlâ geçerliyse başkasınındır, değilse 401 ile zaten silinir.
 */
async function otherAccountOpen(): Promise<boolean> {
  if (!hasAdminAccess()) return false
  try {
    await getMe()
    return true
  } catch {
    return false
  }
}

/**
 * Rota: /set-password#t=<kod> — kişi şifresini tek kullanımlık bağlantıyla belirler (PC §3.2b). Kod okunur okunmaz
 * adresten silinir ve yalnız bellekte durur. İstek kimliksizdir: 401 bu sekmedeki stüdyo oturumunu düşürmez.
 */
export default function SetPasswordPage(): JSX.Element {
  useScreenChrome('home', 'system')
  const { t, i18n } = useTranslation('studio')
  usePageTitle(t('admin.set_password.title'))
  const navigate = useNavigate()
  const [token, setToken] = useState(() => consumeHashParam('t'))
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [otherOpen, setOtherOpen] = useState(false)
  const busy = useRef(false)

  // Sayfa açıkken aynı sekmeye yeni bağlantı yapıştırılırsa tarayıcı sayfayı yeniden yüklemez.
  useEffect(() => {
    const onHash = (): void => {
      const fresh = consumeHashParam('t')
      if (fresh === null) return
      setToken(fresh)
      setError(null)
      setOtherOpen(false)
    }
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('hashchange', onHash)
    }
  }, [])

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current || token === null) return
    const problem = passwordProblem(next)
    if (problem !== null) {
      setError(problem)
      return
    }
    if (next !== repeat) {
      setError('mismatch')
      return
    }
    setError(null)
    busy.current = true
    setPending(true)
    try {
      await redeemPasswordLink(token, next)
      if (await otherAccountOpen()) {
        setNext('')
        setRepeat('')
        setOtherOpen(true)
      } else await navigate('/studio', { replace: true })
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  const dead = token === null || error === 'invalid_ticket'
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 bg-paper p-4 text-ink">
      <div className="flex w-full max-w-md flex-col gap-4 rounded-2 border-(length:--bw-2) border-edge card-fade p-6 shadow-(--shadow-stamp)">
        <Wordmark className="self-start text-2xl" />
        <h1 className="text-2xl font-extrabold">{t('admin.set_password.title')}</h1>
        {otherOpen ? (
          <p role="status" className="font-semibold">
            {t('admin.set_password.other_open')}
          </p>
        ) : dead ? (
          <div role="alert" className="flex flex-col gap-2">
            <p className={errorCls}>{token === null ? t('admin.set_password.no_code') : errorText(i18n, 'invalid_ticket')}</p>
            <p className={helpCls}>{token === null ? t('admin.set_password.reopen') : t('admin.set_password.ask_new')}</p>
          </div>
        ) : (
          <form
            className="flex flex-col gap-3"
            noValidate
            onSubmit={(e) => {
              void onSubmit(e)
            }}
          >
            <label htmlFor="set-new" className={labelCls}>
              {t('account.new_password')}
            </label>
            <input
              id="set-new"
              type="password"
              autoComplete="new-password"
              value={next}
              aria-invalid={error === 'weak_password' || error === 'password_too_heavy'}
              aria-describedby="set-rule set-msg"
              className={inputCls}
              onChange={(e) => {
                setNext(e.target.value)
              }}
            />
            <p id="set-rule" className={helpCls}>
              {t('account.password_rule')}
            </p>
            <label htmlFor="set-repeat" className={labelCls}>
              {t('account.repeat_password')}
            </label>
            <input
              id="set-repeat"
              type="password"
              autoComplete="new-password"
              value={repeat}
              aria-invalid={error === 'mismatch'}
              aria-describedby="set-msg"
              className={inputCls}
              onChange={(e) => {
                setRepeat(e.target.value)
              }}
            />
            <div id="set-msg" aria-live="assertive">
              {error !== null && (
                <p role="alert" className={errorCls}>
                  {error === 'mismatch' ? t('account.mismatch') : errorText(i18n, error)}
                </p>
              )}
            </div>
            <button type="submit" className={btnPrimary} disabled={pending || next === '' || repeat === ''}>
              {t('admin.set_password.submit')}
            </button>
          </form>
        )}
      </div>
      <LanguageSwitch />
    </main>
  )
}
