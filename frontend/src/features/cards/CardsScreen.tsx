import { useQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { getHostTeamCards, isApiError } from '@/api/client'
import { errorText } from '@/features/host/errorText'
import { btnPrimary, btnSecondary } from '@/features/host/ui'

import { cardsKeys } from './cardsLogic'
import { TeamCard } from './TeamCard'

/** Yazdırılabilir grup kartları. Kodlar yalnız burada görünür; önbellek kısa tutulur, log'a yazılmaz. */
export function CardsScreen({ competitionId }: { competitionId: string }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const q = useQuery({
    queryKey: cardsKeys.list(competitionId),
    queryFn: ({ signal }) => getHostTeamCards(signal),
    retry: false,
    gcTime: 5_000,
    staleTime: 0,
  })
  const cards = q.data ?? []
  return (
    <div className="min-h-dvh bg-paper text-ink print:min-h-0">
      <header className="flex flex-wrap items-center gap-4 border-b border-line px-5 py-3 print:hidden">
        <h1 className="min-w-0 flex-1 text-lg font-bold">{t('cards.title')}</h1>
        <Link to={`/host/${encodeURIComponent(competitionId)}`} className={btnSecondary}>
          {t('cards.back')}
        </Link>
        <button type="button" className={btnPrimary} disabled={cards.length === 0} onClick={() => { window.print(); }}>
          {t('cards.print')}
        </button>
      </header>
      <main className="mx-auto flex max-w-[90rem] flex-col gap-4 p-5 print:max-w-none print:gap-0 print:p-0">
        <p className="text-sm text-ink-muted print:hidden">{t('cards.hint')}</p>
        {q.isPending && (
          <p role="status" className="text-ink-muted print:hidden">
            {t('cards.loading')}
          </p>
        )}
        {q.error !== null && (
          <p role="alert" className="text-bad print:hidden">
            {errorText(i18n, isApiError(q.error) ? q.error.code : 'unknown')}
          </p>
        )}
        {q.isSuccess && cards.length === 0 && <p className="text-ink-muted print:hidden">{t('cards.empty')}</p>}
        <div className="flex flex-wrap gap-4 print:block">
          {cards.map((card, i) => (
            <div key={card.id} className={i % 2 === 1 ? 'print:break-after-page' : undefined}>
              <TeamCard card={card} origin={window.location.origin} />
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}
