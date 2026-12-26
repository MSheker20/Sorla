import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { AdminUser, Capability } from '@/api/types'

import { activeOverride, capabilityValue, formatCapability, formatStorage, isStorageFull, MB, PLAN_CAPABILITIES, storageUse } from './accountLimits'
import { ErrorAlert } from './ErrorAlert'
import { formatDateTime } from './formatDate'
import { renameMe, studioKeys } from './studioApi'
import { useToast } from './toastContext'
import { btnPrimary, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'
import { useMe } from './useMe'

/** Hesap sayfasının başındaki bölümler: ad, (salt okunur) paket ve depolama. */
export function AccountPlan(): JSX.Element | null {
  const me = useMe()
  if (me.data === undefined) return null
  return (
    <>
      <NameForm name={me.data.name} />
      <PlanPanel me={me.data} />
    </>
  )
}

function NameForm({ name }: { name: string }): JSX.Element {
  const { t } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const value = draft ?? name
  const next = value.trim()

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current || next === '' || next === name) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      await renameMe(next)
      await qc.invalidateQueries({ queryKey: studioKeys.me() })
      setDraft(null)
      notify(t('account.name_changed'))
    } catch (err) {
      setError(err)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <section aria-labelledby="name-heading" className={`${panelCls} flex flex-col gap-3`}>
      <h2 id="name-heading" className={headingCls}>
        {t('account.name_title')}
      </h2>
      <form
        className="flex flex-col gap-2"
        noValidate
        onSubmit={(e) => {
          void onSubmit(e)
        }}
      >
        <label htmlFor="acc-name" className={labelCls}>
          {t('account.name')}
        </label>
        <input
          id="acc-name"
          autoComplete="organization"
          value={value}
          aria-invalid={next === '' || error !== null}
          aria-describedby="acc-name-help acc-name-msg"
          className={`${inputCls} max-w-sm`}
          onChange={(e) => {
            setDraft(e.target.value)
          }}
        />
        <p id="acc-name-help" className={helpCls}>
          {t('account.name_help')}
        </p>
        <div id="acc-name-msg">
          <ErrorAlert error={error} />
        </div>
        <div>
          <button type="submit" className={btnPrimary} disabled={pending || next === '' || next === name}>
            {t('account.name_submit')}
          </button>
        </div>
      </form>
    </section>
  )
}

function PlanPanel({ me }: { me: AdminUser }): JSX.Element | null {
  const { t, i18n } = useTranslation('studio')
  const { plan, capabilities: caps, media_bytes: used, overrides = [] } = me
  if (plan === undefined || caps === undefined) return null
  const quota = caps.media_quota_mb
  const full = used !== undefined && isStorageFull(used, quota)
  const row = (c: Capability, value: string): JSX.Element => {
    const o = activeOverride(overrides, c)
    return (
      <>
        <span className="font-semibold">{value}</span>
        {o !== undefined && (
          <span className="text-ink-muted">{` (${o.expires_at === null ? t('limits.special') : t('limits.until', { date: formatDateTime(i18n.language, o.expires_at) })})`}</span>
        )}
        {o?.reason != null && o.reason !== '' && <span className="block wrap-anywhere">{t('notify.reason', { reason: o.reason })}</span>}
      </>
    )
  }
  return (
    <>
      <section aria-labelledby="plan-heading" className={`${panelCls} flex flex-col gap-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="plan-heading" className={headingCls}>
            {t('account.plan_title')}
          </h2>
          <span className="rounded-1 border-(length:--bw-1) border-edge px-2 text-sm font-bold">{t(`limits.plan.${plan}`)}</span>
        </div>
        <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
          {PLAN_CAPABILITIES.map((c) => (
            <div key={c} className="contents">
              <dt className="text-ink-muted">{t(`limits.name.${c}`)}</dt>
              <dd className="max-sm:mb-1">{row(c, formatCapability(i18n, c, capabilityValue(caps, c)))}</dd>
            </div>
          ))}
        </dl>
        <p className={helpCls}>{t('account.plan_help')}</p>
      </section>
      <section aria-labelledby="storage-heading" className={`${panelCls} flex flex-col gap-3`}>
        <h2 id="storage-heading" className={headingCls}>
          {t('limits.name.media_quota_mb')}
        </h2>
        <p className="text-sm">{row('media_quota_mb', used === undefined ? formatStorage(i18n.language, quota) : storageUse(i18n.language, used, quota))}</p>
        {used !== undefined && (
          <span aria-hidden="true" className="block h-2 max-w-sm overflow-hidden rounded-pill bg-paper-2">
            <span className={`block h-full ${full ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${String(full ? 100 : (used / (quota * MB)) * 100)}%` }} />
          </span>
        )}
        {full && <p className="text-sm font-semibold text-warn">{t('account.storage_full')}</p>}
      </section>
    </>
  )
}
