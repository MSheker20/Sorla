import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { AnswerChoice } from '@/api/client'
import type { HostQuestion, HostState, HostTeam } from '@/api/types'
import { optionPos } from '@/components/optionPos'
import { TeamMark } from '@/components/team/TeamMark'
import { formatDecimal, parseDecimal } from '@/lib/decimal'

import {
  answerScope,
  canEditAnswers,
  canTeamAnswer,
  isAnswerCorrect,
  isPlainKey,
  optionLabelOfKey,
  ownsLetterKeys,
  pickText,
  shortOptionLabel,
} from './hostLogic'
import { RemoveTeamsDialog } from './TeamDialogs'
import { StageResults } from './StageResults'
import { ChangeAnswerDialog, TeamDialog } from './TeamDialog'
import { btnSecondary, toggleCls } from './ui'
import type { AnswerWriter } from './useAnswerWriter'
import type { HostRunner } from './useHostRunner'

/** Açık giriş grup sınırı (PC §3.7; sunucuda maxOpenTeams). */
const MAX_OPEN_TEAMS = 100
const PHONE_WRAP_FROM = 5

export type Notify = (text: string, undo?: () => void) => void

interface TeamPaneProps {
  state: HostState
  /** Grup adları için arayüz dili sırası. */
  locales: readonly string[]
  /** Şık metinleri (doğru/yanlış) için içerik dili sırası. */
  contentLocales: readonly string[]
  runner: HostRunner
  connected: boolean
  writer: AnswerWriter
  notify: Notify
  onPoints: (teamId: string) => void
  tieSelection: string[]
  onSelectTie: (teamIds: string[]) => void
}

