import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { AdminUser } from '@/api/types'

import { ConfirmInline } from './ConfirmInline'
import { ErrorAlert } from './ErrorAlert'
import { errorText } from './errorText'
import { checkPassword } from './importLogic'
import { createAdminUser, deleteAdminUser, getMe, listAdminUsers, studioKeys } from './studioApi'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls, panelCls } from './ui'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/

function formatDate(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
}

/** Rota: /studio/admins — yönetici hesapları (PC §8.2). */
export default function AdminsPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const me = useQuery({ queryKey: studioKeys.me(), queryFn: ({ signal }) => getMe(signal), retry: false, staleTime: 5 * 60_000 })
  const list = useQuery({ queryKey: studioKeys.admins(), queryFn: listAdminUsers, retry: false })
  const [announce, setAnnounce] = useState('')

  const remove = useMutation({
    mutationFn: (u: AdminUser) => deleteAdminUser(u.id),
    onSuccess: async () => {
      setAnnounce(t('admins.deleted'))
      await qc.invalidateQueries({ queryKey: studioKeys.admins() })
    },
    // last_admin / cannot_delete_self gibi durumlarda liste sunucu gerçeğine döner.
    onError: async () => {
      await qc.invalidateQueries({ queryKey: studioKeys.admins() })
    },
  })

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-extrabold">{t('admins.title')}</h1>
      <p className={helpCls}>{t('admins.help')}</p>
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>

      {list.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {list.isError && (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className={errorCls}>{errorText(i18n, isApiError(list.error) ? list.error.code : 'unknown')}</p>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              void list.refetch()
            }}
          >
            {t('status.retry')}
          </button>
        </div>
      )}
      {list.isSuccess && list.data.length === 0 && <p className={helpCls}>{t('admins.empty')}</p>}
      {list.isSuccess && list.data.length > 0 && (
        <ul className="flex max-w-3xl flex-col gap-3" aria-label={t('admins.list')}>
          {list.data.map((u) => {
            const isSelf = me.data?.id === u.id
            const last = formatDate(u.last_login_at, i18n.language)
            return (
              <li key={u.id} className={`${panelCls} flex flex-wrap items-center gap-3`}>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {u.name !== '' ? u.name : u.email}
                    {isSelf && <span className="ml-2 text-xs font-bold uppercase text-ink-muted">{t('admins.you')}</span>}
                  </p>
                  <p className={helpCls}>{u.email}</p>
                  <p className={helpCls}>{last !== null ? t('admins.last_login', { date: last }) : t('admins.never_logged_in')}</p>
                </div>
                {isSelf ? (
                  <div className="flex flex-col items-end gap-1">
                    <button type="button" className={btnSecondary} disabled aria-describedby={`self-${u.id}`}>
                      {t('admins.delete')}
                    </button>
                    <p id={`self-${u.id}`} className={helpCls}>
                      {t('admins.cannot_delete_self')}
                    </p>
                  </div>
                ) : (
                  <ConfirmInline
                    label={t('admins.delete')}
                    message={t('admins.delete_confirm', { name: u.name !== '' ? u.name : u.email })}
                    confirmLabel={t('admins.delete_yes')}
                    pending={remove.isPending}
                    onConfirm={() => {
                      remove.mutate(u)
                    }}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
      <ErrorAlert error={remove.error} />

      <AddAdminForm
        onCreated={async () => {
          setAnnounce(t('admins.added'))
          await qc.invalidateQueries({ queryKey: studioKeys.admins() })
        }}
      />
    </div>
  )
}

function AddAdminForm({ onCreated }: { onCreated: () => Promise<void> }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [touched, setTouched] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const nameRef = useRef<HTMLInputElement>(null)

  const pwProblem = checkPassword(password)
  const emailOk = EMAIL_PATTERN.test(email.trim())
  const valid = name.trim() !== '' && emailOk && pwProblem === null

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    setTouched(true)
    if (!valid || inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError(null)
    let created = false
    try {
      await createAdminUser({ name: name.trim(), email: email.trim(), password })
      created = true
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      // Parola her denemeden sonra silinir; hiçbir yerde saklanmaz.
      setPassword('')
      inFlight.current = false
      setPending(false)
    }
    if (created) {
      setName('')
      setEmail('')
      setTouched(false)
      nameRef.current?.focus()
      await onCreated()
    }
  }

  const showPw = touched || password !== ''
  return (
    <form
      className={`${panelCls} flex max-w-xl flex-col gap-4`}
      noValidate
      aria-labelledby={`${uid}-h`}
      onSubmit={(e) => {
        void onSubmit(e)
      }}
    >
      <h2 id={`${uid}-h`} className="text-lg font-bold">
        {t('admins.add')}
      </h2>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${uid}-name`} className={labelCls}>
          {t('admins.name')}
        </label>
        <input
          ref={nameRef}
          id={`${uid}-name`}
          className={inputCls}
          autoComplete="off"
          maxLength={100}
          value={name}
          aria-invalid={touched && name.trim() === ''}
          onChange={(e) => {
            setName(e.target.value)
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${uid}-email`} className={labelCls}>
          {t('admins.email')}
        </label>
        <input
          id={`${uid}-email`}
          type="email"
          className={inputCls}
          autoComplete="off"
          maxLength={254}
          value={email}
          aria-invalid={touched && !emailOk}
          onChange={(e) => {
            setEmail(e.target.value)
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${uid}-pw`} className={labelCls}>
          {t('admins.password')}
        </label>
        <input
          id={`${uid}-pw`}
          type="password"
          className={inputCls}
          autoComplete="new-password"
          spellCheck={false}
          value={password}
          aria-invalid={showPw && pwProblem !== null}
          aria-describedby={`${uid}-pw-help`}
          onChange={(e) => {
            setPassword(e.target.value)
          }}
        />
        <p id={`${uid}-pw-help`} className={showPw && pwProblem !== null ? errorCls : helpCls}>
          {showPw && pwProblem !== null ? t(`admins.password_${pwProblem}`) : t('admins.password_help')}
        </p>
      </div>
      <div aria-live="assertive">
        {error !== null && (
          <p role="alert" className={errorCls}>
            {errorText(i18n, error)}
          </p>
        )}
      </div>
      <div>
        <button type="submit" className={btnPrimary} disabled={pending}>
          {pending ? t('admins.adding') : t('admins.add_submit')}
        </button>
      </div>
    </form>
  )
}
