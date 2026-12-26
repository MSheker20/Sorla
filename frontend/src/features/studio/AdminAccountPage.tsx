import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'

import type { AccountOverride, AccountPatch, AccountPlan, AdminAccount, Capability } from '@/api/types'

import { AccountActionDialog, type AccountAction } from './AccountActionDialog'
import { activeOverride, CAPABILITIES, capabilityValue, formatCapability, formatStorage, isOverQuota, PLAN_KEYS, PLANS } from './accountLimits'
import { ErrorAlert } from './ErrorAlert'
import { formatDateTime } from './formatDate'
import { LoadFailed } from './LoadFailed'
import { OverrideDialog } from './OverrideDialog'
import { PageHeader } from './PageHeader'
import { getMe, listAccounts, removeOverride, studioKeys, updateAccount } from './studioApi'
import { useToast } from './toastContext'
import { btnDanger, btnPrimary, btnSecondary, errorCls, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'
import { UnsavedGuard } from './UnsavedChanges'

const CHOICE =
  'flex cursor-pointer items-start gap-3 rounded-1 border-(length:--bw-2) border-line p-3 has-checked:border-accent has-checked:bg-paper-2 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus'

/** Rota: /studio/admin/accounts/:accountId — hesabın adı, görevi, paketi ve istisnaları; yalnız site sahibi. */
export default function AdminAccountPage(): JSX.Element {
  const { t } = useTranslation('studio')
  const { accountId } = useParams()
  const accounts = useQuery({ queryKey: studioKeys.adminAccounts(), queryFn: ({ signal }) => listAccounts(signal), retry: false })
  const account = accounts.data?.find((a) => a.id === accountId)
  if (account !== undefined) return <Detail key={account.id} account={account} />
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('admin.title')} back="/studio/admin" backLabel={t('admin.detail.back')} />
      {accounts.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {accounts.isError && <LoadFailed error={accounts.error} retry={() => void accounts.refetch()} />}
      {accounts.isSuccess && (
        <p role="alert" className={errorCls}>
          {t('admin.detail.not_found')}
        </p>
      )}
    </div>
  )
}

function Detail({ account: a }: { account: AdminAccount }): JSX.Element {
  const { t } = useTranslation('studio')
  const qc = useQueryClient()
  const me = useQuery({ queryKey: studioKeys.me(), queryFn: ({ signal }) => getMe(signal), retry: false, staleTime: 5 * 60_000 })
  const [action, setAction] = useState<AccountAction | null>(null)
  const button = (kind: 'link' | 'disable' | 'enable', cls: string): JSX.Element => (
    <button
      type="button"
      className={cls}
      aria-label={t(`admin.${kind}.named`, { name: a.name })}
      onClick={() => {
        // Dondurma onayı güncel açık oyun sayısını söylesin.
        if (kind === 'disable') void qc.invalidateQueries({ queryKey: studioKeys.adminAccounts() })
        setAction({ kind, id: a.id })
      }}
    >
      {t(`admin.${kind}.button`)}
    </button>
  )
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHeader title={a.name} back="/studio/admin" backLabel={t('admin.detail.back')} sub={`${a.email} · ${t(`admin.status.${a.status}`)}`} />
      <AccountForm account={a} self={me.data?.id === a.id} />
      <section aria-labelledby="acc-limits" className={`${panelCls} flex flex-col gap-3`}>
        <h2 id="acc-limits" className={headingCls}>
          {t('admin.detail.limits')}
        </h2>
        <p className={helpCls}>{t('admin.detail.limits_help')}</p>
        <p className={helpCls}>{t('limits.explore_note')}</p>
        <ul aria-labelledby="acc-limits" className="flex flex-col divide-y divide-line">
          {CAPABILITIES.map((c) => (
            <LimitRow key={c} account={a} capability={c} />
          ))}
        </ul>
      </section>
      <section aria-labelledby="acc-sign-in" className={`${panelCls} flex flex-col gap-3`}>
        <h2 id="acc-sign-in" className={headingCls}>
          {t('admin.detail.sign_in')}
        </h2>
        <div className="flex flex-wrap gap-2">
          {a.status !== 'disabled' && button('link', btnSecondary)}
          {a.status === 'disabled' ? button('enable', btnSecondary) : me.data !== undefined && me.data.id !== a.id && button('disable', btnDanger)}
        </div>
      </section>
      {action !== null && (
        <AccountActionDialog
          action={action}
          account={a}
          onClose={() => {
            setAction(null)
          }}
        />
      )}
    </div>
  )
}

