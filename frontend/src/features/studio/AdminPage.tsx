import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import type { AdminAccount, LiveGame, PlatformEvent } from '@/api/types'
import { Icon } from '@/components/Icon'
import { RELEASES } from '@/lib/changelog'

import { AccountActionDialog } from './AccountActionDialog'
import { AccountRequests } from './AccountRequests'
import { formatStorage, parseLimit, storageUse } from './accountLimits'
import { ErrorAlert } from './ErrorAlert'
import { studioText } from './errorText'
import { eventDetail } from './eventDetail'
import { Feedback } from './Feedback'
import { formatDateTime, formatRelative } from './formatDate'
import { LoadFailed } from './LoadFailed'
import { formatBytes } from './mediaLogic'
import { Removed, Reports } from './Moderation'
import { PageTitle } from './PageTitle'
import { SectionTabs } from './SectionTabs'
import { getSiteSettings, getSiteStatus, listAccountRequests, listAccounts, listFeedback, listLiveGames, listPlatformEvents, studioKeys, updateSiteSettings } from './studioApi'
import { useToast } from './toastContext'
import { btnPrimary, btnSecondary, errorCls, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'
import { useMe } from './useMe'

/** Canlı oyun listesi bu aralıkla tazelenir. */
const GAMES_POLL_MS = 15_000

/** Rota: /studio/admin — site sahibi (S50) bütün bölümleri, moderatör yalnız bildirimleri görür. Başka hesapta uçlar 404 döner. */
export default function AdminPage(): JSX.Element {
  const { t } = useTranslation('studio')
  const me = useMe()
  const moderator = me.data?.is_platform_owner !== true && me.data?.duty === 'moderator'
  return (
    <div className="flex flex-col gap-6">
      <PageTitle>{t('admin.title')}</PageTitle>
      {me.isPending ? (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      ) : moderator ? (
        <Reports owner={false} />
      ) : (
        <OwnerSections />
      )}
    </div>
  )
}

function OwnerSections(): JSX.Element {
  const { t } = useTranslation('studio')
  // Hesap listesi aynı zamanda yetki denetimidir: site sahibi olmayan 404 alır ve bölümler hiç çizilmez.
  const accounts = useQuery({ queryKey: studioKeys.adminAccounts(), queryFn: ({ signal }) => listAccounts(signal), retry: false })
  const requests = useQuery({ queryKey: studioKeys.adminRequests(), queryFn: ({ signal }) => listAccountRequests(signal), retry: false, enabled: accounts.data !== undefined })
  const feedback = useQuery({ queryKey: studioKeys.adminFeedback(), queryFn: ({ signal }) => listFeedback(signal), retry: false, enabled: accounts.data !== undefined })
  const unresolved = feedback.data?.filter((m) => m.resolved_at === null).length ?? 0
  const waiting = requests.data?.length ?? 0
  if (accounts.data === undefined) {
    if (accounts.isError) return <LoadFailed error={accounts.error} retry={() => void accounts.refetch()} />
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  return (
    <SectionTabs
      label={t('moderation.tabs')}
      tabs={[
        { id: 'hesaplar', label: t('admin.accounts'), content: <Accounts accounts={accounts.data} /> },
        { id: 'istekler', label: waiting > 0 ? t('admin.requests.tab_waiting', { n: waiting }) : t('admin.requests.tab'), content: <AccountRequests /> },
        { id: 'geri-bildirim', label: unresolved > 0 ? t('admin.feedback.tab_waiting', { n: unresolved }) : t('admin.feedback.tab'), content: <Feedback /> },
        { id: 'bildirilenler', label: t('moderation.tab.reports'), content: <Reports owner /> },
        { id: 'kaldirilanlar', label: t('moderation.tab.removed'), content: <Removed /> },
        {
          id: 'site',
          label: t('moderation.tab.site'),
          content: (
            <>
              <LiveGames />
              <Status />
              <Events />
            </>
          ),
        },
      ]}
    />
  )
}

function Accounts({ accounts }: { accounts: readonly AdminAccount[] }): JSX.Element {
  const { t } = useTranslation('studio')
  const [creating, setCreating] = useState(false)
  return (
    <section aria-labelledby="admin-accounts" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="admin-accounts" className={headingCls}>
          {t('admin.accounts')}
        </h2>
        <button
          type="button"
          className={btnPrimary}
          onClick={() => {
            setCreating(true)
          }}
        >
          <Icon name="plus" />
          {t('admin.create')}
        </button>
      </div>
      <ul aria-labelledby="admin-accounts" className="flex flex-col gap-4">
        {accounts.map((a) => (
          <AccountRow key={a.id} account={a} />
        ))}
      </ul>
      {creating && (
        <AccountActionDialog
          action={{ kind: 'create' }}
          account={undefined}
          onClose={() => {
            setCreating(false)
          }}
        />
      )}
    </section>
  )
}

function AccountRow({ account: a }: { account: AdminAccount }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const chip = 'rounded-1 border-(length:--bw-1) border-edge px-2 text-xs font-bold'
  return (
    <li className={`${panelCls} flex flex-wrap items-center gap-3`}>
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
        <h3 className="font-bold wrap-anywhere">{a.name}</h3>
        <p className="text-sm text-ink-muted wrap-anywhere">{a.email}</p>
        <p className="text-sm">
          {a.last_login_at === null ? t('admin.never_signed_in') : t('admin.last_login', { date: formatDateTime(i18n.language, a.last_login_at) })}
          {' · '}
          {t('admin.quizzes', { count: a.quiz_count })}
          {' · '}
          {t('admin.media', { size: storageUse(i18n.language, a.media_bytes, a.capabilities.media_quota_mb) })}
        </p>
      </div>
      <p className="flex flex-wrap gap-1.5">
        <span className={chip}>{t(`admin.status.${a.status}`)}</span>
        {a.duty !== 'member' && <span className={chip}>{t(`limits.duty.${a.duty}`)}</span>}
        <span className={chip}>{t(`limits.plan.${a.plan}`)}</span>
        {a.overrides.length > 0 && <span className={chip}>{t('admin.overrides', { count: a.overrides.length })}</span>}
      </p>
      <Link to={`/studio/admin/accounts/${a.id}`} className={btnSecondary} aria-label={t('admin.edit.named', { name: a.name })}>
        {t('admin.edit.button')}
      </Link>
    </li>
  )
}

function LiveGames(): JSX.Element {
  const { t } = useTranslation('studio')
  const games = useQuery({ queryKey: studioKeys.adminGames(), queryFn: ({ signal }) => listLiveGames(signal), retry: false, refetchInterval: GAMES_POLL_MS })
  return (
    <section aria-labelledby="admin-games" className={`${panelCls} flex flex-col gap-4`}>
      <h2 id="admin-games" className={headingCls}>
        {t('admin.games.title')}
      </h2>
      {games.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {games.isError && <LoadFailed error={games.error} retry={() => void games.refetch()} />}
      {games.data?.length === 0 && <p className={helpCls}>{t('admin.games.empty')}</p>}
      {(['playing', 'quiet'] as const).map((group) => {
        const rows = (games.data ?? []).filter((g) => g.playing === (group === 'playing'))
        return (
          rows.length > 0 && (
            <div key={group} className="flex flex-col gap-1">
              <h3 id={`admin-games-${group}`} className="text-sm font-bold">
                {t(`admin.games.${group}`)}
              </h3>
              <ul aria-labelledby={`admin-games-${group}`} className="flex flex-col divide-y divide-line">
                {rows.map((g) => (
                  <GameRow key={g.id} game={g} />
                ))}
              </ul>
            </div>
          )
        )
      })}
    </section>
  )
}

function GameRow({ game: g }: { game: LiveGame }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const phase = [t(`admin.games.state.${g.status === '' ? 'not_started' : g.status}`)]
  if (g.stage > 0) phase.push(t('admin.games.stage', { n: g.stage, total: g.stage_count }))
  // Eşitlik turunun sorusu etabın sayısına girmez.
  if (g.tiebreak) phase.push(t('admin.games.tiebreak'))
  else if (g.question > 0) phase.push(t('admin.games.question', { n: g.question, total: g.question_count }))
  return (
    <li className="flex flex-col gap-1 py-2 text-sm">
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <strong className="min-w-0 wrap-anywhere">{g.account_name}</strong>
        <span>{phase.join(' · ')}</span>
        <span className={g.host_connected ? 'font-semibold text-ok' : 'font-semibold text-warn'}>{t(g.host_connected ? 'admin.games.host_on' : 'admin.games.host_off')}</span>
      </p>
      <p className="text-ink-muted">
        {t('quizzes.teams', { count: g.team_count })}
        {' · '}
        {t('admin.games.started', { date: formatDateTime(i18n.language, g.started_at) })}
        {' · '}
        {t('admin.games.activity', { when: formatRelative(i18n.language, g.last_activity_at) })}
      </p>
    </li>
  )
}

function Status(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const status = useQuery({ queryKey: studioKeys.adminStatus(), queryFn: ({ signal }) => getSiteStatus(signal), retry: false })
  const s = status.data
  const yesNo = (v: boolean): string => t(v ? 'admin.site.yes' : 'admin.site.no')
  const rows: [string, string][] = []
  if (s !== undefined) {
    rows.push(
      [t('admin.site.version'), `${RELEASES[0]?.version ?? ''} (${s.version.slice(0, 7)})`],
      [t('admin.site.built'), formatDateTime(i18n.language, s.built_at)],
      [t('admin.site.disk'), s.disk === null ? '–' : t('admin.site.disk_value', { free: formatBytes(s.disk.free_bytes), total: formatBytes(s.disk.total_bytes) })],
      [t('admin.site.backup'), formatDateTime(i18n.language, s.last_backup?.finished_at)],
    )
    if (s.last_backup !== null) rows.push([t('admin.site.verified'), yesNo(s.last_backup.verified)], [t('admin.site.offsite'), yesNo(s.last_backup.offsite)])
  }
  return (
    <section aria-labelledby="admin-status" className={`${panelCls} flex flex-col gap-3`}>
      <h2 id="admin-status" className={headingCls}>
        {t('admin.site.title')}
      </h2>
      {status.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {status.isError && <LoadFailed error={status.error} retry={() => void status.refetch()} />}
      {s?.uploads_blocked === true && (
        <p role="alert" className="rounded-1 border-(length:--bw-1) border-warn p-3 font-semibold text-warn">
          {t('admin.site.uploads_blocked')}
        </p>
      )}
      {s?.backup_stale === true && (
        <p role="alert" className="font-semibold text-warn">
          {s.last_backup_success_at === null
            ? t('admin.site.backup_none')
            : t('admin.site.backup_old', { date: formatDateTime(i18n.language, s.last_backup_success_at) })}
        </p>
      )}
      <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-muted">{label}</dt>
            <dd className="font-semibold max-sm:mb-1">{value}</dd>
          </div>
        ))}
      </dl>
      <DefaultQuota />
    </section>
  )
}

/** Site varsayılanı: kendine özel değeri olmayan her hesabın depolama sınırı. */
function DefaultQuota(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const uid = useId()
  const settings = useQuery({ queryKey: studioKeys.adminSettings(), queryFn: ({ signal }) => getSiteSettings(signal), retry: false })
  const [draft, setDraft] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  if (settings.data === undefined) return settings.isError ? <LoadFailed error={settings.error} retry={() => void settings.refetch()} /> : <></>
  const current = settings.data.media_quota_mb
  const text = draft ?? String(current)

  const onSubmit = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    if (pending) return
    const mb = parseLimit('media_quota_mb', text, 'MB')
    setInvalid(mb === null)
    if (mb === null) {
      e.currentTarget.querySelector('input')?.focus()
      return
    }
    setPending(true)
    setError(null)
    try {
      await updateSiteSettings({ media_quota_mb: mb })
      // Kendi sınırı da değişmiş olabilir.
      await Promise.all([qc.invalidateQueries({ queryKey: studioKeys.admin() }), qc.invalidateQueries({ queryKey: studioKeys.me() })])
      setDraft(null)
      notify(t('admin.site.quota_saved', { value: formatStorage(i18n.language, mb) }))
    } catch (err) {
      setError(err)
    } finally {
      setPending(false)
    }
  }

  return (
    <form
      className="flex flex-col gap-2 border-t border-line pt-3"
      noValidate
      onSubmit={(e) => {
        void onSubmit(e)
      }}
    >
      <label htmlFor={uid} className={labelCls}>
        {t('admin.site.quota')}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={uid}
          inputMode="numeric"
          autoComplete="off"
          value={text}
          aria-invalid={invalid}
          aria-describedby={`${uid}-msg ${uid}-help`}
          className={`${inputCls} max-w-40`}
          onChange={(e) => {
            setDraft(e.target.value)
          }}
        />
        <button type="submit" className={btnSecondary} disabled={pending || text.trim() === String(current)}>
          {t('admin.site.quota_save')}
        </button>
      </div>
      {invalid && (
        <p id={`${uid}-msg`} role="alert" className={errorCls}>
          {t('admin.override.bad_media_quota_mb')}
        </p>
      )}
      <p id={`${uid}-help`} className={helpCls}>
        {t('admin.site.quota_help')}
      </p>
      <ErrorAlert error={error} />
    </form>
  )
}

