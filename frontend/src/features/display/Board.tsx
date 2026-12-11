import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayTeam } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'

import type { ScoreStatus } from './derive'
import { cutInfo, sortByRank, type CutInfo, type StageInfo } from './derive'
import { formatDelta, formatNumber } from './format'
import { canAnimate, FLIP_ENTRY_DELAY_MS, FLIP_MS, useFlip } from './useFlip'
import { useReducedMotion } from '@/hooks/useReducedMotion'

interface BoardProps {
  status: ScoreStatus
  teams: readonly DisplayTeam[]
  /** Soru öncesi sıralar (team id → rank). Yoksa sıra değişimi çipi gösterilmez. */
  rankBefore: ReadonlyMap<string, number>
  /** Etap bilgisi; `stage_results`'ta kesme çizgisi ve eşitlik çipi buradan gelir. */
  stage?: StageInfo | null
  /** Soru arası: `scoreboard`'da sıradaki soru (host kontrollü ilerler; ekran kendiliğinden geçmez). */
  nextUp?: { next: number; total: number } | null
}

const ROW_REM = { single: 7.5, double: 5.75 } as const

/**
 * Puan tablosu, etap sonucu ve etap kapanışı sıralaması (DESIGN §5.1.6–5.1.8).
 * Sıralama yalnız sunucudaki `rank`/`total`'dan gelir. Eşit sıralar aynı numarayla yazılır.
 */
export function Board({ status, teams, rankBefore, stage = null, nextUp = null }: BoardProps): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const reduced = useReducedMotion()
  const listRef = useRef<HTMLDivElement>(null)
  const sorted = sortByRank(teams)
  // scoreboard girişinde sıra, soru öncesi sıradan yenisine akar (DESIGN §6).
  const entering = status === 'scoreboard' && rankBefore.size > 0
  const beforeOrder = entering
    ? [...sorted].sort((a, b) => (rankBefore.get(a.id) ?? Infinity) - (rankBefore.get(b.id) ?? Infinity)).map((team) => team.id)
    : null
  useFlip(listRef, sorted.map((team) => team.id).join(','), !reduced, beforeOrder)
  const animate = !reduced && canAnimate()

  const double = sorted.length > 10
  const rows = double ? Math.ceil(sorted.length / 2) : Math.max(1, sorted.length)
  const rowHeight = double ? ROW_REM.double : ROW_REM.single
  const ties = new Map<number, number>()
  for (const team of sorted) ties.set(team.rank, (ties.get(team.rank) ?? 0) + 1)

  const cut =
    (status === 'stage_results' || status === 'finished') && stage !== null ? cutInfo(sorted, stage.advanceCount, stage.tiePending) : null
  const tie = cut?.tie ?? null

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-6" aria-labelledby="board-title">
      <div className="flex shrink-0 items-center justify-between gap-8">
        <div>
          <h1 id="board-title" className="text-d-title leading-none font-extrabold uppercase [font-stretch:118%]">
            {t(`board.${status}`)}
          </h1>
          {cut !== null && stage !== null && stage.advanceCount !== null && (
            <p className="mt-2 text-d-meta text-ink-muted">{t('board.advance_rule', { count: stage.advanceCount })}</p>
          )}
        </div>
        {tie !== null && (
          <div className="d-chip shrink-0 flex-col items-start !gap-0 normal-case" data-tone="warn" data-testid="tie-notice">
            <span>= {t('board.tie_pending')}</span>
            <span className="text-ink-muted">{t('board.tie_slots', { slots: t('board.tie_spots', { count: tie.slots }), teams: t('board.tie_teams', { count: tie.end - tie.start }) })}</span>
          </div>
        )}
      </div>
      <div
        ref={listRef}
        data-testid="board"
        className={`${reduced ? '' : 'd-enter '}grid min-h-0 flex-1 content-start gap-x-8 gap-y-3`}
        style={{
          gridAutoFlow: double ? 'column' : 'row',
          gridTemplateRows: `repeat(${String(rows)}, minmax(0, ${String(rowHeight)}rem))`,
          gridTemplateColumns: double ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
        }}
      >
        {sorted.map((team, index) => {
          const before = rankBefore.get(team.id)
          const moved = before === undefined ? 0 : before - team.rank
          return (
            <Row
              key={team.id}
              team={team}
              podium={team.rank <= 3}
              tied={(ties.get(team.rank) ?? 1) > 1}
              moved={status === 'scoreboard' ? moved : 0}
              lang={i18n.language}
              cutAbove={cut !== null && index === cut.above}
              outcome={outcomeOf(cut, index)}
              reduced={reduced}
              countFrom={animate && entering && team.question_delta !== undefined ? team.total - team.question_delta : null}
              lead={!reduced && entering && team.rank === 1 && before !== undefined && before > 1}
              inTie={tie !== null && index >= tie.start && index < tie.end}
            />
          )
        })}
      </div>
      {status === 'scoreboard' && nextUp !== null && (
        <p data-testid="next-up" className="shrink-0 font-mono text-d-meta font-semibold text-ink-muted">
          {nextUp.next <= nextUp.total ? t('board.next_up', nextUp) : t('board.stage_done')}
        </p>
      )}
    </section>
  )
}

