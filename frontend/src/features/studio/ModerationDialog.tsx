import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { apiRequest, isApiError } from '@/api/client'
import type { ExploreQuiz } from '@/api/types'

import { ActionDialog } from './ActionDialog'
import { reasonInput, type ReasonDraft } from './explore'
import { deleteQuizCompletely, dismissReports, getLockedQuiz, removeQuiz, suspendSharing, unlockQuiz } from './exploreApi'
import { formatDateTime } from './formatDate'
import { ReasonFields } from './ReasonFields'
import { studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { useToast } from './toastContext'
import { choiceCls, helpCls, inputCls, labelCls, radioCls } from './ui'

export type ModerationAction = 'dismiss' | 'suspend' | 'remove' | 'unlock' | 'delete'

export interface ModeratedQuiz {
  id: string
  title: string
  account_name: string
}

/** Kısıtlama sebebi istisna sebebidir; sınırı da odur. */
const MAX_SUSPEND_REASON = 200

/**
 * Silme onayı quizin varsayılan dildeki şimdiki başlığını ister; listelerdeki başlık eski olabilir.
 * Quiz görünürse Keşfet'ten, kilitliyse Yönetim'den okunur; ikisi de değilse null.
 */
async function currentTitle(id: string): Promise<string | null> {
  for (const read of [() => apiRequest<ExploreQuiz>(`/explore/quizzes/${encodeURIComponent(id)}`, { auth: 'admin' }), () => getLockedQuiz(id)]) {
    try {
      const q = await read()
      return resolveText(q.title, [q.default_locale])
    } catch (err) {
      if (!isApiError(err) || (err.status !== 404 && err.status !== 403)) throw err
    }
  }
  return null
}

/** Yönetim işlemlerinin penceresi. Hiçbiri şifre istemez (X36). */
export function ModerationDialog({ action, quiz, onClose, onDone }: { action: ModerationAction; quiz: ModeratedQuiz; onClose: () => void; onDone: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const uid = useId()
  const [draft, setDraft] = useState<ReasonDraft>({ reason: null, note: '' })
  const [days, setDays] = useState(7)
  const [why, setWhy] = useState('')
  const [typed, setTyped] = useState('')
  const [now] = useState(() => Date.now())
  const title = useQuery({ queryKey: [...studioKeys.explore(), 'title', quiz.id], queryFn: () => currentTitle(quiz.id), retry: false, staleTime: 0, enabled: action === 'delete' })
  const expected = title.data ?? quiz.title
  const input = reasonInput(draft)
  const needsReason = action === 'remove' || action === 'delete'

  const run = async (): Promise<void> => {
    if (action === 'dismiss') await dismissReports(quiz.id)
    else if (action === 'unlock') await unlockQuiz(quiz.id)
    else if (action === 'suspend') await suspendSharing(quiz.id, days, why.trim())
    else if (input !== null) await (action === 'remove' ? removeQuiz(quiz.id, input) : deleteQuizCompletely(quiz.id, typed.trim(), input))
    notify(t(`moderation.${action}.done`))
    for (const queryKey of [studioKeys.explore(), studioKeys.admin(), studioKeys.quizzes()]) void qc.invalidateQueries({ queryKey })
    onDone()
  }

  return (
    <ActionDialog
      title={t(action === 'delete' ? 'moderation.delete.title' : `moderation.${action}.button`)}
      submitLabel={t(`moderation.${action}.button`)}
      danger={action !== 'dismiss' && action !== 'unlock'}
      disabled={(needsReason && input === null) || (action === 'delete' && (title.isPending || typed.trim() !== expected))}
      onClose={onClose}
      onSubmit={run}
    >
      {action === 'delete' ? (
        <>
          <p className="font-bold text-bad">{t('moderation.delete.warning')}</p>
          <p className={helpCls}>{t('moderation.delete.text')}</p>
        </>
      ) : (
        <p className="wrap-anywhere">{t(`moderation.${action}.text`, { title: quiz.title, account: quiz.account_name })}</p>
      )}
      {needsReason && <ReasonFields legend={t('moderation.reason_owner_sees')} value={draft} onChange={setDraft} />}
      {action === 'delete' && (
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-title`} className={`${labelCls} wrap-anywhere`}>
            {title.isPending ? t('status.loading') : t('moderation.delete.label', { title: expected })}
          </label>
          <input
            id={`${uid}-title`}
            className={inputCls}
            autoComplete="off"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
            }}
          />
        </div>
      )}
      {action === 'suspend' && (
        <>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className={`${labelCls} mb-2`}>{t('moderation.suspend.how_long')}</legend>
            {[7, 30].map((d) => (
              <label key={d} className={choiceCls}>
                <input
                  type="radio"
                  name={`${uid}-days`}
                  className={radioCls}
                  {...(d === 7 && { 'data-autofocus': true })}
                  checked={days === d}
                  onChange={() => {
                    setDays(d)
                  }}
                />
                <span className="flex flex-col gap-1">
                  <span className="font-bold">{t('moderation.suspend.days', { count: d })}</span>
                  <span className={helpCls}>{t('limits.until', { date: formatDateTime(i18n.language, new Date(now + d * 86_400_000).toISOString()) })}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="flex flex-col gap-2">
            <label htmlFor={`${uid}-why`} className={labelCls}>
              {t('admin.override.reason')}
            </label>
            <input
              id={`${uid}-why`}
              className={inputCls}
              maxLength={MAX_SUSPEND_REASON}
              aria-describedby={`${uid}-why-help`}
              value={why}
              onChange={(e) => {
                setWhy(e.target.value)
              }}
            />
            <p id={`${uid}-why-help`} className={helpCls}>
              {t('admin.override.reason_help')}
            </p>
          </div>
        </>
      )}
    </ActionDialog>
  )
}