/** Sağ bölge: cevap sürerken hızlı giriş tablosu, açılınca doğru/yanlış, puan tablosunda sıralama (DESIGN §5.2). */
export function TeamPane(props: TeamPaneProps): JSX.Element {
  const { state, locales, contentLocales, runner, connected, writer, notify, onPoints } = props
  const { t, i18n } = useTranslation('host')
  const status = state.session?.status ?? ''
  const question = status === 'lobby' || status === 'slide_shown' ? undefined : state.question
  const sqId = answerScope(question) ?? null
  const versus = question?.type === 'versus'
  const editable = question !== undefined && canEditAnswers(status)
  const entry = editable && question.answer_mode !== 'players'
  const numeric = question?.type === 'numeric'
  const ranking = status === 'scoreboard'

  const [pointer, setPointer] = useState<{ sqId: string | null; teamId: string } | null>(null)
  // "Bekleyenler" süzgeci açıldığı andaki listeyi dondurur: cevaplanan satır elin altından kaymasın.
  const [filter, setFilter] = useState<{ sqId: string | null; ids: readonly string[] } | null>(null)
  const [removing, setRemoving] = useState(false)
  const [openTeam, setOpenTeam] = useState<string | null>(null)
  const [change, setChange] = useState<{ teamId: string; choice: AnswerChoice | null } | null>(null)
  const rows = useRef(new Map<string, HTMLLIElement>())

  const waitingIds = editable ? state.teams.filter((tm) => canTeamAnswer(state, tm) && writer.choiceOf(tm) === null).map((tm) => tm.id) : []
  const frozen = editable && filter?.sqId === sqId ? filter.ids : null
  let teams = state.teams
  if (frozen !== null) teams = teams.filter((tm) => frozen.includes(tm.id))
  if (ranking) teams = [...teams].sort((a, b) => Number(a.status === 'withdrawn') - Number(b.status === 'withdrawn') || a.rank - b.rank || a.number - b.number)
  const enterable = teams.filter((tm) => canTeamAnswer(state, tm))
  const pointed = !entry
    ? undefined
    : (enterable.find((tm) => pointer?.sqId === sqId && tm.id === pointer.teamId) ?? enterable.find((tm) => waitingIds.includes(tm.id)) ?? enterable[0])

  const nameOf = (team: HostTeam): string => pickText(team.name, locales)
  const goTo = (teamId: string): void => {
    setPointer({ sqId, teamId })
    const row = rows.current.get(teamId)
    // Yalnız satır görünmüyorsa kaydırır.
    if (typeof row?.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' })
    if (numeric) row?.querySelector('input')?.focus({ preventScroll: true })
  }
  const goNext = (teamId: string): void => {
    const i = enterable.findIndex((tm) => tm.id === teamId)
    const next = [...enterable.slice(i + 1), ...enterable.slice(0, i)].find((tm) => waitingIds.includes(tm.id))
    if (next !== undefined) goTo(next.id)
    else {
      setPointer({ sqId, teamId })
      // Herkes girildi: sayı alanından çıkılır ki Boşluk yine birincil eylem olsun.
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    }
  }
  /** Cevabı yazar; `reason` yalnız var olan cevap değişirken kayda geçer. */
  const apply = (team: HostTeam, choice: AnswerChoice | null, reason: string): void => {
    const before = writer.choiceOf(team)
    writer.write(team.id, choice, reason)
    if (before !== null) {
      notify(t(choice === null ? 'entry.deleted' : 'entry.corrected', { name: nameOf(team) }), () => {
        writer.write(team.id, before, t('entry.reason_undo'))
      })
    }
  }
  const request = (team: HostTeam, choice: AnswerChoice | null): void => {
    const current = writer.choiceOf(team)
    // Oy kesindir: yalnız kaydedilemeyen seçim değişebilir.
    if (versus && (choice === null || (current !== null && writer.phaseOf(team) !== 'error'))) return
    if (choice === current) {
      if (choice !== null) goNext(team.id)
      return
    }
    // Grubun kendi gönderdiği cevap (ya da yalnız grupların girdiği soru) neden sorulmadan değişmez.
    if (team.answer?.source === 'player' || question?.answer_mode === 'players') {
      setChange({ teamId: team.id, choice })
      return
    }
    apply(team, choice, t('entry.reason_wrong'))
    if (choice === null) goTo(team.id)
    else goNext(team.id)
  }

  const onKey = (e: KeyboardEvent): void => {
    if (!entry || pointed === undefined || e.ctrlKey || e.metaKey || e.altKey || ownsLetterKeys(e.target)) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (e.target instanceof HTMLElement && e.target.closest('[role="tablist"], [aria-haspopup="menu"]') !== null) return
      e.preventDefault()
      const to = enterable[enterable.findIndex((tm) => tm.id === pointed.id) + (e.key === 'ArrowDown' ? 1 : -1)]
      if (to !== undefined) goTo(to.id)
      return
    }
    if (!connected || !isPlainKey(e)) return
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      request(pointed, null)
      return
    }
    const label = optionLabelOfKey(e.key)
    const option = label === null ? undefined : question.options.find((o) => o.label === label)
    if (option !== undefined) {
      e.preventDefault()
      request(pointed, option.id)
    }
  }
  const handler = useRef(onKey)
  useEffect(() => {
    handler.current = onKey
  })
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      handler.current(e)
    }
    document.addEventListener('keydown', down)
    return () => {
      document.removeEventListener('keydown', down)
    }
  }, [])

  const choiceText = (choice: AnswerChoice): string => {
    if (typeof choice === 'number') return formatDecimal(choice, i18n.language)
    const option = question?.options.find((o) => o.id === choice)
    return question === undefined || option === undefined ? '?' : shortOptionLabel(question.type, option, contentLocales)
  }

  const lastLabel = question?.options[question.options.length - 1]?.label ?? ''
  const title = status === 'stage_results' || ranking ? t('teams.ranking') : entry ? t(versus ? 'versus.entry' : 'teams.entry') : t('teams.label')
  const team = state.teams.find((tm) => tm.id === openTeam)
  const changing = state.teams.find((tm) => tm.id === change?.teamId)

  return (
    <section aria-label={t('teams.label')} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 shrink-0 items-center gap-2">
        <h2 className="text-md font-bold whitespace-nowrap">{title}</h2>
        <span className="min-w-0 flex-1 text-sm text-ink-muted">
          <span className="max-lg:hidden">{entry && (numeric ? t('teams.keys_numeric') : t('teams.keys', { last: lastLabel }))}</span>
          {status === 'lobby' && state.game.join_mode === 'open' && t('teams.count', { count: state.teams.length, max: MAX_OPEN_TEAMS })}
        </span>
        {status === 'lobby' && state.game.join_mode === 'open' && state.teams.length > 0 && (
          <button
            type="button"
            className={btnSecondary}
            disabled={!connected}
            onClick={() => {
              setRemoving(true)
            }}
          >
            {t('actions.remove_teams')}
          </button>
        )}
        {editable && (
          <>
            <button
              type="button"
              className={toggleCls}
              aria-pressed={frozen === null}
              onClick={() => {
                setFilter(null)
              }}
            >
              {t('teams.all')}
            </button>
            <button
              type="button"
              className={toggleCls}
              aria-pressed={frozen !== null}
              onClick={() => {
                setFilter({ sqId, ids: waitingIds })
                setPointer(null)
              }}
            >
              {t('teams.waiting_filter', { count: waitingIds.length })}
            </button>
          </>
        )}
      </div>
      {status === 'stage_results' ? (
        <StageResults
          state={state}
          locales={locales}
          selection={props.tieSelection}
          onSelect={props.onSelectTie}
          onTeam={(tm) => {
            setOpenTeam(tm.id)
          }}
        />
      ) : (
        <ul className="relative min-h-0 flex-1 overflow-y-auto pt-0.5 pb-2">
          {teams.map((tm) => {
            const withdrawn = tm.status === 'withdrawn'
            const canAnswer = canTeamAnswer(state, tm)
            const choice = editable ? writer.choiceOf(tm) : (tm.answer?.value ?? tm.answer?.option_id ?? null)
            const here = pointed?.id === tm.id
            const wrap = entry && canAnswer && !numeric && question.options.length >= PHONE_WRAP_FROM
            return (
              <li
                key={tm.id}
                ref={(el) => {
                  if (el === null) rows.current.delete(tm.id)
                  else rows.current.set(tm.id, el)
                }}
                data-testid="team-row"
                aria-current={here ? 'true' : undefined}
                className={`flex min-h-13 items-center gap-2 rounded-1 border-(length:--bw-2) px-1 lg:min-h-[2.4375rem] ${wrap ? 'max-lg:flex-wrap max-lg:py-1' : ''} ${here ? 'border-ink bg-paper-2' : 'border-transparent'} ${withdrawn || !canAnswer ? 'opacity-60' : ''}`}
              >
                <span className={`w-[1.625rem] shrink-0 text-right font-mono text-sm font-semibold text-ink-muted ${entry ? 'max-lg:hidden' : ''}`}>
                  {ranking && !withdrawn ? `${String(tm.rank)}.` : tm.number}
                </span>
                <TeamMark team={tm} size="1.125rem" />
                <button
                  type="button"
                  title={nameOf(tm)}
                  className="min-h-11 min-w-0 flex-1 text-left text-[0.9375rem] leading-tight font-semibold hover:underline lg:min-h-[2.125rem]"
                  onClick={() => {
                    setOpenTeam(tm.id)
                  }}
                >
                  <span className="line-clamp-2">{nameOf(tm)}</span>
                </button>
                {withdrawn && <span className="shrink-0 text-sm text-ink-muted">{t('teams.withdrawn')}</span>}
                {!withdrawn && !canAnswer && question !== undefined && <span className="shrink-0 text-sm text-ink-muted">{t('teams.watching')}</span>}
                {tm.offline === true && !withdrawn && status !== 'stage_results' && tm.answer === null && (
                  <span className="shrink-0 text-sm font-semibold text-warn">{t('teams.offline')}</span>
                )}
                {status === 'lobby' && !withdrawn && tm.offline !== true && (
                  <span className="shrink-0 text-sm text-ink-muted">
                    {tm.connected_devices > 0 ? t('teams.devices', { count: tm.connected_devices }) : t('teams.no_device')}
                  </span>
                )}
                {entry && canAnswer ? (
                  <EntryCells
                    team={tm}
                    name={nameOf(tm)}
                    question={question}
                    locales={contentLocales}
                    wrap={wrap}
                    choice={choice}
                    phase={writer.phaseOf(tm)}
                    disabled={!connected}
                    onPick={(next) => {
                      request(tm, next)
                    }}
                    onSkip={() => {
                      goNext(tm.id)
                    }}
                    onMove={(step) => {
                      const to = enterable[enterable.findIndex((x) => x.id === tm.id) + step]
                      if (to !== undefined) goTo(to.id)
                    }}
                    onFocus={() => {
                      setPointer({ sqId, teamId: tm.id })
                    }}
                    onRetry={() => {
                      writer.retry(tm.id)
                    }}
                  />
                ) : (
                  question !== undefined &&
                  !ranking &&
                  canAnswer && <AnswerResult question={question} team={tm} text={choice === null ? null : choiceText(choice)} editable={editable} writer={writer} />
                )}
                {!entry && status !== 'lobby' && <span className="w-11 shrink-0 text-right font-mono text-lg font-semibold">{tm.total}</span>}
              </li>
            )
          })}
          {frozen !== null && teams.length === 0 && (
            <li role="status" className="px-1 py-5 font-semibold">
              {t(versus ? 'versus.none_waiting' : 'teams.none_waiting')}
            </li>
          )}
          {state.teams.length === 0 && (
            <li role="status" className="px-1 py-5 text-ink-muted">
              {t('teams.waiting')}
            </li>
          )}
        </ul>
      )}
      {removing && (
        <RemoveTeamsDialog
          state={state}
          locales={locales}
          onClose={() => {
            setRemoving(false)
          }}
        />
      )}
      {team !== undefined && change === null && (
        <TeamDialog
          state={state}
          team={team}
          name={nameOf(team)}
          contentLocales={contentLocales}
          choice={writer.choiceOf(team)}
          runner={runner}
          connected={connected}
          onClose={() => {
            setOpenTeam(null)
          }}
          onPoints={() => {
            setOpenTeam(null)
            onPoints(team.id)
          }}
          onAnswer={(choice) => {
            setOpenTeam(null)
            request(team, choice)
          }}
        />
      )}
      {changing !== undefined && change !== null && (
        <ChangeAnswerDialog
          name={nameOf(changing)}
          deleting={change.choice === null}
          byTeam={changing.answer?.source === 'player'}
          onClose={() => {
            setChange(null)
          }}
          onReason={(reason) => {
            setChange(null)
            apply(changing, change.choice, reason)
            if (entry) goNext(changing.id)
          }}
        />
      )}
    </section>
  )
}

