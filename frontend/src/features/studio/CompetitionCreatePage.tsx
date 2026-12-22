import { useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { competitionKeys, createCompetition, toCompetitionPayload } from './competitionApi'
import { PageHeader } from './PageHeader'
import { QuizForm } from './QuizForm'
import { emptyFormValues } from './studioLogic'

/** Rota: /studio/competitions/new */
export default function CompetitionCreatePage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <PageHeader title={t('competitions.create')} back="/studio/competitions" backLabel={t('competitions.back')} />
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
