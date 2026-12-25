import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { CeremonyView, DisplayState } from '@/api/types'
import { teamColorProps } from '@/components/team/hues'
import { TeamMark } from '@/components/team/TeamMark'

import { sortByRank, type RankedTeam } from './derive'
import { formatNumber } from './format'
import { RestList } from './Podium'
import { RaceStage } from './RaceStage'

/** Bir sırada adıyla gösterilen en çok grup; fazlası "+N". */
const MAX_TEAMS = 5
const PLACE = { third: 3, second: 2, first: 1 } as const

/** Büyük final (DESIGN §5.1.8): perde → puan yarışı → 3., 2., 1. Adımı host açar; ekran kendiliğinden ilerlemez. */
export function CeremonyStage({ view, state, receivedAt }: { view: CeremonyView; state: DisplayState; receivedAt: number }): JSX.Element {
  // Perdeden çıkılan ilk adımda perde kalkar; sayfa yenilenince (önceki adım bilinmez) kalkış oynamaz.
  const [step, setStep] = useState({ view, lift: false })
  if (step.view !== view) setStep({ view, lift: step.view === 'curtain' })
  const teams = sortByRank(state.teams)
  return (
    <>
      {view === 'curtain' ? (
        <Curtain />
      ) : view === 'race' ? (
        state.race !== undefined && <RaceStage race={state.race} serverNow={state.server_now} receivedAt={receivedAt} />
      ) : view === 'first' ? (
        <Winner teams={teams} />
      ) : (
        <Place key={view} place={PLACE[view]} teams={teams} />
      )}
      {step.lift && view !== 'curtain' && <Curtain lift />}
    </>
  )
}

/** Marka renginde düz perde; bütün sahneyi örter, uyarı bantları üstünde kalır. */
function Curtain({ lift = false }: { lift?: boolean }): JSX.Element {
  const { t } = useTranslation('display')
  return (
    <section
      data-testid={lift ? 'curtain-lift' : 'curtain'}
      aria-hidden={lift || undefined}
      className={`${lift ? 'd-curtain-up pointer-events-none' : 'd-curtain'} absolute inset-0 z-(--z-sticky) flex flex-col items-center justify-center gap-8 bg-accent text-center text-on-accent`}
    >
      <h1 className="text-[9rem] leading-none font-title font-extrabold uppercase [font-stretch:118%]">{t('podium.title')}</h1>
      <p className="text-d-score font-semibold">{t('ceremony.curtain')}</p>
    </section>
  )
}

/** Üçüncü ya da ikinci: o sıradaki gruplar birlikte açılır, daha önce açılanlar altta listelenir. */
function Place({ place, teams }: { place: 2 | 3; teams: readonly RankedTeam[] }): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const group = teams.filter((team) => team.rank === place)
  return (
    <section data-testid="place" data-place={place} className="flex min-h-0 flex-1 flex-col gap-6" aria-labelledby="place-title">
      <h1 id="place-title" className="shrink-0 text-center text-d-title leading-none font-title font-extrabold uppercase [font-stretch:118%]">
        {t(place === 3 ? 'ceremony.third' : 'ceremony.second')}
      </h1>
      <div className="d-stamp flex min-h-0 flex-1 flex-wrap items-center justify-center gap-x-12 gap-y-6">
        {group.slice(0, MAX_TEAMS).map((team) => (
          <div key={team.id} className="flex max-w-[60rem] min-w-0 flex-col items-center gap-4 text-center">
            <TeamMark team={team} size={group.length === 1 ? '18rem' : '10rem'} />
            <span lang={team.name.locale} className={`max-w-full leading-tight font-extrabold wrap-anywhere ${group.length === 1 ? 'text-d-question' : 'text-d-score'}`}>
              {team.name.text}
            </span>
            <span className="font-mono text-d-score font-semibold tabular-nums">{t('ceremony.points', { count: team.total, total: formatNumber(team.total, i18n.language) })}</span>
          </div>
        ))}
        {group.length > MAX_TEAMS && <span className="font-mono text-d-score font-semibold">{t('podium.more', { count: group.length - MAX_TEAMS })}</span>}
      </div>
      <RestList teams={teams.filter((team) => team.rank > place)} moreKey="podium.more" />
    </section>
  )
}

/** Birinci: ekranı kazananın rengi kaplar (ortak birincilikte eşit dilimler). Yazı kâğıt üstündedir: kontrast grup renginden bağımsız. */
function Winner({ teams }: { teams: readonly RankedTeam[] }): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const winners = teams.filter((team) => team.rank === 1)
  const shown = winners.slice(0, MAX_TEAMS)
  const single = shown.length === 1
  return (
    <section data-testid="winner" className="d-stage-turn absolute inset-0 z-(--z-sticky) flex" aria-labelledby="winner-title">
      {shown.map((team) => (
        <div key={team.id} {...teamColorProps(team.color)} className="min-w-0 flex-1 bg-group" />
      ))}
      <div className="absolute inset-0 flex items-center justify-center px-(--safe-x) py-(--safe-y)">
        <div className="d-stamp flex max-h-full max-w-full flex-col items-center gap-8 rounded-2 border-(length:--bw-3) border-ink bg-paper px-12 py-10 text-center shadow-(--shadow-stamp)" style={{ animationDelay: 'var(--dur-stage)' }}>
          <h1 id="winner-title" className="text-d-title leading-none font-title font-extrabold uppercase [font-stretch:118%]">
            {t('ceremony.first', { count: winners.length })}
          </h1>
          <div className="flex max-w-full min-w-0 flex-wrap items-end justify-center gap-x-12 gap-y-6">
            {shown.map((team) => (
              <div key={team.id} className="flex max-w-full min-w-0 flex-col items-center gap-4">
                <TeamMark team={team} size={single ? '18rem' : '8rem'} />
                <span lang={team.name.locale} className={`max-w-full leading-tight font-extrabold wrap-anywhere ${single ? 'text-[6rem]' : 'text-d-score'}`}>
                  {team.name.text}
                </span>
              </div>
            ))}
            {winners.length > MAX_TEAMS && <span className="self-center font-mono text-d-score font-semibold">{t('podium.more', { count: winners.length - MAX_TEAMS })}</span>}
          </div>
          <p className="font-mono text-d-score font-semibold tabular-nums">
            {t('ceremony.points', { count: winners[0]?.total ?? 0, total: formatNumber(winners[0]?.total ?? 0, i18n.language) })}
          </p>
        </div>
      </div>
    </section>
  )
}