/** Ad, görev ve paket tek istekte kaydedilir. Yalnız dokunulan alanlar tutulur ki tazelenen satır eski değerle ezilmesin. */
function AccountForm({ account: a, self }: { account: AdminAccount; self: boolean }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const uid = useId()
  const [draft, setDraft] = useState<AccountPatch>({})
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)

  const name = draft.name ?? a.name
  const duty = draft.duty ?? a.duty
  const plan = draft.plan ?? a.plan
  const patch: AccountPatch = {
    ...(name.trim() !== a.name && { name: name.trim() }),
    ...(duty !== a.duty && { duty }),
    ...(plan !== a.plan && { plan }),
  }
  const dirty = Object.keys(patch).length > 0
  const planWins = activeOverride(a.overrides, 'media_quota_mb') === undefined

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current || !dirty) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      await updateAccount(a.id, patch)
      await Promise.all([qc.invalidateQueries({ queryKey: studioKeys.admin() }), self && qc.invalidateQueries({ queryKey: studioKeys.me() })])
      setDraft({})
      notify(t('admin.detail.saved'))
    } catch (err) {
      setError(err)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  const summary = (p: AccountPlan): string => {
    const c = PLANS[p]
    return [
      formatStorage(i18n.language, c.media_quota_mb),
      c.open_games === null ? t('limits.summary.open_games_unlimited') : t('limits.summary.open_games', { n: c.open_games }),
      t('limits.summary.teams', { n: c.teams_per_game }),
      ...(c.share ? [] : [t('limits.summary.no_share')]),
    ].join(' · ')
  }

  return (
    <form
      className="flex flex-col gap-6"
      noValidate
      onSubmit={(e) => {
        void onSubmit(e)
      }}
    >
      <section aria-labelledby={`${uid}-id`} className={`${panelCls} flex flex-col gap-3`}>
        <h2 id={`${uid}-id`} className={headingCls}>
          {t('admin.detail.identity')}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <label htmlFor={`${uid}-name`} className={labelCls}>
              {t('admin.field.name')}
            </label>
            <input
              id={`${uid}-name`}
              value={name}
              autoComplete="off"
              aria-invalid={name.trim() === ''}
              className={inputCls}
              onChange={(e) => {
                setDraft({ ...draft, name: e.target.value })
              }}
            />
          </div>
          <div className="flex flex-col gap-2">
            {self ? (
              <>
                <p className={labelCls}>{t('admin.detail.duty')}</p>
                <p className="flex min-h-11 items-center">{t('admin.detail.owner')}</p>
              </>
            ) : (
              <>
                <label htmlFor={`${uid}-duty`} className={labelCls}>
                  {t('admin.detail.duty')}
                </label>
                <select
                  id={`${uid}-duty`}
                  className={inputCls}
                  value={duty}
                  aria-describedby={`${uid}-duty-help`}
                  onChange={(e) => {
                    setDraft({ ...draft, duty: e.target.value === 'moderator' ? 'moderator' : 'member' })
                  }}
                >
                  <option value="member">{t('limits.duty.member')}</option>
                  <option value="moderator">{t('limits.duty.moderator')}</option>
                </select>
                <p id={`${uid}-duty-help`} className={helpCls}>
                  {t('admin.detail.duty_help')}
                </p>
              </>
            )}
          </div>
        </div>
      </section>
      <section aria-labelledby={`${uid}-plan`} className={`${panelCls} flex flex-col gap-3`}>
        <h2 id={`${uid}-plan`} className={headingCls}>
          {t('admin.detail.plan')}
        </h2>
        <div role="radiogroup" aria-labelledby={`${uid}-plan`} className="grid gap-3 sm:grid-cols-2">
          {PLAN_KEYS.map((p) => (
            <label key={p} className={CHOICE}>
              <input
                type="radio"
                name={`${uid}-plan`}
                className="mt-0.5 size-5 shrink-0 accent-accent"
                checked={plan === p}
                onChange={() => {
                  setDraft({ ...draft, plan: p })
                }}
              />
              <span className="flex flex-col gap-1">
                <span className="font-bold">{t(`limits.plan.${p}`)}</span>
                <span className={helpCls}>{summary(p)}</span>
              </span>
            </label>
          ))}
        </div>
        <div aria-live="polite" className="empty:-mt-3">
          {plan !== a.plan && planWins && isOverQuota(a.media_bytes, PLANS[plan].media_quota_mb) && <OverQuota account={a} />}
        </div>
      </section>
      <div className="-mt-3 flex flex-col items-start gap-3">
        <ErrorAlert error={error} />
        <UnsavedGuard dirty={dirty} />
        <button type="submit" className={btnPrimary} disabled={pending || !dirty || name.trim() === ''}>
          {t('admin.detail.save')}
        </button>
      </div>
    </form>
  )
}

