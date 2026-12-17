import { useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'

import { competitionKeys, createCompetition, toCompetitionPayload } from './competitionApi'
import { QuizForm } from './QuizForm'
import { emptyFormValues } from './studioLogic'
import { linkCls } from './ui'

/** Rota: /studio/competitions/new */
export default function CompetitionCreatePage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <p>
        <Link to="/studio/competitions" className={linkCls}>
          {t('competitions.back')}
        </Link>
      </p>
      <h1 className="text-2xl font-extrabold">{t('competitions.create')}</h1>
      <QuizForm
        initial={emptyFormValues(i18n.language)}
        collapseExtras
        submitLabel={t('create.submit')}
        onSubmit={async (values) => {
          const created = await createCompetition(toCompetitionPayload(values))
          await queryClient.invalidateQueries({ queryKey: competitionKeys.all() })
          void navigate(`/studio/competitions/${created.id}`)
        }}
      />
    </div>
  )
}
