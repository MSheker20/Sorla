import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayTeam } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'

import type { ScoreStatus } from './derive'
import { boardWindow, cutInfo, sortByRank, type CutInfo, type RankedTeam, type StageInfo } from './derive'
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

const ROW_REM = { single: 7.5, double: 3.25 } as const

/**
 * Puan tablosu, etap sonucu ve etap kapanışı sıralaması (DESIGN §5.1.6–5.1.8).
 * Sıralama yalnız sunucudaki `rank`/`total`'dan gelir. Eşit sıralar aynı numarayla yazılır.
 */
export function Board({ status, teams, rankBefore, stage = null, nextUp = null }: BoardProps): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const reduced = useReducedMotion()
  const listRef = useRef<HTMLDivElement>(null)
  const sorted = sortByRank(teams)
  const cut =
    (status === 'stage_results' || status === 'finished') && stage !== null ? cutInfo(sorted, stage.advanceCount, stage.tiePending) : null
  const tie = cut?.tie ?? null
  // 20'den fazla grupta ilk 20 sıra ya da kesmenin çevresi; geri kalanı özet satırında (DESIGN §5.1.6).
  const win = boardWindow(sorted.length, cut)
  const shown = sorted.slice(win.start, win.end)
  const hiddenAbove = win.start
  const hiddenBelow = sorted.length - win.end
  // scoreboard girişinde sıra, soru öncesi sıradan yenisine akar (DESIGN §6).
  const entering = status === 'scoreboard' && rankBefore.size > 0
  const beforeOrder = entering
    ? [...shown].sort((a, b) => (rankBefore.get(a.id) ?? Infinity) - (rankBefore.get(b.id) ?? Infinity)).map((team) => team.id)
    : null
  useFlip(listRef, shown.map((team) => team.id).join(','), !reduced, beforeOrder)
  const animate = !reduced && canAnimate()

  const double = shown.length > 10
  const rows = double ? Math.ceil(shown.length / 2) : Math.max(1, shown.length)
  const rowHeight = double ? ROW_REM.double : ROW_REM.single
  const ties = new Map<number, number>()
  for (const team of sorted) ties.set(team.rank, (ties.get(team.rank) ?? 0) + 1)


  return (
    <section className="flex min-h-0 flex-1 flex-col gap-6" aria-labelledby="board-title">
      <div className="flex shrink-0 items-center justify-between gap-8">
        <div>
          <h1 id="board-title" className="text-d-title leading-none font-title font-extrabold uppercase [font-stretch:118%]">
            {t(status === 'stage_results' && stage?.stageCount === 1 ? 'board.results' : `board.${status}`)}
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
        {shown.map((team, i) => {
          const index = win.start + i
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
              compact={double}
            />
          )
        })}
      </div>
      {(hiddenAbove > 0 || hiddenBelow > 0 || (status === 'scoreboard' && nextUp !== null)) && (
        <div className="flex shrink-0 items-baseline justify-between gap-8 font-mono text-d-meta font-semibold text-ink-muted">
          {hiddenAbove > 0 || hiddenBelow > 0 ? (
            <p data-testid="board-more">
              {[
                hiddenAbove > 0 ? t('board.more_above', { count: hiddenAbove }) : null,
                hiddenBelow > 0 ? t('board.more_below', { count: hiddenBelow }) : null,
              ]
                .filter((x) => x !== null)
                .join(' · ')}
            </p>
          ) : (
            <span />
          )}
          {status === 'scoreboard' && nextUp !== null && (
            <p data-testid="next-up">{nextUp.next <= nextUp.total ? t('board.next_up', nextUp) : t('board.stage_done')}</p>
          )}
        </div>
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
  team: RankedTeam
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
  /** İki sütun (10 üstü grup): 1080p'de 10 satır sığsın diye ad ve puan 40 px'e iner. */
  compact: boolean
}

function Row({ team, podium, tied, moved, lang, cutAbove, outcome, reduced, inTie, countFrom, lead, compact }: RowProps): JSX.Element {
  const { t } = useTranslation('display')
  const delta = team.question_delta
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
        className={`${lead ? 'd-lead-badge ' : ''}flex ${compact ? 'size-[2.75rem]' : 'size-[4.5rem]'} shrink-0 items-center justify-center rounded-1 font-mono text-d-meta font-semibold tabular-nums ${podium ? 'border-[length:var(--bw-3)] border-ink' : ''}`}
      >
        {formatNumber(team.rank, lang)}
        {tied && <span className="sr-only">{t('board.tied')}</span>}
      </span>
      <TeamMark team={team} size={compact ? '2.5rem' : '3.5rem'} />
      <span className="shrink-0 font-mono text-d-meta font-semibold tabular-nums">{team.number}</span>
      <span className={`min-w-0 flex-1 truncate ${compact ? 'text-[2.5rem]' : 'text-d-score'} leading-tight font-bold`} title={team.name.text}>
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
      <span className={`min-w-[8rem] shrink-0 text-right font-mono ${compact ? 'text-[2.5rem]' : 'text-d-score'} leading-none font-semibold tabular-nums`}>
        <CountUp to={team.total} from={countFrom} lang={lang} />
      </span>
    </div>
  )
}

const COUNT_MS = 700

/**
 * Puan sayacı: ilk çizimde `from` verildiyse toplam ondan akar (ease-out kübik), sıra hareketiyle aynı anda.
 * Ayrı bileşendir: her karede satır değil yalnız sayı yeniden çizilir. Yalnız girişte oynar; sonra gelen değişiklikler (ör. düzeltme) doğrudan yazılır.
 */
function CountUp({ to, from, lang }: { to: number; from: number | null; lang: string }): string {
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
  return formatNumber(value ?? to, lang)
}