function OverQuota({ account: a }: { account: AdminAccount }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  return <p className="text-sm font-semibold text-warn">{t('admin.detail.over_quota', { size: formatStorage(i18n.language, a.media_bytes / 1024 ** 2) })}</p>
}

/** Bir sınırın etkin değeri, kaynağı ve üstündeki istisnalar. */
function LimitRow({ account: a, capability }: { account: AdminAccount; capability: Capability }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  const edit = useRef<HTMLButtonElement>(null)
  const limit = t(`limits.name.${capability}`)
  const active = activeOverride(a.overrides, capability)
  const own = a.overrides.filter((o) => o.capability === capability)
  const kindOf = (o: AccountOverride): 'permanent' | 'temporary' => (o.expires_at === null ? 'permanent' : 'temporary')

  const remove = async (o: AccountOverride): Promise<void> => {
    setPending(true)
    setError(null)
    try {
      await removeOverride(a.id, capability, kindOf(o))
      await qc.invalidateQueries({ queryKey: studioKeys.admin() })
      notify(t('admin.detail.removed', { limit }))
      // "Kaldır" düğmesi satırıyla birlikte gider; odak boşa düşmesin.
      edit.current?.focus()
    } catch (err) {
      setError(err)
    } finally {
      setPending(false)
    }
  }

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="w-full text-sm font-bold sm:w-28">{limit}</h3>
        <p className="min-w-0 flex-1 basis-32">
          <strong>{formatCapability(i18n, capability, capabilityValue(a.capabilities, capability))}</strong>{' '}
          <span className={helpCls}>({t(`admin.detail.source.${active === undefined ? 'plan' : kindOf(active)}`)})</span>
        </p>
        <button
          ref={edit}
          type="button"
          className={btnSecondary}
          aria-label={t(active === undefined ? 'admin.detail.add_named' : 'admin.detail.change_named', { limit })}
          onClick={() => {
            setEditing(true)
          }}
        >
          {t(active === undefined ? 'admin.detail.add' : 'admin.detail.change')}
        </button>
      </div>
      {own.length > 0 && (
        <ul className="flex flex-col gap-2">
          {own.map((o) => (
            <li key={kindOf(o)} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-1 bg-paper-2 px-3 py-2 text-sm">
              <p className="min-w-0 flex-1 basis-32 wrap-anywhere">
                <strong>{formatCapability(i18n, capability, o.value)}</strong>
                {' · '}
                {o.expires_at === null ? t('admin.detail.permanent') : t('admin.detail.until', { date: formatDateTime(i18n.language, o.expires_at) })}
                {o.reason !== null && ` · ${t('admin.detail.reason', { reason: o.reason })}`}
              </p>
              <button
                type="button"
                className={btnSecondary}
                disabled={pending}
                aria-label={t(`admin.detail.remove_${kindOf(o)}`, { limit })}
                onClick={() => {
                  void remove(o)
                }}
              >
                {t('admin.detail.remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {capability === 'media_quota_mb' && isOverQuota(a.media_bytes, a.capabilities.media_quota_mb) && <OverQuota account={a} />}
      <ErrorAlert error={error} />
      {editing && (
        <OverrideDialog
          account={a}
          capability={capability}
          current={active}
          onClose={() => {
            setEditing(false)
          }}
        />
      )}
    </li>
  )
}
