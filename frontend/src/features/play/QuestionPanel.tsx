import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { PlayOption, PlayQuestion, PlayState, Uuid } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'
import { useCountdown } from '@/hooks/useLiveState'
import { currentLanguage } from '@/i18n'
import { isTranslationMissing, playContentLang } from '@/lib/contentLocale'

import { translateError } from './errors'
import { useAnswerSubmit } from './useAnswerSubmit'

const WARN_MS = 5_000

/** Alt bant durumları (`play:banner.<anahtar>`). */
type FooterKey = 'sending' | 'other_device' | 'locked' | 'time_up' | 'no_answer'
/** Ortak duyuru bölgesince söylenenler: burada canlı bölge olmaz. */
const SILENT_FOOTERS: ReadonlySet<FooterKey> = new Set<FooterKey>(['time_up', 'no_answer'])

function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000)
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

  const timed = status === 'answering' || status === 'paused'
  const frozenMs = status === 'paused' ? (session?.remaining_ms ?? null) : null
  const ticking = useCountdown(status === 'answering' ? (session?.remaining_ms ?? null) : null, receivedAt)
  const remaining = status === 'answering' ? ticking : frozenMs
  const seenTotal = useTimerTotal(question.sq_id, remaining)
  const limitMs = session?.time_limit_ms ?? 0
  const total = Math.max(seenTotal, limitMs)

  const serverAnswer = state.my_answer
  const localAnswer =
    answer.accepted !== null && answer.accepted.sqId === question.sq_id ? answer.accepted : null
  const myOptionId = serverAnswer?.option_id ?? localAnswer?.optionId ?? null
  const hasAnswer = myOptionId !== null
  const revealed = status === 'revealed'
  // Sunucu eksik çeviride varsayılan dile düşer; çözülen dil istenenden farklıysa rozet gösterilir (PC §3.1).
  const contentLang = playContentLang(currentLanguage(i18n), state.available_locales, session?.content_locale)
  const noTranslation = isTranslationMissing(question.text, contentLang)

  const timeLeft = remaining === null || remaining > 0
  const interactive =
    status === 'answering' && question.can_answer && !hasAnswer && !answer.sending && timeLeft && !offline
  const showErrors = answer.forSqId === question.sq_id
  const errorCode = showErrors ? answer.errorCode : null
  const other_device = showErrors && answer.other_device

  function pick(option: PlayOption): void {
    if (!interactive) return
    answer.submit(question.sq_id, option.id)
  }

  // Durum çipi: süre/mod ile ilgili neden (cevap verilmişse gerekmez).
  let chip: string | null = null
  if (status === 'question_shown') chip = t('play:chip.not_started')
  else if (status === 'paused') chip = t('play:chip.paused')
  else if (status === 'answering' && !question.can_answer && !hasAnswer && timeLeft) {
    chip = t('play:chip.host_entering')
  }

  // Alt bant: gönderim/kilit durumu (tek, canlı bölge). Anahtar tutulur; çeviri en sonda yapılır.
  let footer: FooterKey | null = null
  if (revealed) {
    footer = hasAnswer ? null : 'no_answer'
  } else if (answer.sending) footer = 'sending'
  else if (other_device) footer = 'other_device'
  else if (hasAnswer) footer = 'locked'
  else if (status === 'locked' || (status === 'answering' && !timeLeft)) footer = 'time_up'

  // Süre bitti ve "cevap vermedin" ortak duyuru bölgesince söylenir; çift okumayı önlemek için canlı değildir.
  const silent = footer !== null && SILENT_FOOTERS.has(footer)
  const silentFooter = footer !== null && silent ? t(`play:banner.${footer}`) : null
  const liveFooter = footer !== null && !silent ? t(`play:banner.${footer}`) : null

  const errorText = errorCode === null ? null : translateError(i18n, errorCode)

  const lowTime = status === 'answering' && remaining !== null && remaining <= WARN_MS
  const ratio = remaining === null || total <= 0 ? 0 : Math.min(1, remaining / total)

  const delta = state.my_delta
  const ownCorrect = serverAnswer?.correct

  return (
    <div className="flex flex-1 flex-col gap-4">
      {timed && remaining !== null && (
        <div className="flex items-center gap-3" data-testid="timer">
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
          className="self-start border-ink bg-paper-2 px-3 py-1 text-sm font-bold"
          style={{ borderWidth: 'var(--bw-1)' }}
        >
          {chip}
        </p>
      )}

      {revealed && (
        <section
          aria-label={t('result.correct')}
          className={`border-ink p-3 font-bold ${ownCorrect === true ? 'bg-paper-2' : 'bg-paper'}`}
          style={{ borderWidth: 'var(--bw-2)' }}
        >
          {delta !== undefined && delta !== 0 ? (
            <p className="text-3xl font-extrabold tabular-nums">
              {t('result.delta', {
                value: delta > 0 ? `+${String(delta)}` : `−${String(Math.abs(delta))}`,
              })}
            </p>
          ) : (
            <p className="text-lg">{t('result.no_points')}</p>
          )}
        </section>
      )}

      <section className="flex flex-col gap-1">
        <p className="text-sm text-ink-muted">
          {t('question.progress', {
            ordinal: question.ordinal,
            total: question.total,
          })}
        </p>
        {noTranslation && (
          <p className="self-start border-(length:--bw-1) border-line px-2 py-0.5 text-sm text-ink-muted">
            {t('question.no_translation')}
          </p>
        )}
        {question.passage !== undefined && (
          <p className="text-md-play" lang={question.passage.locale}>
            {question.passage.text}
          </p>
        )}
        <h2 className="max-h-[40dvh] overflow-y-auto text-lg font-bold" lang={question.text.locale}>
          {question.text.text}
        </h2>
      </section>

      <div role="group" aria-label={t('option.group')} className="flex flex-col gap-3">
        {question.options.map((option) => {
          const selected = option.id === myOptionId
          const isCorrect = revealed && question.correct_option_id === option.id
          const isWrongOwn = revealed && selected && question.correct_option_id !== option.id
          const disabled = !interactive
          let borderClass = 'border-line'
          if (isCorrect) borderClass = 'border-ok'
          else if (isWrongOwn) borderClass = 'border-bad'
          else if (selected) borderClass = 'border-ink'
          const thick = selected || isCorrect
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={selected}
              aria-disabled={disabled}
              onClick={() => {
                pick(option)
              }}
              className={`flex min-h-[4.5rem] w-full items-center gap-3 rounded-2 px-3 py-2 text-left text-lg ${borderClass} ${
                disabled ? 'bg-paper-2' : 'bg-paper active:bg-paper-2'
              } ${selected ? 'font-bold' : ''}`}
              style={{ borderWidth: thick ? 'var(--bw-3)' : 'var(--bw-2)' }}
            >
              <span className="flex size-10 shrink-0 items-center justify-center font-mono text-xl font-bold">
                {selected ? (
                  <TeamMark team={state.team} size="2.25rem" />
                ) : (
                  <span aria-hidden="true">{option.label}</span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="sr-only">{`${option.label}. `}</span>
                <span lang={option.text.locale}>{option.text.text}</span>
                {selected && !revealed && <span className="sr-only">{`. ${t('option.selected')}`}</span>}
                {isCorrect && <span className="sr-only">{`. ${t('option.correct')}`}</span>}
                {isWrongOwn && <span className="sr-only">{`. ${t('option.wrong')}`}</span>}
              </span>
              {isCorrect && (
                <span className="shrink-0 bg-ink px-2 py-1 text-sm font-extrabold text-paper">
                  <span aria-hidden="true">✓ </span>
                  {t('result.correct')}
                </span>
              )}
              {isWrongOwn && (
                <span className="shrink-0 px-2 py-1 text-sm font-extrabold underline decoration-wavy">
                  <span aria-hidden="true">✕ </span>
                  {t('result.wrong')}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {revealed && question.explanation !== undefined && (
        <section className="bg-paper-2 p-3">
          <h3 className="text-sm font-bold">{t('question.explanation')}</h3>
          <p lang={question.explanation.locale}>{question.explanation.text}</p>
        </section>
      )}

      <div className="min-h-[3rem]">
        {/* Süre doldu / cevap yok: ortak duyuru bölgesi (PlayScreen) söyler; burada canlı bölge değil. */}
        {silentFooter !== null && errorText === null && (
          <p className="border-ink bg-paper-2 p-3 font-bold" style={{ borderWidth: 'var(--bw-1)' }}>
            {silentFooter}
          </p>
        )}
        <div role="status" aria-live="polite">
        {errorText !== null && (
          <p
            role="alert"
            className="border-bad bg-paper-2 p-3 font-bold"
            style={{ borderWidth: 'var(--bw-2)' }}
          >
            {errorText}
          </p>
        )}
        {liveFooter !== null && errorText === null && (
          <p className="border-ink bg-paper-2 p-3 font-bold" style={{ borderWidth: 'var(--bw-1)' }}>
            {liveFooter}
          </p>
        )}
        </div>
      </div>
    </div>
  )
}
