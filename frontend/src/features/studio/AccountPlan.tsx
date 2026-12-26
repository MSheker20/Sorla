import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { AdminUser, Capability } from '@/api/types'

import { activeOverride, CAPABILITIES, capabilityValue, formatCapability, isStorageFull, storageUse } from './accountLimits'
import { ErrorAlert } from './ErrorAlert'
import { formatDateTime } from './formatDate'
import { getMe, renameMe, studioKeys } from './studioApi'
import { useToast } from './toastContext'
import { btnPrimary, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'

/** Hesap sayfasının başındaki iki bölüm: ad ve (salt okunur) paket. */
export function AccountPlan(): JSX.Element | null {
  const me = useQuery({ queryKey: studioKeys.me(), queryFn: ({ signal }) => getMe(signal), retry: false, staleTime: 5 * 60_000 })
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
          aria-describedby="acc-name-msg"
          className={`${inputCls} max-w-sm`}
          onChange={(e) => {
            setDraft(e.target.value)
          }}
        />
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
  const full = used !== undefined && isStorageFull(used, caps.media_quota_mb)
  const note = (c: Capability): string => {
    const o = activeOverride(overrides, c)
    if (o === undefined) return ''
    return ` (${o.expires_at === null ? t('limits.special') : t('limits.until', { date: formatDateTime(i18n.language, o.expires_at) })})`
  }
  const reason = (c: Capability): string => activeOverride(overrides, c)?.reason ?? ''
  return (
    <section aria-labelledby="plan-heading" className={`${panelCls} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="plan-heading" className={headingCls}>
          {t('account.plan_title')}
        </h2>
        <span className="rounded-1 border-(length:--bw-1) border-edge px-2 text-sm font-bold">{t(`limits.plan.${plan}`)}</span>
      </div>
      <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        {CAPABILITIES.map((c) => (
          <div key={c} className="contents">
            <dt className="text-ink-muted">{t(`limits.name.${c}`)}</dt>
            <dd className="max-sm:mb-1">
              <span className="font-semibold">
                {c === 'media_quota_mb' && used !== undefined ? storageUse(i18n.language, used, caps.media_quota_mb) : formatCapability(i18n, c, capabilityValue(caps, c))}
              </span>
              <span className="text-ink-muted">{note(c)}</span>
              {reason(c) !== '' && <span className="block wrap-anywhere">{t('notify.reason', { reason: reason(c) })}</span>}
              {c === 'media_quota_mb' && used !== undefined && (
                <span aria-hidden="true" className="mt-2 block h-2 max-w-sm overflow-hidden rounded-pill bg-paper-2">
                  <span className={`block h-full ${full ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${String(full ? 100 : (used / (caps.media_quota_mb * 1024 ** 2)) * 100)}%` }} />
                </span>
              )}
              {c === 'media_quota_mb' && full && <span className="mt-1 block font-semibold text-warn">{t('account.storage_full')}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <p className={helpCls}>{t('limits.explore_note')}</p>
      <p className={helpCls}>{t('account.plan_help')}</p>
    </section>
  )
}