/** Giriş kapalıyken satır sonu: cevap sürerken harf, açılınca doğru/yanlış. */
function AnswerResult({
  question,
  team,
  text,
  editable,
  writer,
}: {
  question: HostQuestion
  team: HostTeam
  text: string | null
  editable: boolean
  writer: AnswerWriter
}): JSX.Element {
  const { t } = useTranslation('host')
  const revealed = question.status === 'revealed'
  const correct = isAnswerCorrect(question, team)
  const versus = question.type === 'versus'
  const none = t(versus ? 'versus.no_vote' : 'teams.no_answer')
  const tone = versus && text !== null ? '' : !revealed || text === null ? 'text-ink-muted' : correct ? 'text-ok' : 'text-bad'
  const phase = editable ? writer.phaseOf(team) : null
  return (
    <>
      {phase === 'error' && <RetryButton team={team} writer={writer} />}
      {revealed && (text === null || !versus) && (
        <span className={`shrink-0 text-sm ${tone}`}>{text === null ? none : correct ? t('teams.right') : t('teams.wrong')}</span>
      )}
      <span
        className={`min-w-9 shrink-0 text-right font-mono font-semibold ${tone}`}
        aria-label={text === null ? none : t(versus ? 'versus.voted_for' : 'teams.answered_with', { option: text })}
      >
        {text ?? '–'}
      </span>
    </>
  )
}

