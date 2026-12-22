import { useQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'

import { isApiError } from '@/api/client'

import { competitionKeys, getCompetition, listCompetitionGames } from './competitionApi'
import { errorText } from './errorText'
import { GamesView } from './GamesPage'
import { PageHeader } from './PageHeader'
import { resolveText } from './studioLogic'

/** Rota: /studio/competitions/:competitionId/games — yarışmanın oyun geçmişi ve sonuçları. */
export default function CompetitionGamesPage(): JSX.Element {
  const { competitionId = '' } = useParams()
  const { t, i18n } = useTranslation('studio')
  const comp = useQuery({ queryKey: competitionKeys.detail(competitionId), queryFn: () => getCompetition(competitionId), retry: false })
  if (comp.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  if (comp.isError) {
    return (
      <p role="alert" className="font-semibold text-bad">
        {errorText(i18n, isApiError(comp.error) ? comp.error.code : 'unknown')}
      </p>
    )
  }
  const c = comp.data
  const title = resolveText(c.title, [i18n.language, c.default_locale]) || t('competitions.untitled')
  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <PageHeader title={t('quizzes.history')} sub={title} back={`/studio/competitions/${c.id}`} backLabel={t('competitions.back_to')} />
      <GamesView quiz={{ id: c.id, default_locale: c.default_locale, gamesKey: competitionKeys.games(c.id), load: () => listCompetitionGames(c.id) }} />
    </div>
  )
}
