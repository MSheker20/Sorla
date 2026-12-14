import { useQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'

import { isApiError } from '@/api/client'

import { competitionKeys, getCompetition, listCompetitionGames } from './competitionApi'
import { errorText } from './errorText'
import { GamesView } from './GamesPage'
import { resolveText } from './studioLogic'
import { linkCls } from './ui'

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
  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <p>
        <Link to={`/studio/competitions/${c.id}`} className={linkCls}>
          ← {resolveText(c.title, [i18n.language, c.default_locale]) || t('competitions.untitled')}
        </Link>
      </p>
      <h1 className="text-2xl font-extrabold">{t('quizzes.history')}</h1>
      <GamesView quiz={{ id: c.id, default_locale: c.default_locale, gamesKey: competitionKeys.games(c.id), load: () => listCompetitionGames(c.id) }} />
    </div>
  )
}