function RetryButton({ team, writer }: { team: HostTeam; writer: AnswerWriter }): JSX.Element {
  const { t } = useTranslation('host')
  return (
    <button
      type="button"
      className="min-h-11 shrink-0 rounded-1 border-(length:--bw-2) border-bad px-2 text-sm font-bold text-bad lg:min-h-[2.125rem]"
      onClick={() => {
        writer.retry(team.id)
      }}
    >
      {t('entry.retry')}
    </button>
  )
}

interface EntryCellsProps {
  team: HostTeam
  name: string
  question: HostQuestion
  locales: readonly string[]
  wrap: boolean
  choice: AnswerChoice | null
  phase: 'saving' | 'error' | null
  disabled: boolean
  onPick: (choice: AnswerChoice) => void
  onSkip: () => void
  onMove: (step: 1 | -1) => void
  onFocus: () => void
  onRetry: () => void
}

function EntryCells(p: EntryCellsProps): JSX.Element {
  const { t } = useTranslation('host')
  const own = p.choice !== null && p.phase === null && p.team.answer?.source === 'player'
  const size = p.question.type === 'true_false' ? 'min-w-16 px-2 lg:min-w-20' : p.wrap ? 'min-w-11 flex-1 lg:flex-none' : 'w-[2.625rem] lg:w-11'
  return (
    <>
      {p.phase === 'error' && (
        <button
          type="button"
          aria-label={t('entry.retry_for', { name: p.name })}
          className="min-h-11 shrink-0 rounded-1 border-(length:--bw-2) border-bad px-2 text-sm font-bold text-bad lg:min-h-[2.125rem]"
          onClick={p.onRetry}
        >
          {/* 5–6 şıkta yer dar: yazı grup adını sıkıştırmasın. */}
          <span aria-hidden="true" className={p.wrap ? '' : 'lg:hidden'}>
            ↻
          </span>
          {!p.wrap && <span className="max-lg:hidden">{t('entry.retry')}</span>}
        </button>
      )}
      {p.question.type === 'numeric' ? (
        <NumericCell {...p} />
      ) : (
        <div role="group" aria-label={p.name} className={`flex shrink-0 gap-[5px] ${p.wrap ? 'max-lg:order-2 max-lg:w-full' : ''}`}>
          {p.question.options.map((o, i) => (
            <button
              key={o.id}
              type="button"
              data-opt={optionPos(i)}
              aria-label={`${p.name}: ${p.question.type === 'true_false' ? pickText(o.text, p.locales) : o.label}`}
              aria-pressed={p.choice === o.id}
              disabled={p.disabled || (p.question.type === 'versus' && p.phase !== 'error' && p.choice !== null && p.choice !== o.id)}
              className={`min-h-11 touch-manipulation rounded-1 border-(length:--bw-2) border-line bg-paper text-[0.9375rem] font-bold hover:enabled:border-ink disabled:opacity-50 aria-pressed:border-opt aria-pressed:bg-opt aria-pressed:text-opt-on lg:min-h-[2.125rem] ${size}`}
              onClick={() => {
                p.onPick(o.id)
              }}
            >
              {shortOptionLabel(p.question.type, o, p.locales)}
            </button>
          ))}
        </div>
      )}
      <span className="grid w-[1.125rem] shrink-0 place-items-center font-extrabold" data-testid="entry-mark">
        {p.phase === 'saving' && (
          <span role="img" aria-label={t('entry.saving')} className="text-ink-muted">
            …
          </span>
        )}
        {p.phase === 'error' && (
          <span role="img" aria-label={t('entry.failed')} className="text-bad">
            !
          </span>
        )}
        {p.phase === null && p.choice !== null && !own && (
          <span role="img" aria-label={t('entry.saved')} className="text-ok">
            ✓
          </span>
        )}
        {own && (
          <svg role="img" aria-label={t('entry.own')} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4 text-ink-muted">
            <rect x="6" y="2" width="12" height="20" rx="3" />
            <path d="M11 18h2" />
          </svg>
        )}
      </span>
    </>
  )
}

