import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { newRequestId } from '@/api/client'
import type { CopyResult, ExploreQuiz } from '@/api/types'
import { Dialog } from '@/components/Dialog'

import { formatStorage, MB } from './accountLimits'
import { ActionDialog } from './ActionDialog'
import { copyExploreQuiz } from './exploreApi'
import { LoadFailed } from './LoadFailed'
import { Note } from './Note'
import { listAllQuizzes, studioKeys } from './studioApi'
import { MAX_TITLE, resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, choiceCls, helpCls, inputCls, labelCls, radioCls } from './ui'
import { useMe } from './useMe'

interface Props {
  quiz: ExploreQuiz
  title: string
  /** Yoksa quizin tamamı kopyalanır; varsa yeni quize ya da kişinin bir quizinin sonuna eklenir (X20). */
  questionIds?: readonly string[]
  onClose: () => void
}

/** "Quizlerime ekle": bitince sonuç aynı pencerede kalır, çünkü tema ve eksik medya bilgisi okunmalıdır. */
export function CopyDialog({ quiz, title, questionIds, onClose }: Props): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const uid = useId()
  const [target, setTarget] = useState('')
  const [result, setResult] = useState<CopyResult | null>(null)
  const sourceTitle = resolveText(quiz.title, [quiz.default_locale])
  const [name, setName] = useState(sourceTitle)
  const newQuiz = questionIds !== undefined && target === ''
  const me = useMe().data
  // Aynı istek yinelenirse ikinci kopya açılmaz; hedef ya da ad değişince yeni istektir.
  const requestId = useRef(newRequestId())
  const own = useQuery({ queryKey: studioKeys.allQuizzes(), queryFn: listAllQuizzes, retry: false, enabled: questionIds !== undefined })

  if (result !== null) {
    return (
      <Dialog title={t('explore.copy.done')} onClose={onClose}>
        <p role="status">{t('explore.copy.count', { count: result.question_count })}</p>
        {result.theme_reset && (
          <Note icon="palette">
            <p>{t('explore.copy.theme_reset')}</p>
          </Note>
        )}
        {result.missing_media > 0 && (
          <Note icon="alert-triangle" warn>
            <p>{t('explore.copy.missing', { count: result.missing_media })}</p>
          </Note>
        )}
        <div className="flex flex-wrap gap-2">
          <Link to={`/studio/quizzes/${result.quiz_id}`} data-autofocus className={btnPrimary}>
            {t('explore.copy.open')}
          </Link>
          <button type="button" className={btnSecondary} onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </Dialog>
    )
  }

  // Bir dosya birden çok soruda geçebilir; bir kez sayılır. Kapak ve slaytlar yalnız ilgili kopyayla gelir.
  const bytes =
    questionIds === undefined
      ? quiz.media_bytes
      : quiz.added_media.filter((m) => (m.cover && newQuiz) || m.question_ids.some((id) => questionIds.includes(id))).reduce((sum, m) => sum + m.bytes, 0)
  const free = me?.capabilities === undefined || me.media_bytes === undefined ? null : Math.max(0, me.capabilities.media_quota_mb * MB - me.media_bytes)
  const noSpace = free !== null && bytes > free
  // Küçük dosya "0 MB" görünmesin diye yukarı yuvarlanır.
  const sizes = { size: formatStorage(i18n.language, Math.ceil((bytes / MB) * 10) / 10), free: formatStorage(i18n.language, (free ?? 0) / MB) }

  const choice = (id: string, name: string, help: string): JSX.Element => (
    <label key={id} className={choiceCls}>
      <input
        type="radio"
        name={`${uid}-target`}
        className={radioCls}
        {...(id === '' && { 'data-autofocus': true })}
        checked={target === id}
        onChange={() => {
          setTarget(id)
          requestId.current = newRequestId()
        }}
      />
      <span className="flex min-w-0 flex-col gap-1 wrap-anywhere">
        <span className="font-bold">{name}</span>
        <span className={helpCls}>{help}</span>
      </span>
    </label>
  )
  return (
    <ActionDialog
      title={questionIds === undefined ? t('explore.add') : t('explore.copy.some', { count: questionIds.length })}
      submitLabel={t(questionIds === undefined ? 'explore.add' : 'explore.copy.submit_some')}
      disabled={noSpace || (newQuiz && name.trim() === '')}
      onClose={onClose}
      onSubmit={async () => {
        const res = await copyExploreQuiz(quiz.id, {
          request_id: requestId.current,
          ...(questionIds !== undefined && { question_ids: [...questionIds] }),
          ...(target !== '' && { target_quiz_id: target }),
          // Ad değişmediyse gönderilmez: kaynağın öbür dillerdeki adları da kopyalanır.
          ...(newQuiz && name.trim() !== sourceTitle && { title: name.trim() }),
        })
        // Kopya medyayı da getirir: kütüphaneler, hedef quiz ve kullanılan alan değişti.
        for (const queryKey of [studioKeys.quizzes(), studioKeys.explore(), studioKeys.me(), ['studio', 'media']]) void qc.invalidateQueries({ queryKey })
        setResult(res)
      }}
    >
      {questionIds === undefined ? (
        <p className="wrap-anywhere">{t('explore.copy.all', { title, count: quiz.question_count })}</p>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className={`${labelCls} mb-2`}>{t('explore.copy.where')}</legend>
          <div className="flex max-h-75 flex-col gap-2 overflow-y-auto p-1">
            {choice('', t('explore.copy.new'), t('explore.copy.new_help'))}
            {own.data?.map((z) =>
              choice(z.id, resolveText(z.title, [i18n.language, 'tr', 'en']) || t('quizzes.untitled'), `${t('quizzes.questions', { count: z.question_count })} · ${t('explore.copy.append')}`),
            )}
          </div>
          {own.isPending && <p className={helpCls}>{t('status.loading')}</p>}
          {own.isError && <LoadFailed error={own.error} retry={() => void own.refetch()} />}
        </fieldset>
      )}
      {newQuiz && (
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-name`} className={labelCls}>
            {t('explore.copy.name')}
          </label>
          <input
            id={`${uid}-name`}
            className={inputCls}
            autoComplete="off"
            maxLength={MAX_TITLE}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              requestId.current = newRequestId()
            }}
          />
        </div>
      )}
      <p className={helpCls}>{t('explore.copy.yours')}</p>
      {quiz.has_custom_theme && (
        <Note icon="palette">
          {questionIds === undefined && <strong>{t('explore.copy.theme_title')}</strong>}
          <p>{t(questionIds === undefined ? 'explore.copy.theme_all' : 'explore.copy.theme_some')}</p>
        </Note>
      )}
      {noSpace ? (
        <Note icon="alert-triangle" warn>
          <strong>{t('explore.copy.no_space')}</strong>
          <p>{t('explore.copy.no_space_help', sizes)}</p>
        </Note>
      ) : (
        bytes > 0 && free !== null && <p className={helpCls}>{t('explore.copy.media', sizes)}</p>
      )}
    </ActionDialog>
  )
}