function Events(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const events = useQuery({ queryKey: studioKeys.adminEvents(), queryFn: ({ signal }) => listPlatformEvents(signal), retry: false })
  return (
    <section aria-labelledby="admin-events" className={`${panelCls} flex flex-col gap-3`}>
      <h2 id="admin-events" className={headingCls}>
        {t('admin.events')}
      </h2>
      {events.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {events.isError && <LoadFailed error={events.error} retry={() => void events.refetch()} />}
      {events.data?.length === 0 && <p className={helpCls}>{t('admin.no_events')}</p>}
      {events.data !== undefined && events.data.length > 0 && (
        <ul aria-labelledby="admin-events" className="flex flex-col divide-y divide-line">
          {events.data.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2 text-sm">
              <time dateTime={e.created_at} className="text-ink-muted">
                {formatDateTime(i18n.language, e.created_at)}
              </time>
              <strong>{studioText(i18n, `admin.event.${e.action}`, { defaultValue: e.action })}</strong>
              <span className="min-w-0 wrap-anywhere">
                {e.account_name} ({e.account_email})
              </span>
              <EventDetail event={e} />
              <span className="text-ink-muted">
                {e.actor_name != null && `${t('admin.event_by', { name: e.actor_name })} · `}
                {t(`admin.source.${e.source}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Eski → yeni değer ve sebep; ayrıntısı olmayan işlemde boştur. */
function EventDetail({ event }: { event: PlatformEvent }): JSX.Element | null {
  const { i18n } = useTranslation('studio')
  const text = eventDetail(i18n, event)
  return text === '' ? null : <span className="min-w-0 wrap-anywhere">{text}</span>
}