/** Değer tahmini hücresi: Enter kaydeder ve sıradaki gruba geçer; alandan çıkınca geçerli sayı da kaydedilir. */
function NumericCell({ name, choice, disabled, onPick, onSkip, onMove, onFocus }: EntryCellsProps): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const [draft, setDraft] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  // Enter'dan sonra odak taşınırken gelen `blur` aynı sayıyı ikinci kez yazmasın.
  const sent = useRef<number | null>(null)
  const commit = (raw: string): boolean => {
    const value = parseDecimal(raw)
    if (value === null) {
      setInvalid(true)
      return false
    }
    sent.current = value
    setDraft(null)
    setInvalid(false)
    onPick(value)
    return true
  }
  return (
    <span className="relative shrink-0">
      <input
        type="text"
        inputMode="decimal"
        enterKeyHint="next"
        autoComplete="off"
        aria-label={t('entry.value_for', { name })}
        aria-invalid={invalid}
        aria-describedby={invalid ? 'numeric-hint' : undefined}
        disabled={disabled}
        className={`h-11 w-30 rounded-1 border-(length:--bw-2) bg-paper px-2 text-right font-mono font-semibold lg:h-[2.125rem] ${invalid ? 'border-bad' : 'border-line focus:border-ink'}`}
        value={draft ?? (typeof choice === 'number' ? formatDecimal(choice, i18n.language).replace(/[\s\u00a0\u202f]/g, '') : '')}
        onChange={(e) => {
          sent.current = null
          setInvalid(false)
          setDraft(e.target.value)
        }}
        onFocus={onFocus}
        onBlur={(e) => {
          if (draft === null || sent.current !== null) return
          if (draft.trim() === '') {
            setDraft(null)
            setInvalid(false)
          } else if (parseDecimal(e.target.value) !== null) commit(e.target.value)
          else setInvalid(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            e.stopPropagation()
            onMove(e.key === 'ArrowDown' ? 1 : -1)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (draft === null || draft.trim() === '') {
              setDraft(null)
              onSkip()
            } else commit(draft)
          }
        }}
      />
      {invalid && (
        <span id="numeric-hint" role="alert" className="absolute top-1/2 right-full z-(--z-overlay) mr-2 w-44 -translate-y-1/2 rounded-1 bg-ink px-2 py-1 text-sm leading-tight text-paper">
          {t('entry.invalid_number')}
        </span>
      )}
    </span>
  )
}
