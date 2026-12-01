import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Competition } from '@/api/types'

import { ConfirmInline } from './ConfirmInline'
import { errorText } from './errorText'
import { clearHostPin, setHostPin, studioKeys } from './studioApi'
import { PIN_PATTERN } from './studioLogic'
import { btnPrimary, errorCls, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'

/**
 * Host PIN: yalnız gönderilir, geri gösterilmez (DESIGN §5.4). Alan her denemeden sonra temizlenir;
 * PIN state dışında hiçbir yerde (log, önbellek, URL) tutulmaz.
 */
export function HostPinPanel({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const queryClient = useQueryClient()
  const [pin, setPin] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<'set' | 'cleared' | null>(null)
  const submitting = useRef(false)
  const valid = PIN_PATTERN.test(pin)

  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: studioKeys.competition(c.id) }),
      queryClient.invalidateQueries({ queryKey: studioKeys.readiness(c.id) }),
    ])
  }

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (!valid || submitting.current) return
    submitting.current = true
    setPending(true)
    setError(null)
    setNotice(null)
    try {
      await setHostPin(c.id, pin)
      setNotice('set')
      await refresh()
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      setPin('')
      submitting.current = false
      setPending(false)
    }
  }

  const onClear = async (): Promise<void> => {
    if (submitting.current) return
    submitting.current = true
    setError(null)
    setNotice(null)
    try {
      await clearHostPin(c.id)
      setNotice('cleared')
      await refresh()
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      submitting.current = false
    }
  }

  return (
    <section aria-labelledby="pin-heading" className={`${panelCls} flex max-w-2xl flex-col gap-4`}>
      <h2 id="pin-heading" className={headingCls}>
        {t('pin.title')}
      </h2>
      <p className="text-sm font-semibold">{c.host_pin_set ? t('pin.state_set') : t('pin.state_unset')}</p>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          void onSubmit(e)
        }}
      >
        <label htmlFor="host-pin" className={labelCls}>
          {c.host_pin_set ? t('pin.new_label') : t('pin.label')}
        </label>
        <input
          id="host-pin"
          name="host-pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          value={pin}
          aria-describedby="host-pin-help host-pin-msg"
          aria-invalid={error === 'weak_pin' || error === 'validation_failed'}
          className={`${inputCls} max-w-xs font-mono tracking-[0.4em]`}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, ''))
          }}
        />
        <p id="host-pin-help" className={helpCls}>
          {t('pin.help')}
        </p>
        <div id="host-pin-msg" aria-live="assertive">
          {error !== null && (
            <p role="alert" className={errorCls}>
              {errorText(i18n, error)}
            </p>
          )}
          {notice !== null && error === null && (
            <p role="status" className="text-sm font-semibold text-ok">
              {t(notice === 'set' ? 'pin.saved' : 'pin.cleared')}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={btnPrimary} disabled={!valid || pending}>
            {c.host_pin_set ? t('pin.reset') : t('pin.set')}
          </button>
          {c.host_pin_set && (
            <ConfirmInline
              label={t('pin.clear')}
              message={t('pin.clear_confirm')}
              confirmLabel={t('pin.clear_yes')}
              onConfirm={() => {
                void onClear()
              }}
            />
          )}
        </div>
      </form>
    </section>
  )
}
