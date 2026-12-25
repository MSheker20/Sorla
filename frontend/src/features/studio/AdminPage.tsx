import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError, type ApiError } from '@/api/client'
import type { AdminAccount, LiveGame, PasswordLink } from '@/api/types'
import { Dialog } from '@/components/Dialog'
import { Icon } from '@/components/Icon'
import { RELEASES } from '@/lib/changelog'

import { ErrorAlert } from './ErrorAlert'
import { formatDateTime, formatRelative } from './formatDate'
import { formatBytes } from './mediaLogic'
import { PageTitle } from './PageTitle'
import {
  createAccount,
  createPasswordLink,
  getMe,
  getSiteStatus,
  listAccounts,
  listLiveGames,
  listPlatformEvents,
  setAccountDisabled,
  studioKeys,
} from './studioApi'
import { useToast } from './toastContext'
import { btnDanger, btnPrimary, btnSecondary, errorCls, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'

/** Canlı oyun listesi bu aralıkla tazelenir. */
const GAMES_POLL_MS = 15_000

/** Açık diyalog. Hesap kimlikle tutulur: diyalog açıkken tazelenen satırı (açık oyun sayısı) gösterir. */
type Action = { kind: 'create' } | { kind: 'link' | 'disable' | 'enable'; id: string }

/** Rota: /studio/admin — yalnız site sahibi (S50). Başka hesapta uçlar 404 döner ve sayfa bunu gösterir. */
export default function AdminPage(): JSX.Element {
  const { t } = useTranslation('studio')
  const qc = useQueryClient()
  const accounts = useQuery({ queryKey: studioKeys.adminAccounts(), queryFn: ({ signal }) => listAccounts(signal), retry: false })
  const [action, setAction] = useState<Action | null>(null)

  const open = (next: Action): void => {
    // Dondurma onayı güncel açık oyun sayısını söylesin.
    if (next.kind === 'disable') void qc.invalidateQueries({ queryKey: studioKeys.adminAccounts() })
    setAction(next)
  }

  return (
    <div className="flex flex-col gap-6">
      <PageTitle>{t('admin.title')}</PageTitle>
      {accounts.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {accounts.isError && <Failed error={accounts.error} retry={() => void accounts.refetch()} />}
      {accounts.data !== undefined && (
        <>
          <section aria-labelledby="admin-accounts" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="admin-accounts" className={headingCls}>
                {t('admin.accounts')}
              </h2>
              <button
                type="button"
                className={btnPrimary}
                onClick={() => {
                  open({ kind: 'create' })
                }}
              >
                <Icon name="plus" />
                {t('admin.create')}
              </button>
            </div>
            <ul aria-labelledby="admin-accounts" className="flex flex-col gap-4">
              {accounts.data.map((a) => (
                <AccountRow key={a.id} account={a} onAction={open} />
              ))}
            </ul>
          </section>
          <LiveGames />
          <Status />
          <Events />
        </>
      )}
      {action !== null && (
        <ActionDialog
          action={action}
          account={action.kind === 'create' ? undefined : accounts.data?.find((a) => a.id === action.id)}
          onClose={() => {
            setAction(null)
          }}
        />
      )}
    </div>
  )
}

function Failed({ error, retry }: { error: Error; retry: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  return (
    <div className="flex flex-col items-start gap-3">
      <ErrorAlert error={error} />
      {!(isApiError(error) && error.status === 404) && (
        <button type="button" className={btnSecondary} onClick={retry}>
          {t('status.retry')}
        </button>
      )}
    </div>
  )
}

function AccountRow({ account: a, onAction }: { account: AdminAccount; onAction: (action: Action) => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const me = useQuery({ queryKey: studioKeys.me(), queryFn: ({ signal }) => getMe(signal), retry: false, staleTime: 5 * 60_000 })
  const button = (kind: 'link' | 'disable' | 'enable', cls: string): JSX.Element => (
    <button
      type="button"
      className={cls}
      aria-label={t(`admin.${kind}.named`, { name: a.name })}
      onClick={() => {
        onAction({ kind, id: a.id })
      }}
    >
      {t(`admin.${kind}.button`)}
    </button>
  )
  return (
    <li className={`${panelCls} flex flex-col gap-3`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h3 className="min-w-0 font-bold wrap-anywhere">{a.name}</h3>
        <p className="min-w-0 text-sm text-ink-muted wrap-anywhere">{a.email}</p>
        <span className="rounded-1 border-(length:--bw-1) border-edge px-2 text-xs font-bold uppercase">{t(`admin.status.${a.status}`)}</span>
      </div>
      <p className="text-sm">
        {a.last_login_at === null ? t('admin.never_signed_in') : t('admin.last_login', { date: formatDateTime(i18n.language, a.last_login_at) })}
        {' · '}
        {t('admin.quizzes', { count: a.quiz_count })}
        {' · '}
        {t('admin.media', { size: formatBytes(a.media_bytes) })}
      </p>
      <div className="flex flex-wrap gap-2">
        {a.status !== 'disabled' && button('link', btnSecondary)}
        {a.status === 'disabled' ? button('enable', btnSecondary) : me.data !== undefined && me.data.id !== a.id && button('disable', btnDanger)}
      </div>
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
      {games.isError && <Failed error={games.error} retry={() => void games.refetch()} />}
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
      {status.isError && <Failed error={status.error} retry={() => void status.refetch()} />}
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
    </section>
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
      {events.isError && <Failed error={events.error} retry={() => void events.refetch()} />}
      {events.data?.length === 0 && <p className={helpCls}>{t('admin.no_events')}</p>}
      {events.data !== undefined && events.data.length > 0 && (
        <ul aria-labelledby="admin-events" className="flex flex-col divide-y divide-line">
          {events.data.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2 text-sm">
              <time dateTime={e.created_at} className="text-ink-muted">
                {formatDateTime(i18n.language, e.created_at)}
              </time>
              <strong>{t(`admin.event.${e.action}`)}</strong>
              <span className="min-w-0 wrap-anywhere">
                {e.account_name} ({e.account_email})
              </span>
              <span className="text-ink-muted">{t(`admin.source.${e.source}`)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Hesap değiştiren işlemin onayı: her seferinde site sahibinin kendi şifresini ister (PC §8.2a). */
function ActionDialog({ action, account, onClose }: { action: Action; account: AdminAccount | undefined; onClose: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const uid = useId()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<ApiError | 'unknown' | null>(null)
  const [link, setLink] = useState<PasswordLink | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const { kind } = action
  const code = error === null || error === 'unknown' ? error : error.code

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      if (action.kind === 'create') setLink(await createAccount({ email: email.trim(), name: name.trim() }, password))
      else if (action.kind === 'link') setLink(await createPasswordLink(action.id, password))
      else {
        await setAccountDisabled(action.id, action.kind === 'disable', password)
        notify(t(`admin.${action.kind}.done`, { name: account?.name ?? '' }))
        onClose()
      }
    } catch (err) {
      setError(isApiError(err) ? err : 'unknown')
    } finally {
      busy.current = false
      setPending(false)
      void qc.invalidateQueries({ queryKey: studioKeys.admin() })
    }
  }

  if (link !== null) return <LinkDialog link={link} onClose={onClose} />

  const field = (id: 'email' | 'name' | 'password', value: string, set: (v: string) => void, invalid: boolean): JSX.Element => (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${uid}-${id}`} className={labelCls}>
        {t(`admin.field.${id}`)}
      </label>
      <input
        id={`${uid}-${id}`}
        type={id === 'name' ? 'text' : id}
        autoComplete={id === 'password' ? 'current-password' : 'off'}
        value={value}
        aria-invalid={invalid}
        aria-describedby={`${uid}-msg`}
        {...(id === (kind === 'create' ? 'name' : 'password') ? { 'data-autofocus': true } : {})}
        className={inputCls}
        onChange={(e) => {
          set(e.target.value)
        }}
      />
    </div>
  )

  return (
    <Dialog title={kind === 'create' ? t('admin.create') : t(`admin.${kind}.named`, { name: account?.name ?? '' })} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          void onSubmit(e)
        }}
      >
        <p className={helpCls}>{kind === 'create' ? t('admin.create_help') : t(`admin.${kind}.help`)}</p>
        {kind === 'disable' && account !== undefined && account.open_game_count > 0 && (
          <p role="status" className="font-semibold text-warn">
            {t('admin.open_games', { count: account.open_game_count })}
          </p>
        )}
        {kind === 'create' && (
          <>
            {field('name', name, setName, code === 'invalid_name')}
            {field('email', email, setEmail, code === 'invalid_email' || code === 'email_taken')}
          </>
        )}
        {field('password', password, setPassword, code === 'wrong_password')}
        <div id={`${uid}-msg`}>
          {code === 'rate_limited' && error !== null && error !== 'unknown' ? (
            <p role="alert" className={errorCls}>
              {t('admin.rate_limited', { count: error.retryAfterSec ?? 60 })}
            </p>
          ) : (
            <ErrorAlert error={error} />
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            className={kind === 'disable' ? btnDanger : btnPrimary}
            disabled={pending || password === '' || (kind === 'create' && (email.trim() === '' || name.trim() === ''))}
          >
            {kind === 'create' ? t('admin.create') : t(`admin.${kind}.button`)}
          </button>
          <button type="button" className={btnSecondary} onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

/** Üretilen bağlantı yalnız burada görünür; sunucu yalnız özetini saklar. */
function LinkDialog({ link, onClose }: { link: PasswordLink; onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const input = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)

  const copy = async (): Promise<void> => {
    // Pano yalnız güvenli bağlamda (https/localhost) vardır.
    const clipboard = navigator.clipboard as Clipboard | undefined
    try {
      if (clipboard === undefined) throw new Error('no clipboard')
      await clipboard.writeText(link.url)
      setCopied('yes')
    } catch {
      setCopied('no')
      input.current?.select()
    }
  }

  return (
    <Dialog key="link" title={t('admin.link_ready')} onClose={onClose}>
      <p className={helpCls}>{t('admin.link_help', { date: formatDateTime(i18n.language, link.expires_at) })}</p>
      <label htmlFor={`${uid}-url`} className={labelCls}>
        {t('admin.field.link')}
      </label>
      <input id={`${uid}-url`} ref={input} readOnly value={link.url} className={inputCls} />
      <p role="status" className="text-sm font-semibold">
        {copied === null ? '' : copied === 'yes' ? t('admin.copied') : t('admin.copy_failed')}
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          data-autofocus
          className={btnPrimary}
          onClick={() => {
            void copy()
          }}
        >
          <Icon name="copy" />
          {t('admin.copy')}
        </button>
        <button type="button" className={btnSecondary} onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Dialog>
  )
}
