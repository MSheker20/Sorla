import type { JSX } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'

import type { DisplayEntry, DisplayOption, DisplayQuestion, DisplayState, DisplayTeam, DisplayVersus, Text, VersusMatch } from '@/api/types'
import { OptionShape } from '@/components/OptionTile'
import { RichText } from '@/components/RichText'
import { questionFontFamily } from '@/lib/fonts'
import { plainText } from '@/lib/richText'
import { safeAssetUrl } from '@/lib/theme'
import { currentMatch, isFinalMatch, matchOrdinal, roundCount } from '@/lib/versus'

import { expectedTeams, groupByOption, isClosing, textTier, timeLimitOf } from './derive'
import { FitToHeight } from './FitToHeight'
import { AnswerStrip, PickedNames } from './TeamRows'
import { TimerRing } from './TimerRing'

const TITLE_TIER = ['text-[5.5rem]', 'text-[4.5rem]', 'text-[3.75rem]', 'text-[3rem]', 'text-[2.5rem]', 'text-[2.25rem]'] as const
const NAME_TIER = ['text-[6rem]', 'text-[4.5rem]', 'text-[3.5rem]', 'text-[3rem]'] as const
const CHAMPION_TIER = ['text-[11rem]', 'text-[8.5rem]', 'text-[6rem]', 'text-[5rem]'] as const

interface VersusStageProps {
  state: DisplayState
  question: DisplayQuestion
  versus: DisplayVersus
  receivedAt: number
}

/** "O mu bu mu" (DESIGN §5.1.10): tablo → eşleşme → sonuç; final sonuçlanınca şampiyon. */
export function VersusStage({ state, question, versus, receivedAt }: VersusStageProps): JSX.Element | null {
  const { t } = useTranslation('display')
  const match = currentMatch(versus)
  if (match === undefined) return null
  const status = state.session?.status ?? ''
  const winner = status === 'revealed' ? versus.entries.find((e) => e.id === match.winner_entry_id) : undefined
  if (winner !== undefined && isFinalMatch(match, versus.matches)) {
    return <Champion question={question.text} text={winner.text} imageUrl={winner.image_url} counts={question.options.map((o) => state.option_counts?.[o.id] ?? 0)} />
  }
  const { n, total } = matchOrdinal(versus)
  const boost = question.text_size === 'huge' ? 2 : question.text_size === 'large' ? 1 : 0
  const title = TITLE_TIER[Math.max(0, 1 + textTier(plainText(question.text.text).length, [50, 100, 200]) - boost)]
  return (
    <FitToHeight>
      <div className="d-enter flex min-h-(--fit-h) flex-col gap-6 pr-2 pb-2" data-testid="versus-stage">
        <div className="flex shrink-0 items-center justify-between gap-6">
          <h1 className={`${title ?? TITLE_TIER[1]} min-w-0 leading-[1.1] font-extrabold`} lang={question.text.locale} style={{ fontFamily: questionFontFamily(question.font) }}>
            <RichText text={question.text.text} />
          </h1>
          <p className="shrink-0 text-right font-mono text-d-meta leading-tight font-semibold">
            {roundLabel(t, match.round, roundCount(versus.matches))}
            <span className="block text-ink-muted">{t('versus.match', { n, total })}</span>
          </p>
        </div>
        {status === 'question_shown' ? (
          <Bracket versus={versus} current={match} />
        ) : (
          <MatchView state={state} question={question} versus={versus} match={match} status={status} receivedAt={receivedAt} />
        )}
      </div>
    </FitToHeight>
  )
}

function roundLabel(t: TFunction<'display'>, round: number, rounds: number): string {
  if (round === rounds) return t('versus.final')
  if (round === rounds - 1) return t('versus.semifinal')
  return t('versus.round', { n: round })
}

// ---- Tablo ----

/** Bir sütuna sığan en çok eşleşme; daha kalabalık tur iki sütuna bölünür ve küçük tabloyla gösterilir. */
const COLUMN_MAX = 4

