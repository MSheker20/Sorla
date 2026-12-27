import { useContext, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayTeam } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'

import { sortByRank, type RankedTeam } from './derive'
import { formatNumber } from './format'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { OptionStyleContext } from '@/themes/optionShapes'

interface PodiumProps {
  teams: readonly DisplayTeam[]
}

/**
 * Basamak yükseklikleri puana değil sıraya bağlıdır (DESIGN §5.1.8); podyum alanının yüzdesi olarak verilir ki
 * pul + ad + puan ile birlikte 1080p'de başlığa taşmasın (eski sabit 360/260/200 px oranı korunur).
 */
const STEP_PCT = { 1: 40, 2: 29, 3: 22 } as const
/** Uzun ad (iki satır) ve kalabalık alt şerit birlikteyken: pul, rakam ve basamak küçülür, üç yükseklik ayrı kalır. */
const STEP_PCT_TIGHT: Readonly<Record<1 | 2 | 3, number>> = { 1: 34, 2: 26, 3: 20 }
const TIGHT_REST = 3
/** Görsel dizilim: 2 · 1 · 3. */
/** Damga serisi 3 → 2 → 1, 800 ms arayla (DESIGN §5.1.8). */
const STAMP_DELAY_MS = { 3: 0, 2: 800, 1: 1600 } as const
const ORDER = [2, 1, 3] as const

/** Alt listede adıyla gösterilen son sıra. */
const REST_MAX_RANK = 10
/** Bir basamakta (eşitlikte) pulu çizilen en çok grup; fazlası "+N". Başlıkta adı yazılan en çok birinci. */
const STEP_MAX = 3
/** Bundan uzun ad küçük yazılır; iki satıra 24 karakter sığar. */
const LONG_NAME = 16
const WINNER_NAMES_MAX = 5

/** Yarışma finali: ilk 3 podyum + altta kalan sıralar tek satır şeridi (DESIGN §5.1.8). */

export function Podium({ teams }: PodiumProps): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const reduced = useReducedMotion()
  const style = useContext(OptionStyleContext)
  const sorted = sortByRank(teams)
  const winners = sorted.filter((team) => team.rank === 1)
  const rest = sorted.filter((team) => team.rank > 3)
  const tight = rest.length > TIGHT_REST && sorted.some((team) => team.rank <= 3 && team.name.text.length > LONG_NAME)

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-6" aria-labelledby="podium-title">
      <h1
        id="podium-title"
        className="shrink-0 text-center text-d-title leading-none font-title font-extrabold uppercase tracking-[0.4em] [font-stretch:118%]"
      >
        {t(style === 'arcade' ? 'podium.title_arcade' : 'podium.title')}
      </h1>
      <p data-testid="final-banner" className="shrink-0 text-center font-mono text-d-meta font-semibold text-ink-muted">
        {t('podium.over')}
        {winners.length > 0 && (
          <span className="ml-6 text-ink">
            {t('podium.winner', {
              count: winners.length,
              names: [
                ...winners.slice(0, WINNER_NAMES_MAX).map((w) => w.name.text),
                ...(winners.length > WINNER_NAMES_MAX ? [t('podium.more', { count: winners.length - WINNER_NAMES_MAX })] : []),
              ].join(' · '),
            })}
          </span>
        )}
      </p>
      <div data-testid="podium" className="flex min-h-0 flex-1 items-end justify-center gap-8">
        {ORDER.map((place) => {
          // Beraberlikte aynı basamağa birden çok pul yan yana gelir.
          const group = sorted.filter((team) => team.rank === place)
          if (group.length === 0) return null
          const marks = group.slice(0, STEP_MAX)
          return (
            <div key={place} data-place={place} className="flex h-full min-w-0 flex-col items-center justify-end gap-3">
              <div className="flex max-w-full min-w-0 items-end gap-4">
                {marks.map((team) => (
                  <div
                    key={team.id}
                    className={`${reduced ? '' : 'd-stamp '}flex max-w-[28rem] min-w-0 flex-col items-center gap-2 text-center`}
                    style={reduced ? undefined : { animationDelay: `${String(STAMP_DELAY_MS[place])}ms` }}
                  >
                    <TeamMark team={team} size={tight ? '6rem' : '9rem'} label={team.name.text} />
                    <span
                      lang={team.name.locale}
                      className={`line-clamp-2 max-w-full leading-tight font-bold text-balance wrap-anywhere ${
                        marks.length > 1 || team.name.text.length > LONG_NAME ? 'text-[3rem]' : 'text-d-score'
                      }`}
                    >
                      {team.name.text}
                    </span>
                    <span className="font-mono text-d-meta font-semibold tabular-nums">
                      {formatNumber(team.total, i18n.language)}
                    </span>
                  </div>
                ))}
                {marks.length < group.length && (
                  <span data-testid="step-more" className="shrink-0 self-center font-mono text-d-score font-semibold tabular-nums">
                    {t('podium.more', { count: group.length - marks.length })}
                  </span>
                )}
              </div>
              <div
                className={`d-slot-filled flex w-[28rem] max-w-full shrink-0 items-start justify-center font-mono leading-none font-semibold ${tight ? 'pt-1 text-[4rem]' : 'pt-3 text-[6rem]'}`}
                style={{ height: `${String((tight ? STEP_PCT_TIGHT : STEP_PCT)[place])}%` }}
              >
                {place}
              </div>
            </div>
          )
        })}
      </div>
      <RestList teams={rest} moreKey="board.more_below" />
    </section>
  )
}

/** Alt liste: çok grupta 10. sıraya dek; gerisi tek satırda sayılır. */
export function RestList({ teams, moreKey }: { teams: readonly RankedTeam[]; moreKey: 'board.more_below' | 'podium.more' }): JSX.Element | null {
  const { t, i18n } = useTranslation('display')
  if (teams.length === 0) return null
  const shown = teams.filter((team) => team.rank <= REST_MAX_RANK)
  return (
    <ul className="flex shrink-0 list-none flex-wrap gap-x-8 gap-y-2 p-0" aria-label={t('podium.rest')}>
      {shown.map((team) => (
        <li key={team.id} data-rank={team.rank} className="flex items-center gap-3 font-mono text-d-meta leading-tight font-semibold">
          <span className="tabular-nums">{formatNumber(team.rank, i18n.language)}</span>
          <TeamMark team={team} size="2.5rem" />
          <span lang={team.name.locale} className="max-w-[26rem] truncate font-sans [font-stretch:80%]">
            {team.name.text}
          </span>
          <span className="tabular-nums">{formatNumber(team.total, i18n.language)}</span>
        </li>
      ))}
      {teams.length > shown.length && (
        <li data-testid="podium-more" className="font-mono text-d-meta font-semibold text-ink-muted">
          {t(moreKey, { count: teams.length - shown.length })}
        </li>
      )}
    </ul>
  )
}
