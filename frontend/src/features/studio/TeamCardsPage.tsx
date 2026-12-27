import { useQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'

import type { HostTeamCard } from '@/api/types'
import { TeamCard } from '@/features/cards/TeamCard'

import { competitionKeys, getCompetition, listCompetitionTeams } from './competitionApi'
import { LoadFailed } from './LoadFailed'
import { PageHeader } from './PageHeader'
import { resolveText } from './studioLogic'
import { btnPrimary } from './ui'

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
      <PageHeader title={t('team.cards_title')} back={`/studio/competitions/${quizId}?bolum=gruplar`} backLabel={t('team.cards_back')}>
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
      </PageHeader>
      <p className="text-sm text-ink-muted print:hidden">{t('team.cards_hint')}</p>
      {teamsQ.isPending && (
        <p role="status" className="text-ink-muted print:hidden">
          {t('status.loading')}
        </p>
      )}
      {err !== null && (
        <div className="print:hidden">
          <LoadFailed
            error={err}
            retry={() => {
              if (teamsQ.isError) void teamsQ.refetch()
              if (quizQ.isError) void quizQ.refetch()
            }}
          />
        </div>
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
