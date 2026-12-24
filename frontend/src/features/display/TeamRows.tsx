import { useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayTeam } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'

import { expectedTeams, sortByNumber } from './derive'

const MAX_NAMES = 5

/** Satırın ve ilk adın genişliği: ikisi de aynıysa sığan ad sayısı değişmez. */
function widths(row: HTMLDivElement | null): string {
  const first = row?.firstElementChild
  return `${String(row?.clientWidth)}:${first instanceof HTMLElement ? String(first.offsetWidth) : ''}`
}

/** Şıkkı ilk seçen grupların şekli ve adı, en çok iki satır; sığmayanlar "+N" olur (DESIGN §5.1.5). */
export function PickedNames({ teams }: { teams: readonly DisplayTeam[] }): JSX.Element {
  const row = useRef<HTMLDivElement>(null)
  const measured = useRef('')
  const most = Math.min(MAX_NAMES, teams.length)
  const [shown, setShown] = useState(most)
  // Üçüncü satıra taşıyorsa bir ad eksilt (çizimden önce, titreme olmaz); iki ad her zaman iki satıra sığar.
  useLayoutEffect(() => {
    const first = row.current?.firstElementChild
    const last = row.current?.lastElementChild
    if (measured.current === '') measured.current = widths(row.current)
    if (shown <= 2 || !(first instanceof HTMLElement) || !(last instanceof HTMLElement)) return
    if (last.offsetTop - first.offsetTop > first.offsetHeight * 1.5) setShown(shown - 1)
  }, [shown])
  // Genişlik (FitToHeight ölçeği) ya da yazı tipi sonradan değişirse baştan ölç.
  useEffect(() => {
    const el = row.current
    if (el === null || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => {
      const now = widths(el)
      if (now === measured.current) return
      measured.current = now
      setShown(most)
    })
    observer.observe(el)
    if (el.firstElementChild !== null) observer.observe(el.firstElementChild)
    return () => {
      observer.disconnect()
    }
  }, [most])
  const rest = teams.length - shown
  const chip = (team: DisplayTeam): JSX.Element => (
    <span
      key={team.id}
      data-team-id={team.id}
      title={team.name.text}
      className="inline-flex max-w-full min-w-0 items-center gap-2 rounded-1 bg-paper px-3 leading-[3.25rem] text-ink [font-stretch:80%]"
    >
      <TeamMark team={team} size="2.25rem" />
      <span className="truncate" lang={team.name.locale}>
        {team.name.text}
      </span>
    </span>
  )
  return (
    <div ref={row} className="mt-2 flex w-full min-w-0 flex-wrap items-center gap-2 overflow-hidden text-d-meta font-semibold whitespace-nowrap">
      {teams.slice(0, shown - 1).map(chip)}
      {/* Son ad ile "+N" birlikte sarar: "+N" alt satırda tek başına kalmaz. */}
      <span className="inline-flex max-w-full min-w-0 items-center gap-2">
        {teams.slice(shown - 1, shown).map(chip)}
        {rest > 0 && <span className="shrink-0 px-1 tabular-nums">+{rest}</span>}
      </span>
    </div>
  )
}

interface AnswerStripProps {
  teams: readonly DisplayTeam[]
  answered: number
  enabled: boolean
  /** Sayım metni; yoksa "7 / 12 yanıt". */
  label?: string
}

/** Cevap ilerlemesi: grup başına bir yuva; hangi şıkkın seçildiği gösterilmez (DESIGN §5.1.2). */
export function AnswerStrip({ teams, answered, enabled, label }: AnswerStripProps): JSX.Element {
  const { t } = useTranslation('display')
  const sorted = sortByNumber(teams)
  return (
    <div className="flex shrink-0 items-center gap-5" data-testid="answer-strip">
      <ul className="flex min-w-0 flex-1 list-none flex-wrap gap-2 p-0" aria-label={t('answers.strip')}>
        {sorted.map((team) => {
          const done = enabled && team.answered === true
          return (
            <li
              key={team.id}
              data-answered={done ? 'true' : 'false'}
              className={`${done ? 'd-slot-filled d-stamp' : 'd-slot'} flex size-[4rem] items-center justify-center`}
            >
              {done && <TeamMark team={team} size="3rem" label={team.name.text} />}
            </li>
          )
        })}
      </ul>
      <p className="shrink-0 font-mono text-d-meta font-semibold tabular-nums">
        {label ?? t('answers.count', { answered, total: expectedTeams(teams).length })}
      </p>
    </div>
  )
}
