import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import type { AdminUser, Quiz, QuizAudience, QuizCategory, QuizSharing } from '@/api/types'

import { activeOverride } from './accountLimits'
import { ErrorAlert } from './ErrorAlert'
import { AUDIENCES, CATEGORIES } from './explore'
import { formatDateTime } from './formatDate'
import { Note } from './Note'
import { getReadiness, setSharing, studioKeys } from './studioApi'
import { useToast } from './toastContext'
import { btnPrimary, choiceCls, errorCls, headingCls, helpCls, inputCls, labelCls, linkCls, panelCls, radioCls } from './ui'
import { useMe } from './useMe'

/** Quiz ayarlarındaki "Paylaşım" bölümü: özel ya da Keşfet'te herkese açık (docs/EXPLORE.md, Paylaşma). */
export function SharingPanel({ quiz }: { quiz: Quiz }): JSX.Element | null {
  const { t } = useTranslation('studio')
  const me = useMe().data
  const { sharing } = quiz
  if (sharing === undefined || me === undefined) return null
  return (
    <section aria-labelledby="sharing-heading" className={`${panelCls} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="sharing-heading" className={headingCls}>
          {t('sharing.title')}
        </h2>
        {sharing.status === 'public' && (
          <p className="text-sm">
            <strong className="text-ok">{t('sharing.live')}</strong> <span className="text-ink-muted">· {t('explore.copies', { count: sharing.copy_count })}</span>
          </p>
        )}
      </div>
      {sharing.status === 'removed' ? <Removed sharing={sharing} /> : <SharingForm key={sharing.status} quiz={quiz} sharing={sharing} me={me} />}
    </section>
  )
}

function Removed({ sharing: s }: { sharing: QuizSharing }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  return (
    <Note icon="lock" warn>
      <strong>{t('sharing.removed_title')}</strong>
      <p>{t('sharing.removed_why', { reason: t(`explore.reason.${s.removed_reason ?? 'other'}`), date: formatDateTime(i18n.language, s.removed_at) })}</p>
      {s.removed_note !== null && s.removed_note !== '' && <p>{t('sharing.removed_note', { note: s.removed_note })}</p>}
      <p>{t('sharing.removed_help')}</p>
    </Note>
  )
}

function SharingForm({ quiz, sharing, me }: { quiz: Quiz; sharing: QuizSharing; me: AdminUser }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const uid = useId()
  const shared = sharing.status !== 'private'
  const canShare = me.capabilities?.share !== false
  // Hazırlık yalnız özelden açığa geçerken aranır; yayındaki quiz sonradan eksilse de ayarı değişir (X21).
  const readiness = useQuery({ queryKey: studioKeys.readiness(quiz.id), queryFn: () => getReadiness(quiz.id), retry: false, enabled: !shared && canShare })
  const missing = !shared && canShare && readiness.data?.ready === false ? readiness.data.problems.length : 0
  const locked = !canShare || missing > 0

  const [isPublic, setPublic] = useState(shared)
  const [category, setCategory] = useState<QuizCategory | ''>(sharing.category ?? '')
  const [audience, setAudience] = useState<QuizAudience | ''>(sharing.audience ?? '')
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const dirty = isPublic !== shared || (isPublic && (category !== (sharing.category ?? '') || audience !== (sharing.audience ?? '')))

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current || !dirty) return
    setError(null)
    if (isPublic && (category === '' || audience === '')) {
      setChecked(true)
      form.current?.querySelector<HTMLElement>(`[data-field="${category === '' ? 'category' : 'audience'}"]`)?.focus()
      return
    }
    busy.current = true
    setPending(true)
    try {
      const next = await setSharing(quiz.id, isPublic && category !== '' && audience !== '' ? { visibility: 'public', category, audience } : { visibility: 'private' })
      qc.setQueryData<Quiz>(studioKeys.quiz(quiz.id), (q) => (q === undefined ? q : { ...q, sharing: next }))
      void qc.invalidateQueries({ queryKey: studioKeys.quizLists() })
      void qc.invalidateQueries({ queryKey: studioKeys.explore() })
      notify(t(isPublic ? 'sharing.saved_public' : 'sharing.saved_private'))
    } catch (err) {
      setError(err)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  const until = activeOverride(me.overrides ?? [], 'share')?.expires_at ?? null
  const radio = (value: boolean): JSX.Element => {
    const id = value ? 'public' : 'private'
    return (
      <label className={choiceCls}>
        <input
          type="radio"
          name={`${uid}-visibility`}
          className={radioCls}
          checked={isPublic === value}
          disabled={value && locked}
          onChange={() => {
            setPublic(value)
          }}
        />
        <span className="flex flex-col gap-1">
          <span className="font-bold">{t(`sharing.${id}`)}</span>
          <span className={helpCls}>{t(`sharing.${id}_help`)}</span>
        </span>
      </label>
    )
  }

  return (
    <>
      {!canShare && (
        <Note icon="lock" warn>
          <strong>{until === null ? t('sharing.off') : t('sharing.off_until', { date: formatDateTime(i18n.language, until) })}</strong>
          <p>{t(shared ? 'sharing.off_hidden' : 'sharing.off_help')}</p>
        </Note>
      )}
      {missing > 0 && (
        <Note icon="alert-triangle" warn>
          <strong>{t('sharing.not_ready', { count: missing })}</strong>
          <p>
            {t('sharing.not_ready_help')}{' '}
            <Link to={`/studio/quizzes/${quiz.id}`} className={linkCls}>
              {t('sharing.go_questions')}
            </Link>
          </p>
        </Note>
      )}
      <form
        ref={form}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          void onSubmit(e)
        }}
      >
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="sr-only">{t('sharing.who')}</legend>
          {radio(false)}
          {radio(true)}
        </fieldset>
        {isPublic && !locked && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Choice field="category" label={t('explore.category_label')} value={category} options={CATEGORIES} error={checked && category === '' ? t('sharing.need_category') : ''} onChange={setCategory} />
              <Choice field="audience" label={t('explore.audience_label')} value={audience} options={AUDIENCES} error={checked && audience === '' ? t('sharing.need_audience') : ''} onChange={setAudience} />
            </div>
            <Note icon="world">
              <p>
                {t('sharing.name_note', { name: me.name })}{' '}
                <Link to="/studio/account" className={linkCls}>
                  {t('sharing.change_name')}
                </Link>
              </p>
              <p>{t('sharing.publish_note')}</p>
            </Note>
          </>
        )}
        {!isPublic && shared && (
          <Note icon="world">
            <p>{t('sharing.withdraw_note')}</p>
          </Note>
        )}
        <div className="flex flex-col items-start gap-3">
          <ErrorAlert error={error} />
          <button type="submit" className={btnPrimary} disabled={pending || !dirty}>
            {t('sharing.save')}
          </button>
        </div>
      </form>
    </>
  )
}

function Choice<T extends QuizCategory | QuizAudience>({ field, label, value, options, error, onChange }: { field: 'category' | 'audience'; label: string; value: T | ''; options: readonly T[]; error: string; onChange: (v: T | '') => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={labelCls}>
        {label}
      </label>
      <select
        id={id}
        data-field={field}
        className={inputCls}
        value={value}
        aria-invalid={error !== ''}
        aria-describedby={`${id}-msg`}
        onChange={(e) => {
          onChange(options.find((o) => o === e.target.value) ?? '')
        }}
      >
        <option value="">{t('sharing.pick')}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {field === 'category' ? t(`explore.category.${o as QuizCategory}`) : t(`explore.audience.${o as QuizAudience}`)}
          </option>
        ))}
      </select>
      <p id={`${id}-msg`} className={errorCls}>
        {error}
      </p>
    </div>
  )
}
