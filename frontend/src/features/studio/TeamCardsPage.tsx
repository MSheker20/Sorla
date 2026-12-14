import { useQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { HostTeamCard } from '@/api/types'
import { TeamCard } from '@/features/cards/TeamCard'

import { errorText } from './errorText'
import { competitionKeys, getCompetition, listCompetitionTeams } from './competitionApi'
import { resolveText } from './studioLogic'
import { btnPrimary, btnSecondary } from './ui'

/** Rota: /studio/competitions/:competitionId/teams/cards — yazdırılabilir grup kartları; kodlar yalnız burada görünür, önbellekte tutulmaz. */
export default function TeamCardsPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { competitionId: quizId = '' } = useParams()
  const quizQ = useQuery({ queryKey: competitionKeys.detail(quizId), queryFn: () => getCompetition(quizId), retry: false })
  const teamsQ = useQuery({ queryKey: competitionKeys.teams(quizId), queryFn: () => listCompetitionTeams(quizId), retry: false })
  const def = quizQ.data?.default_locale ?? 'tr'
  const cards: HostTeamCard[] = (teamsQ.data ?? []).map((x, i) => ({
    id: x.id,
    number: i + 1,
    name: resolveText(x.name, [i18n.language, def]) || t('team.unnamed'),
    color: x.color,
    shape: x.shape,
    fill: x.fill,
    join_code: x.join_code,
  }))
  const err = teamsQ.error ?? quizQ.error

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <h1 className="flex-1 text-2xl font-extrabold">{t('team.cards_title')}</h1>
        <Link to={`/studio/competitions/${quizId}`} className={btnSecondary}>
          {t('team.cards_back')}
        </Link>
        <button
          type="button"
          className={btnPrimary}
          disabled={cards.length === 0}
          onClick={() => {
            window.print()
          }}
        >
          {t('team.cards_print')}
        </button>
      </div>
      <p className="text-sm text-ink-muted print:hidden">{t('team.cards_hint')}</p>
      {teamsQ.isPending && (
        <p role="status" className="text-ink-muted print:hidden">
          {t('status.loading')}
        </p>
      )}
      {err !== null && (
        <p role="alert" className="text-bad print:hidden">
          {errorText(i18n, isApiError(err) ? err.code : 'unknown')}
        </p>
      )}
      <div className="flex flex-wrap gap-4 overflow-x-auto print:block print:overflow-visible">
        {cards.map((card, i) => (
          <div key={card.id} className={i % 2 === 1 ? 'print:break-after-page' : undefined}>
            <TeamCard card={card} origin={window.location.origin} />
          </div>
        ))}
      </div>
    </div>
  )
}