/** Kesme çizgisine göre satır sonucu; eşit blok içindeki satırlar karar gelene dek etiketsizdir. */
function outcomeOf(cut: CutInfo | null, index: number): 'advance' | 'out' | null {
  if (cut === null) return null
  if (cut.tie !== null && index >= cut.tie.start && index < cut.tie.end) return null
  return index < cut.above ? 'advance' : 'out'
}

interface RowProps {
  team: DisplayTeam
  podium: boolean
  tied: boolean
  moved: number
  lang: string
  /** Bu satırın hemen üstüne kesme çizgisi çizilir. */
  cutAbove: boolean
  /** Geçen/elenen etiketi (kesme çizgisi varken); eşit blokta null. */
  outcome: 'advance' | 'out' | null
  reduced: boolean
  /** Kesme noktasında eşit blok içinde: kesikli çerçeve. */
  inTie: boolean
  /** Toplam bu değerden akarak gelir (scoreboard girişi); null: doğrudan çizilir. */
  countFrom: number | null
  /** Bu soruyla liderliğe çıktı: sıra oturunca damga (DESIGN §6). */
  lead: boolean
}

function Row({ team, podium, tied, moved, lang, cutAbove, outcome, reduced, inTie, countFrom, lead }: RowProps): JSX.Element {
  const { t } = useTranslation('display')
  const delta = team.question_delta
  const total = useCountUp(team.total, countFrom)
  return (
    <div
      data-flip={team.id}
      data-rank={team.rank}
      data-tie={inTie ? 'true' : undefined}
      data-outcome={outcome ?? undefined}
      className={`${inTie ? 'd-slot bg-paper-2' : 'd-slot-filled'} ${lead ? 'd-lead ' : ''}relative flex min-w-0 items-center gap-5 px-5`}
      role="group"
      aria-label={team.name.text}
    >
      {cutAbove && (
        <span
          aria-hidden="true"
          data-testid="cut-line"
          className="absolute inset-x-0 -top-[0.375rem] border-t-[length:var(--bw-3)] border-dashed border-ink"
        />
      )}
      <span
        className={`${lead ? 'd-lead-badge ' : ''}flex size-[4.5rem] shrink-0 items-center justify-center rounded-1 font-mono text-d-meta font-semibold tabular-nums ${podium ? 'border-[length:var(--bw-3)] border-ink' : ''}`}
      >
        {formatNumber(team.rank, lang)}
        {tied && <span className="sr-only">{t('board.tied')}</span>}
      </span>
      <TeamMark team={team} size="3.5rem" />
      <span className="shrink-0 font-mono text-d-meta font-semibold tabular-nums">{team.number}</span>
      <span className="min-w-0 flex-1 truncate text-d-score leading-none font-bold" title={team.name.text}>
        {team.name.text}
      </span>
      {outcome === 'advance' && <span className="d-chip shrink-0" data-tone="ok"><span aria-hidden="true">✓ </span>{t('board.advances')}</span>}
      {outcome === 'out' && <span className="d-chip shrink-0 text-ink-muted"><span aria-hidden="true">✕ </span>{t('board.eliminated')}</span>}
      {moved !== 0 && (
        <span
          className={`${reduced ? '' : 'd-chip-in '}shrink-0 font-mono text-d-meta font-semibold`}
          aria-label={t(moved > 0 ? 'board.rank_up' : 'board.rank_down', { count: Math.abs(moved) })}
        >
          {moved > 0 ? '▲' : '▼'}
          {Math.abs(moved)}
        </span>
      )}
      {delta !== undefined && delta > 0 && (
        <span className={`${reduced ? '' : 'd-chip-in '}shrink-0 font-mono text-d-meta font-semibold text-ok`}>
          {formatDelta(delta, lang)}
        </span>
      )}
      <span className="min-w-[8rem] shrink-0 text-right font-mono text-d-score leading-none font-semibold tabular-nums">
        {formatNumber(total, lang)}
      </span>
    </div>
  )
}

const COUNT_MS = 700

/**
 * Puan sayacı: ilk çizimde `from` verildiyse toplam ondan akar (ease-out kübik), sıra hareketiyle aynı anda.
 * Yalnız girişte oynar; sonra gelen değişiklikler (ör. düzeltme) doğrudan yazılır.
 */
function useCountUp(to: number, from: number | null): number {
  const [entry] = useState(() => (from !== null && from !== to ? { from, to } : null))
  const [value, setValue] = useState<number | null>(entry?.from ?? null)
  useEffect(() => {
    if (entry === null) return
    let frame = 0
    const start = performance.now() + FLIP_ENTRY_DELAY_MS + (FLIP_MS - COUNT_MS) / 2
    const tick = (now: number): void => {
      const k = Math.min(1, Math.max(0, (now - start) / COUNT_MS))
      setValue(k < 1 ? Math.round(entry.from + (entry.to - entry.from) * (1 - (1 - k) ** 3)) : null)
      if (k < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [entry])
  return value ?? to
}
