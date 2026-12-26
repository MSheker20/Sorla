import { useQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'

import { isApiError } from '@/api/client'

import { exploreKeys, getLockedQuiz } from './exploreApi'
import { QuestionList } from './ExplorePreviewPage'
import { LoadFailed } from './LoadFailed'
import { ModerationButtons } from './Moderation'
import { PageHeader } from './PageHeader'
import { resolveText } from './studioLogic'
import { btnSecondary, headingCls } from './ui'

const REMOVED = '/studio/admin?bolum=kaldirilanlar'

/** Rota: /studio/admin/quizzes/:quizId — kaldırılmış quizin içeriği ve cevapları, salt okunur; yalnız site sahibi (X30). */
export default function LockedQuizPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { quizId = '' } = useParams()
  const quiz = useQuery({ queryKey: exploreKeys.locked(quizId), queryFn: () => getLockedQuiz(quizId), retry: false })
  if (isApiError(quiz.error) && quiz.error.status === 404) {
    return (
      <div className="flex flex-col items-start gap-4">
        {/* İşlemden sonra açan düğme yok olur; odak başlıkta sürer. */}
        <h1 tabIndex={-1} ref={(el) => { el?.focus() }} className="text-xl font-extrabold">{t('moderation.not_locked')}</h1>
        <Link to={REMOVED} className={btnSecondary}>
          {t('moderation.back_removed')}
        </Link>
      </div>
    )
  }
  const q = quiz.data
  const title = q === undefined ? t('moderation.removed') : resolveText(q.title, [i18n.language, q.default_locale]) || t('quizzes.untitled')
  const description = q === undefined ? '' : resolveText(q.description, [i18n.language, q.default_locale])
  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <PageHeader title={title} back={REMOVED} backLabel={t('moderation.back_removed')} stacked sub={q === undefined ? undefined : `${q.account_name} · ${t('quizzes.questions', { count: q.question_count })}`}>
        {q !== undefined && <ModerationButtons quiz={{ id: q.id, title, account_name: q.account_name, confirm_title: resolveText(q.title, [q.default_locale]) }} actions={['unlock', 'delete']} />}
      </PageHeader>
      {quiz.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {quiz.isError && q === undefined && <LoadFailed error={quiz.error} retry={() => void quiz.refetch()} />}
      {q !== undefined && (
        <>
          {description !== '' && <p className="wrap-anywhere whitespace-pre-line">{description}</p>}
          <section aria-labelledby="locked-questions" className="flex flex-col gap-2">
            <h2 id="locked-questions" className={headingCls}>
              {t('explore.questions')}
            </h2>
            <QuestionList quiz={q} answers={q.answers} />
          </section>
        </>
      )}
    </div>
  )
}
