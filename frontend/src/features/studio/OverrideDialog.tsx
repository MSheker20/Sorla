import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { AccountOverride, AdminAccount, Capability } from '@/api/types'
import { Dialog } from '@/components/Dialog'

import { capabilityValue, daysUntil, formatCapability, formatStorage, isNumberCapability, isOverQuota, localDate, parseLimit, PLANS } from './accountLimits'
import { ErrorAlert } from './ErrorAlert'
import { getSiteSettings, setOverride, studioKeys } from './studioApi'
import { useToast } from './toastContext'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls } from './ui'

const MAX_DAYS = 365
const MAX_REASON = 200

function dayFromNow(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return localDate(d)
}

/** Bir yetkinin istisnasını yazar (PC §8.2a); `current` etkin istisnadır, alanlar onunla dolu açılır. */
export function OverrideDialog({ account: a, capability, current, onClose }: { account: AdminAccount; capability: Capability; current: AccountOverride | undefined; onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const uid = useId()
  const limit = t(`limits.name.${capability}`)
  const numeric = isNumberCapability(capability)
  const storage = capability === 'media_quota_mb'
  const settings = useQuery({ queryKey: studioKeys.adminSettings(), queryFn: ({ signal }) => getSiteSettings(signal), retry: false, enabled: storage })
  const initial = capabilityValue(a.capabilities, capability)
  const inGB = storage && initial !== null && initial >= 1024 && initial % 1024 === 0

  const [on, setOn] = useState(initial === 1 ? '1' : '0')
  const [unlimited, setUnlimited] = useState(initial === null)
  const [amount, setAmount] = useState(initial === null ? '' : String(inGB ? initial / 1024 : initial))
  const [unit, setUnit] = useState<'MB' | 'GB'>(inGB ? 'GB' : 'MB')
  const [duration, setDuration] = useState(current?.expires_at == null ? '' : 'date')
  const [date, setDate] = useState(current?.expires_at == null ? '' : localDate(new Date(current.expires_at)))
  const [reason, setReason] = useState(current?.reason ?? '')
  const [invalid, setInvalid] = useState<'value' | 'date' | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const form = useRef<HTMLFormElement>(null)

  const parsed = !numeric ? Number(on) : capability === 'open_games' && unlimited ? null : parseLimit(capability, amount, unit)
  const badValue = parsed === null && !(capability === 'open_games' && unlimited)

  const fail = (field: 'value' | 'date'): void => {
    setInvalid(field)
    form.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus()
  }

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current) return
    setError(null)
    setInvalid(null)
    if (badValue) {
      fail('value')
      return
    }
    const days = duration === '' ? undefined : duration === 'date' ? daysUntil(date, new Date()) : Number(duration)
    if (days === null || (days !== undefined && (days < 1 || days > MAX_DAYS))) {
      fail('date')
      return
    }
    busy.current = true
    setPending(true)
    try {
      await setOverride(a.id, capability, { value: parsed, ...(days !== undefined && { expires_in_days: days }), ...(reason.trim() !== '' && { reason: reason.trim() }) })
      await qc.invalidateQueries({ queryKey: studioKeys.admin() })
      notify(t('admin.override.saved', { limit }))
      onClose()
    } catch (err) {
      setError(err)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <Dialog title={t('admin.override.title', { limit })} onClose={onClose}>
      <form
        ref={form}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          void onSubmit(e)
        }}
      >
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-value`} className={labelCls}>
            {t('admin.override.value')}
          </label>
          {capability === 'open_games' && (
            <select
              id={`${uid}-value`}
              data-autofocus
              className={inputCls}
              value={unlimited ? 'unlimited' : 'limited'}
              onChange={(e) => {
                setUnlimited(e.target.value === 'unlimited')
              }}
            >
              <option value="unlimited">{t('limits.unlimited')}</option>
              <option value="limited">{t('admin.override.limited')}</option>
            </select>
          )}
          {!numeric && (
            <select
              id={`${uid}-value`}
              data-autofocus
              className={inputCls}
              value={on}
              onChange={(e) => {
                setOn(e.target.value)
              }}
            >
              <option value="1">{t('limits.on')}</option>
              <option value="0">{t('limits.off')}</option>
            </select>
          )}
          {numeric && !(capability === 'open_games' && unlimited) && (
            <div className="flex gap-2">
              <input
                {...(capability === 'open_games' ? { 'aria-label': t('admin.override.limited') } : { id: `${uid}-value`, 'data-autofocus': true })}
                data-field="value"
                inputMode={storage ? 'decimal' : 'numeric'}
                autoComplete="off"
                value={amount}
                aria-invalid={invalid === 'value'}
                aria-describedby={`${uid}-value-msg ${uid}-value-help`}
                className={inputCls}
                onChange={(e) => {
                  setAmount(e.target.value)
                }}
              />
              {storage && (
                <select
                  aria-label={t('admin.override.unit')}
                  className={`${inputCls} max-w-24`}
                  value={unit}
                  onChange={(e) => {
                    setUnit(e.target.value === 'GB' ? 'GB' : 'MB')
                  }}
                >
                  <option>MB</option>
                  <option>GB</option>
                </select>
              )}
            </div>
          )}
          <p id={`${uid}-value-msg`} role="alert" className={`${errorCls} empty:-mt-2`}>
            {invalid === 'value' && numeric && t(`admin.override.bad_${capability}`)}
          </p>
          <p id={`${uid}-value-help`} className={helpCls}>
            {capability !== 'media_quota_mb'
              ? t('admin.override.plan_value', { value: formatCapability(i18n, capability, capabilityValue(PLANS[a.plan], capability)) })
              : settings.data !== undefined && t('admin.override.site_value', { value: formatStorage(i18n.language, settings.data.media_quota_mb) })}
          </p>
          <div aria-live="polite" className="empty:-mt-2">
            {storage && parsed !== null && isOverQuota(a.media_bytes, parsed) && (
              <p className="text-sm font-semibold text-warn">{t('admin.detail.over_quota', { size: formatStorage(i18n.language, a.media_bytes / 1024 ** 2) })}</p>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-duration`} className={labelCls}>
            {t('admin.override.duration')}
          </label>
          <select
            id={`${uid}-duration`}
            className={inputCls}
            value={duration}
            aria-describedby={`${uid}-duration-help`}
            onChange={(e) => {
              setDuration(e.target.value)
            }}
          >
            <option value="">{t('admin.override.permanent')}</option>
            <option value="7">{t('admin.override.days', { n: 7 })}</option>
            <option value="30">{t('admin.override.days', { n: 30 })}</option>
            <option value="date">{t('admin.override.until_date')}</option>
          </select>
          {duration === 'date' && (
            <>
              <label htmlFor={`${uid}-date`} className={labelCls}>
                {t('admin.override.date')}
              </label>
              <input
                id={`${uid}-date`}
                data-field="date"
                type="date"
                min={dayFromNow(1)}
                max={dayFromNow(MAX_DAYS)}
                value={date}
                aria-invalid={invalid === 'date'}
                aria-describedby={`${uid}-date-msg`}
                className={inputCls}
                onChange={(e) => {
                  setDate(e.target.value)
                }}
              />
              <p id={`${uid}-date-msg`} role="alert" className={`${errorCls} empty:-mt-2`}>
                {invalid === 'date' && t('admin.override.bad_date')}
              </p>
            </>
          )}
          <p id={`${uid}-duration-help`} className={helpCls}>
            {t('admin.override.replaces')}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-reason`} className={labelCls}>
            {t('admin.override.reason')}
          </label>
          <input
            id={`${uid}-reason`}
            maxLength={MAX_REASON}
            autoComplete="off"
            value={reason}
            aria-describedby={`${uid}-reason-help`}
            className={inputCls}
            onChange={(e) => {
              setReason(e.target.value)
            }}
          />
          <p id={`${uid}-reason-help`} className={helpCls}>
            {t('admin.override.reason_help')}
          </p>
        </div>
        <ErrorAlert error={error} />
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={btnPrimary} disabled={pending}>
            {t('admin.override.save')}
          </button>
          <button type="button" className={btnSecondary} onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
