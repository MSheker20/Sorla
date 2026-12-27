import { correctIdsOf } from '@/lib/correctOptions'
import { formatDecimal, parseDecimal } from '@/lib/decimal'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { PlayOption, PlayQuestion, PlayState, Uuid } from '@/api/types'
import { useCountdown } from '@/hooks/useLiveState'

import { errorText } from '@/lib/errorText'
import { OptionTile } from '@/components/OptionTile'
import { isLastStage } from './own'
import { useAnswerSubmit } from './useAnswerSubmit'

const WARN_MS = 5_000
/** Yatay telefonda sütun sayısı (şık sayısına göre); 5–6 şık üçer dizilir. */
const SHORT_COLS: Readonly<Record<number, string>> = { 2: 'short:grid-cols-2', 3: 'short:grid-cols-3', 4: 'short:grid-cols-4' }

/** Alt bant durumları (`play:banner.<anahtar>`). */
type FooterKey = 'sending' | 'other_device' | 'locked' | 'time_up' | 'vote_locked' | 'vote_other_device' | 'no_vote'
/** Ortak duyuru bölgesince söylenenler: burada canlı bölge olmaz. */
const SILENT_FOOTERS: ReadonlySet<FooterKey> = new Set<FooterKey>(['time_up', 'no_vote'])