function Bracket({ versus, current }: { versus: DisplayVersus; current: VersusMatch }): JSX.Element {
  const { t } = useTranslation('display')
  const rounds = roundCount(versus.matches)
  const inRound = (round: number): VersusMatch[] => versus.matches.filter((m) => m.round === round)
  const now = inRound(current.round)
  if (now.length > COLUMN_MAX) {
    return (
      <div className="flex min-h-0 flex-1 items-stretch gap-8" data-testid="versus-round">
        <ol className="grid flex-1 list-none grid-flow-col grid-cols-2 grid-rows-4 gap-x-8 gap-y-5 p-0" aria-label={roundLabel(t, current.round, rounds)}>
          {now.map((m) => (
            <li key={m.id} className="flex min-w-0 items-center">
              <MatchBox match={m} entries={versus.entries} current={m.id === current.id} />
            </li>
          ))}
        </ol>
        <MiniBracket matches={versus.matches} currentId={current.id} />
      </div>
    )
  }
  const first = Math.max(1, rounds - Math.log2(COLUMN_MAX))
  const columns = Array.from({ length: rounds - first + 1 }, (_, i) => first + i)
  return (
    <div className="flex min-h-0 flex-1 gap-12" data-testid="versus-bracket">
      {columns.map((round) => (
        <section key={round} className="flex min-w-0 flex-1 flex-col gap-3" aria-label={roundLabel(t, round, rounds)}>
          <h2 className={`font-mono text-d-meta leading-tight font-semibold ${round === current.round ? '' : 'text-ink-muted'}`}>{roundLabel(t, round, rounds)}</h2>
          <ol className="flex flex-1 list-none flex-col p-0">
            {inRound(round).map((m) => (
              <li key={m.id} className="relative flex min-h-[11rem] flex-1 items-center">
                {round > first && <span aria-hidden="true" className="absolute top-1/2 -left-6 w-6 border-t-[length:var(--bw-2)] border-line" />}
                <MatchBox match={m} entries={versus.entries} current={m.id === current.id} />
                {round < rounds && (
                  <span
                    aria-hidden="true"
                    className={`absolute -right-6 h-1/2 w-6 border-r-[length:var(--bw-2)] border-line ${m.slot % 2 === 0 ? 'top-1/2 border-t-[length:var(--bw-2)]' : 'bottom-1/2 border-b-[length:var(--bw-2)]'}`}
                  />
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  )
}

function MatchBox({ match, entries, current }: { match: VersusMatch; entries: readonly DisplayEntry[]; current: boolean }): JSX.Element {
  const { t } = useTranslation('display')
  const bye = match.decided_by === 'bye'
  const row = (id: string | null): JSX.Element => {
    const entry = entries.find((e) => e.id === id)
    const won = id !== null && match.winner_entry_id === id
    const lost = match.winner_entry_id !== null && !won
    return (
      <span className={`flex h-[4rem] min-w-0 items-center gap-3 px-4 text-d-meta leading-none ${won && !bye ? 'font-extrabold' : 'font-semibold'} ${lost || entry === undefined ? 'text-ink-muted' : ''}`}>
        {entry === undefined ? (
          <>
            <span aria-hidden="true">?</span>
            <span className="sr-only">{t('versus.tbd')}</span>
          </>
        ) : (
          <span className={`truncate py-1 ${lost ? 'line-through' : ''}`} lang={entry.text.locale}>
            {entry.text.text}
          </span>
        )}
        {won && !bye && (
          <span className="ml-auto shrink-0">
            <span aria-hidden="true">✓</span>
            <span className="sr-only">{t('versus.winner')}</span>
          </span>
        )}
      </span>
    )
  }
  return (
    <div
      data-match-id={match.id}
      aria-current={current ? 'step' : undefined}
      className={`w-full min-w-0 rounded-2 bg-paper ${current ? 'border-[length:var(--bw-3)] border-accent shadow-(--shadow-stamp)' : bye ? 'border-[length:var(--bw-2)] border-dashed border-line' : 'border-[length:var(--bw-2)] border-ink'}`}
    >
      {row(match.entry_a_id)}
      {bye ? (
        <span className="flex h-[3rem] items-center border-t-[length:var(--bw-1)] border-line px-4 font-mono text-[2rem] leading-none text-ink-muted">{t('versus.bye')}</span>
      ) : (
        <div className="border-t-[length:var(--bw-1)] border-line">{row(match.entry_b_id)}</div>
      )}
    </div>
  )
}

/** Kalabalık turda tablonun tamamı: yalnız kutular, geçerli eşleşme dolu (metin yanındaki listededir). */
function MiniBracket({ matches, currentId }: { matches: readonly VersusMatch[]; currentId: string }): JSX.Element {
  const rounds = roundCount(matches)
  const height = 2 ** (rounds - 1) * 12
  return (
    <svg viewBox={`0 0 ${String(rounds * 22)} ${String(height)}`} className="w-[24rem] shrink-0 self-center text-ink-muted" aria-hidden="true" focusable="false">
      {matches.map((m) => {
        const step = 12 * 2 ** (m.round - 1)
        const y = step * (m.slot + 0.5)
        const x = (m.round - 1) * 22
        return (
          <g key={m.id}>
            {m.round < rounds && <path d={`M${String(x + 16)} ${String(y)} h3 V${String(step * 2 * (Math.floor(m.slot / 2) + 0.5))} h3`} fill="none" stroke="currentColor" />}
            <rect x={x + 1} y={y - 4} width="15" height="8" rx="1.5" stroke="currentColor" className={m.id === currentId ? 'fill-accent text-accent' : m.winner_entry_id !== null ? 'fill-line' : 'fill-paper'} />
          </g>
        )
      })}
    </svg>
  )
}

// ---- Eşleşme ve sonuç ----

interface MatchViewProps {
  state: DisplayState
  question: DisplayQuestion
  versus: DisplayVersus
  match: VersusMatch
  status: string
  receivedAt: number
}

function MatchView({ state, question, versus, match, status, receivedAt }: MatchViewProps): JSX.Element {
  const { t } = useTranslation('display')
  const revealed = status === 'revealed'
  const remaining = state.session?.remaining_ms ?? null
  const picks = revealed ? groupByOption(state.teams) : new Map<string, DisplayTeam[]>()
  // Sunucu sayımı yalnız açılışta ya da canlı sayım açıkken gönderir (PC §5.1).
  const counts = state.option_counts
  const total = question.options.reduce((sum, o) => sum + (counts?.[o.id] ?? 0), 0)
  const entryOf = (id: string): DisplayEntry | undefined => versus.entries.find((e) => e.id === id)
  const hasImage = question.options.some((o) => entryOf(o.id)?.image_url !== undefined)
  const tie = revealed && match.winner_entry_id === null
  const answered = state.teams.filter((team) => team.answered === true).length
  const chip = status === 'paused' ? t('state.paused') : isClosing(status, remaining) ? t('state.closing') : status === 'locked' ? t(remaining !== null && remaining > 0 ? 'state.locked' : 'state.time_up') : null

  return (
    <>
      <div className="grid min-h-0 flex-1 grid-cols-[1fr_auto_1fr] items-stretch gap-8">
        {question.options.slice(0, 2).map((option, i) => (
          <SideCard
            key={`${match.id}-${option.id}`}
            option={option}
            index={i}
            imageUrl={entryOf(option.id)?.image_url}
            hasImage={hasImage}
            locked={status === 'locked'}
            result={!revealed || tie ? undefined : match.winner_entry_id === option.id ? 'won' : 'lost'}
            count={counts?.[option.id]}
            total={total}
            picks={picks.get(option.id) ?? []}
          />
        ))}
        {/* Ortadaki sütun: okuma sırasında kartlardan sonra gelir. */}
        <div className="col-start-2 row-start-1 flex w-[17rem] flex-col items-center justify-center gap-5 text-center">
          {revealed ? (
            tie ? (
              <span className="d-stamp-tilt rounded-1 border-[length:var(--bw-3)] border-accent px-4 py-2 font-mono text-[3rem] leading-none font-semibold text-accent uppercase">
                {t(total === 0 ? 'versus.no_votes' : 'versus.tie')}
              </span>
            ) : (
              (match.decided_by === 'coin' || match.decided_by === 'host') && <span className="d-chip">{t(match.decided_by === 'coin' ? 'versus.by_coin' : 'versus.by_host')}</span>
            )
          ) : (
            <>
              <div className="relative size-[14rem] shrink-0">
                <div className="origin-top-left scale-[0.7]">
                  <TimerRing status={status} sqId={match.id} remainingMs={remaining} timeLimitMs={timeLimitOf(state)} receivedAt={receivedAt} />
                </div>
                {/* Yer kaplamaz: yazı çıkınca halka yerinden oynamaz. */}
                {chip !== null && (
                  <div className="absolute top-full left-1/2 mt-5 w-[17rem] -translate-x-1/2">
                    <span className="d-chip" data-tone={status === 'locked' ? undefined : 'warn'}>
                      {chip}
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
          {!revealed && <span className="text-[5rem] leading-none font-extrabold">{t('versus.or')}</span>}
        </div>
      </div>
      {!revealed && <AnswerStrip teams={state.teams} answered={answered} enabled label={t('versus.voted', { count: answered, total: expectedTeams(state.teams).length })} />}
    </>
  )
}

interface SideCardProps {
  option: DisplayOption
  index: number
  imageUrl: string | undefined
  hasImage: boolean
  locked: boolean
  result: 'won' | 'lost' | undefined
  /** Yoksa sayım gizlidir. */
  count: number | undefined
  total: number
  picks: readonly DisplayTeam[]
}

function SideCard({ option, index, imageUrl, hasImage, locked, result, count, total, picks }: SideCardProps): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const share = count === undefined || total === 0 ? 0 : count / total
  const url = safeAssetUrl(imageUrl)
  const motion = result === 'won' ? 'd-rise overflow-visible' : result === 'lost' ? 'opacity-60 overflow-hidden transition-opacity duration-500 motion-reduce:transition-none' : 'd-deal overflow-hidden'
  return (
    <section
      data-option-id={option.id}
      data-result={result}
      data-opt={String(index)}
      aria-label={option.text.text}
      className={`${motion} ${index === 0 ? 'col-start-1' : 'col-start-3'} relative row-start-1 flex min-h-[28rem] min-w-0 flex-col gap-5 rounded-2 border-[length:var(--bw-3)] border-ink p-6 pb-[3rem] shadow-(--shadow-stamp) ${locked ? 'bg-paper-2' : 'bg-paper'}`}
      style={result === undefined ? { animationDelay: `${String(index * 90)}ms` } : undefined}
    >
      <div className="flex shrink-0 items-center justify-between gap-4">
        <span className="flex h-[5rem] items-center gap-3 rounded-1 bg-opt px-4 font-mono text-d-option leading-none font-semibold text-opt-on">
          <OptionShape index={index} size="3rem" />
          {option.label}
        </span>
        {result === 'won' && <span className="d-chip">{t('versus.winner')}</span>}
        {count !== undefined && (
          <span className="text-right font-mono text-d-meta leading-tight font-semibold tabular-nums">
            {new Intl.NumberFormat(i18n.language, { style: 'percent' }).format(share)}
            <span className="block">{t('versus.votes', { count })}</span>
          </span>
        )}
      </div>
      {hasImage && (
        <div className="flex h-[22rem] min-h-0 grow items-center justify-center overflow-hidden rounded-1 bg-paper-2">{url !== null && <img src={url} alt="" className="size-full object-contain" />}</div>
      )}
      <p
        className={`flex items-center justify-center text-center leading-[1.1] font-extrabold ${hasImage ? '' : 'grow'} ${NAME_TIER[Math.min(3, textTier(option.text.text.length, [14, 28, 50]) + (hasImage ? 1 : 0))] ?? NAME_TIER[3]}`}
        lang={option.text.locale}
      >
        <span className="min-w-0 wrap-anywhere">{option.text.text}</span>
      </p>
      {picks.length > 0 && <PickedNames key={picks.map((team) => team.id + team.name.text).join()} teams={picks} />}
      {count !== undefined && (
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[1.75rem] overflow-hidden rounded-b-1 bg-paper-2">
          <span
            data-testid="vote-bar"
            className="block size-full origin-left bg-opt transition-transform duration-700 ease-out motion-reduce:transition-none"
            style={{ transform: `scaleX(${String(share)})` }}
          />
        </span>
      )}
    </section>
  )
}

// ---- Şampiyon ----

/** Tablonun kazananı; oyun yalnız oylamadan oluşuyorsa finalde podyumun yerini alır. */
export function Champion({ question, text, imageUrl, counts }: { question: Text; text: Text; imageUrl: string | undefined; counts?: readonly number[] }): JSX.Element {
  const { t } = useTranslation('display')
  const url = safeAssetUrl(imageUrl)
  return (
    <FitToHeight>
      <section data-testid="champion" aria-labelledby="champion-name" className="flex min-h-(--fit-h) flex-col items-center justify-center gap-8 text-center">
        <p className="text-d-title leading-none font-title font-extrabold tracking-[0.2em] text-accent uppercase [font-stretch:118%]">{t('versus.champion')}</p>
        {url !== null && <img src={url} alt="" className="d-stamp h-[32rem] max-w-full rounded-2 border-[length:var(--bw-3)] border-ink object-contain shadow-(--shadow-stamp)" />}
        <h1 id="champion-name" lang={text.locale} className={`d-stamp max-w-full leading-[1.05] font-extrabold wrap-anywhere ${CHAMPION_TIER[Math.min(3, textTier(text.text.length, [14, 28, 50]) + (url === null ? 0 : 1))] ?? CHAMPION_TIER[3]}`}>
          {text.text}
        </h1>
        <p className="text-d-meta leading-tight font-semibold text-ink-muted" lang={question.locale}>
          <RichText text={question.text} />
          {counts !== undefined && <span className="ml-6 font-mono tabular-nums">{counts.join(' – ')}</span>}
        </p>
      </section>
    </FitToHeight>
  )
}
