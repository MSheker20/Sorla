import { useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'

import { QuizForm } from './QuizForm'
import { createQuiz, studioKeys } from './studioApi'
import { emptyFormValues, toPayload } from './studioLogic'
import { linkCls } from './ui'

/** Rota: /studio/quizzes/new */
export default function QuizCreatePage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <p>
        <Link to="/studio/quizzes" className={linkCls}>
          {t('quizzes.back')}
        </Link>
      </p>
      <h1 className="text-2xl font-extrabold">{t('create.title')}</h1>
      <QuizForm
        initial={emptyFormValues(i18n.language)}
        submitLabel={t('create.submit')}
        onSubmit={async (values) => {
          const created = await createQuiz(toPayload(values))
          await queryClient.invalidateQueries({ queryKey: studioKeys.quizzes() })
          void navigate(`/studio/quizzes/${created.id}`)
        }}
      />
    </div>
  )
}