function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m)}:${String(s).padStart(2, '0')}`
}

/** Süre çubuğu oranı için soru başına görülen en büyük kalan süre (görsel; karar vermez). */
function useTimerTotal(sqId: Uuid, remainingMs: number | null): number {
  const [seen, setSeen] = useState<{ sqId: Uuid; max: number }>({
    sqId,
    max: remainingMs ?? 0,
  })
  if (seen.sqId !== sqId) {
    setSeen({ sqId, max: remainingMs ?? 0 })
  } else if (remainingMs !== null && remainingMs > seen.max) {
    setSeen({ sqId, max: remainingMs })
  }
  return seen.sqId === sqId ? seen.max : (remainingMs ?? 0)
}

interface QuestionPanelProps {
  state: PlayState
  question: PlayQuestion
  status: string
  receivedAt: number
  offline: boolean
}

/** question_shown / answering / paused / locked / revealed ekranları (DESIGN §5.3). */
export function QuestionPanel({
  state,
  question,
  status,
  receivedAt,
  offline,
}: QuestionPanelProps): JSX.Element {
  const { t, i18n } = useTranslation(['play', 'errors'])
  const answer = useAnswerSubmit()
  const session = state.session
  const versus = question.versus
  /** Cevabın ait olduğu birim: soru ya da oylanan eşleşme. */
  const scope = versus?.match_id ?? question.sq_id

  const timed = status === 'answering' || status === 'paused'
  const frozenMs = status === 'paused' ? (session?.remaining_ms ?? null) : null
  const ticking = useCountdown(status === 'answering' ? (session?.remaining_ms ?? null) : null, receivedAt)
  const remaining = status === 'answering' ? ticking : frozenMs
  const seenTotal = useTimerTotal(question.sq_id, remaining)
  const limitMs = session?.time_limit_ms ?? 0
  const total = Math.max(seenTotal, limitMs)

  const serverAnswer = state.my_answer
  const localAnswer =
    answer.accepted !== null && answer.accepted.sqId === scope && !staleVote(state, answer.accepted.acceptedAt) ? answer.accepted : null
  const myOptionId = serverAnswer?.option_id ?? localAnswer?.optionId ?? null
  const numeric = question.type === 'numeric'
  const myValue = serverAnswer?.value ?? localAnswer?.value ?? null
  const hasAnswer = myOptionId !== null || myValue !== null
  const fmt = (n: number): string => formatDecimal(n, i18n.language)
  const revealed = status === 'revealed'
  const myIndex = question.options.findIndex((o) => o.id === myOptionId)
  const myOption = question.options[myIndex]
  const correctIndex = question.options.findIndex((o) => o.id === question.correct_option_id)
  const correctOption = question.options[correctIndex]
  const isRight = revealed && (serverAnswer?.correct ?? (myOptionId !== null && correctIdsOf(question).includes(myOptionId)))

  const timeLeft = remaining === null || remaining > 0
  const interactive =
    status === 'answering' && question.can_answer && !hasAnswer && !answer.sending && timeLeft && !offline
  const showErrors = answer.forSqId === scope
  const errorCode = showErrors ? answer.errorCode : null
  const other_device = showErrors && answer.other_device

  function pick(option: PlayOption): void {
    if (!interactive) return
    if (versus !== undefined) answer.vote(versus.match_id, option.id)
    else answer.submit(question.sq_id, option.id)
  }

  // Durum çipi: süre/mod ile ilgili neden (cevap verilmişse gerekmez).
  let chip: string | null = null
  if (status === 'question_shown') chip = t(versus === undefined ? 'play:chip.not_started' : 'play:versus.waiting')
  else if (status === 'paused') chip = t('play:chip.paused')
  else if (status === 'answering' && !question.can_answer && !hasAnswer && timeLeft) {
    chip = t(versus === undefined ? 'play:chip.host_entering' : 'play:versus.host_entering')
  }

  // Alt bant: gönderim/kilit durumu (tek, canlı bölge). Anahtar tutulur; çeviri en sonda yapılır.
  let footer: FooterKey | null = null
  if (revealed) {
    // Cevapsız soruda bunu sonuç kartının başlığı söyler.
    footer = hasAnswer || versus === undefined ? null : 'no_vote'
  } else if (answer.sending) footer = 'sending'
  else if (other_device) footer = versus === undefined ? 'other_device' : 'vote_other_device'
  else if (hasAnswer) footer = versus === undefined ? 'locked' : 'vote_locked'
  else if (status === 'locked' || (status === 'answering' && !timeLeft)) footer = 'time_up'

  // Süre bitti ve "cevap vermedin" ortak duyuru bölgesince söylenir; çift okumayı önlemek için canlı değildir.
  const silent = footer !== null && SILENT_FOOTERS.has(footer)
  const silentFooter = footer !== null && silent ? t(`play:banner.${footer}`) : null
  const liveFooter = footer !== null && !silent ? t(`play:banner.${footer}`) : null

  const errorMessage = errorCode === null ? null : errorText(i18n, errorCode)

  const lowTime = status === 'answering' && remaining !== null && remaining <= WARN_MS
  const ratio = remaining === null || total <= 0 ? 0 : Math.min(1, remaining / total)

  const delta = state.my_delta

  return (
    <div className="flex flex-1 flex-col gap-4 short:gap-2">
      {/* Yatay telefonda süre, çip ve sıra tek satırdır: yükseklik şıklara kalır. */}
      <div className="flex flex-col gap-4 short:flex-row-reverse short:items-center short:justify-between">
        {timed && remaining !== null && (
          <div className="flex min-h-[1.875rem] items-center gap-3 short:flex-1" data-testid="timer">
            <div
              aria-hidden="true"
              className="h-[6px] flex-1 bg-paper-2"
              style={{ borderWidth: 'var(--bw-1)', borderColor: 'var(--c-line)' }}
            >
              <div
                className={`h-full ${lowTime ? 'bg-warn' : 'bg-ink'}`}
                style={{ width: `${String(Math.round(ratio * 100))}%` }}
              />
            </div>
            <p
              role="timer"
              aria-live="off"
              aria-label={t('play:timer.label')}
              className={`font-mono font-bold tabular-nums motion-safe:origin-right motion-safe:transition-transform ${
                lowTime ? 'text-xl motion-safe:scale-[1.2]' : 'text-lg'
              }`}
            >
              {formatClock(remaining)}
            </p>
          </div>
        )}

        {chip !== null && (
          <p
            className="min-h-[1.875rem] self-start border-ink bg-paper-2 px-3 py-1 text-sm font-bold short:shrink-0"
            style={{ borderWidth: 'var(--bw-1)' }}
          >
            {chip}
          </p>
        )}

        {/* Süre bitince satırın yeri kalır: altındakiler yukarı sıçramaz. */}
        {(status === 'locked' || revealed) && <div aria-hidden="true" className="h-[1.875rem] short:hidden" />}

        <p className="text-sm text-ink-muted short:shrink-0">
          {state.tie !== undefined
            ? t(isLastStage(state) ? 'tiebreak.first_round' : 'tiebreak.round', { round: state.tie.round })
            : t('question.progress', { ordinal: question.ordinal, total: question.total })}
          {!hasAnswer && !revealed && ` · ${t(versus === undefined ? 'question.read_on_screen' : 'versus.look_at_screen')}`}
        </p>
      </div>

      {revealed && versus !== undefined ? (
        <VersusResult question={question} winnerId={versus.winner_entry_id} mine={myOptionId} />
      ) : revealed ? (
        <section
          aria-label={t('result.title')}
          data-result={isRight ? 'correct' : hasAnswer ? 'wrong' : 'none'}
          className={`flex flex-1 flex-col items-center justify-center gap-4 rounded-2 p-4 text-center short:flex-row short:flex-wrap short:gap-x-6 short:gap-y-2 short:p-2 ${
            isRight ? 'result-stamp border-ok bg-ok text-on-status' : hasAnswer ? 'result-hatch border-bad bg-paper-2' : 'border-ink bg-paper-2'
          }`}
          style={{ borderWidth: 'var(--bw-3)' }}
        >
          {isRight || hasAnswer ? (
            <p className="flex items-center gap-3 text-3xl font-extrabold">
              <span
                aria-hidden="true"
                className={`flex size-14 items-center justify-center rounded-pill ${isRight ? 'bg-on-status text-ok' : 'bg-bad text-on-status'}`}
              >
                {isRight ? '✓' : '✕'}
              </span>
              {t(isRight ? 'result.correct' : 'result.wrong')}
            </p>
          ) : (
            <p className="text-2xl font-extrabold text-balance">{t('banner.no_answer')}</p>
          )}
          {delta !== undefined && delta !== 0 ? (
            <p className="text-3xl font-extrabold tabular-nums">
              {t('result.delta', { value: delta > 0 ? `+${String(delta)}` : `−${String(Math.abs(delta))}` })}
            </p>
          ) : (
            <p className="text-lg">{t(session?.scores_closed === true ? 'closed.title' : 'result.no_points')}</p>
          )}
          {numeric && myValue !== null && <p className="text-lg">{t('result.your_value', { value: fmt(myValue) })}</p>}
          {numeric && question.correct_value !== undefined && (
            <p className="text-xl font-bold">{t('result.correct_value', { value: fmt(question.correct_value) })}</p>
          )}
          {!isRight && correctOption !== undefined && (
            <>
              <p className="text-lg font-bold">{t('result.correct_is', { letter: correctOption.label })}</p>
              <div className="size-30 short:size-20">
                <OptionTile compact index={correctIndex} letter={correctOption.label} />
              </div>
            </>
          )}
        </section>
      ) : numeric ? (
        hasAnswer && myValue !== null ? (
          <section className="flex flex-1 flex-col items-center justify-center gap-4">
            <p className="text-3xl font-extrabold tabular-nums">{fmt(myValue)}</p>
            <p className="text-xl font-bold">{t('numeric.submitted', { value: fmt(myValue) })}</p>
          </section>
        ) : (
          <NumericForm
            disabled={!interactive}
            onSubmit={(v) => {
              if (interactive) answer.submit(question.sq_id, v)
            }}
          />
        )
      ) : hasAnswer && myOption !== undefined ? (
        <section
          aria-label={t(versus === undefined ? 'option.submitted' : 'versus.submitted', { letter: myOption.label })}
          className="flex flex-1 flex-col items-center justify-center gap-4 short:flex-row"
        >
          <div className="relative size-48 border-ink short:size-28" style={{ borderWidth: 'var(--bw-2)' }}>
            <OptionTile index={myIndex} letter={myOption.label} />
          </div>
          <p className="text-xl font-bold">{t(versus === undefined ? 'option.submitted' : 'versus.submitted', { letter: myOption.label })}</p>
        </section>
      ) : (
        <div
          role="group"
          aria-label={t(versus === undefined ? 'option.group' : 'versus.group')}
          // Yatay telefonda 2–4 şık tek satır, 5–6 şık iki satırdır.
          className={`grid min-h-0 flex-1 auto-rows-[minmax(7.5rem,1fr)] grid-cols-2 gap-3 short:auto-rows-[minmax(4.75rem,1fr)] ${SHORT_COLS[question.options.length] ?? 'short:grid-cols-3'}`}
        >
          {question.options.map((option, index) => {
            const disabled = !interactive
            const last = index === question.options.length - 1
            const wide = question.options.length === 2 || (last && question.options.length % 2 === 1)
            return (
              <button
                key={option.id}
                type="button"
                aria-label={t(versus === undefined ? 'option.name' : 'versus.name', { letter: option.label })}
                aria-pressed={false}
                aria-disabled={disabled}
                onClick={() => {
                  pick(option)
                }}
                className={`min-h-[7.5rem] min-w-11 short:min-h-[4.75rem] overflow-hidden rounded-2 p-0 active:brightness-90 ${
                  wide ? 'col-span-2 short:col-span-1' : ''
                } ${disabled ? 'opacity-50' : ''}`}
              >
                <OptionTile index={index} letter={option.label} />
              </button>
            )
          })}
        </div>
      )}

      <div className="min-h-[3rem]">
        {/* Süre doldu / cevap yok: ortak duyuru bölgesi (PlayScreen) söyler; burada canlı bölge değil. */}
        {silentFooter !== null && errorMessage === null && (
          <p className="border-ink bg-paper-2 p-3 font-bold" style={{ borderWidth: 'var(--bw-1)' }}>
            {silentFooter}
          </p>
        )}
        <div role="status" aria-live="polite">
        {errorMessage !== null && (
          <p
            role="alert"
            className="border-bad bg-paper-2 p-3 font-bold"
            style={{ borderWidth: 'var(--bw-2)' }}
          >
            {errorMessage}
          </p>
        )}
        {liveFooter !== null && errorMessage === null && (
          <p className="border-ink bg-paper-2 p-3 font-bold" style={{ borderWidth: 'var(--bw-1)' }}>
            {liveFooter}
          </p>
        )}
        </div>
      </div>
    </div>
  )
}

/**
 * Yeniden oylama eşleşme kimliğini değiştirmez. Sunucu, bu cihazın oyundan sonra "oyun yok" diyorsa oy
 * geçersiz sayılmıştır (telefon arada uyuduysa sonuç ekranını hiç görmemiş olabilir).
 */
function staleVote(state: PlayState, acceptedAt: string): boolean {
  return state.question?.versus !== undefined && state.my_answer === null && acceptedAt !== '' && Date.parse(state.server_now) > Date.parse(acceptedAt)
}

/** "O mu bu mu" sonucu: puan ve giriş adı yok, yalnız taraf (DESIGN §5.3). Kazanan yoksa berabere. */
function VersusResult({ question, winnerId, mine }: { question: PlayQuestion; winnerId: Uuid | undefined; mine: Uuid | null }): JSX.Element {
  const { t } = useTranslation('play')
  const index = question.options.findIndex((o) => o.id === winnerId)
  const winner = question.options[index]
  return (
    <section
      aria-label={t('result.title')}
      className="flex flex-1 flex-col items-center justify-center gap-4 border-ink bg-paper-2 p-4 text-center"
      style={{ borderWidth: 'var(--bw-2)' }}
    >
      <p className="text-3xl font-extrabold text-balance">
        {winner === undefined ? t('versus.tie') : mine === null ? t('versus.winner', { letter: winner.label }) : t(mine === winner.id ? 'versus.won' : 'versus.lost')}
      </p>
      {winner === undefined ? (
        <p className="text-lg">{t('versus.tie_hint')}</p>
      ) : (
        <div className="size-30">
          <OptionTile compact index={index} letter={winner.label} />
        </div>
      )}
    </section>
  )
}

/** Değer tahmini girişi: ondalık (virgül ya da nokta), birim yok; gönderim tek seferdir. */
function NumericForm({ disabled, onSubmit }: { disabled: boolean; onSubmit: (value: number) => void }): JSX.Element {
  const { t } = useTranslation('play')
  const [raw, setRaw] = useState('')
  const [invalid, setInvalid] = useState(false)
  return (
    <form
      className="flex flex-1 flex-col justify-center gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        const v = parseDecimal(raw)
        setInvalid(v === null)
        if (v !== null) onSubmit(v)
      }}
    >
      <label htmlFor="numeric-answer" className="text-lg font-bold">
        {t('numeric.label')}
      </label>
      <input
        id="numeric-answer"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={raw}
        aria-invalid={invalid}
        aria-describedby={invalid ? 'numeric-answer-msg' : undefined}
        onChange={(e) => {
          setRaw(e.target.value)
          setInvalid(false)
        }}
        className="min-h-16 w-full rounded-2 border-ink bg-paper px-4 text-3xl font-bold tabular-nums aria-[invalid=true]:border-bad"
        style={{ borderWidth: 'var(--bw-2)' }}
      />
      {invalid && (
        <p id="numeric-answer-msg" className="font-bold text-bad">
          {t('numeric.invalid')}
        </p>
      )}
      <button
        type="submit"
        disabled={disabled || raw.trim() === ''}
        className="min-h-16 rounded-2 border-ink bg-accent text-2xl font-extrabold text-on-accent disabled:opacity-50"
        style={{ borderWidth: 'var(--bw-2)' }}
      >
        {t('numeric.submit')}
      </button>
    </form>
  )
}
