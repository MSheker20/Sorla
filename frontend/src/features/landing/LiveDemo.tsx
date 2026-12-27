import { useEffect, useReducer, type CSSProperties, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { OptionShape } from '@/components/OptionTile'
import { TeamMark } from '@/components/team/TeamMark'
import { Wordmark } from '@/components/Wordmark'

import {
  ASK_SECONDS,
  demoReducer,
  INITIAL,
  isCorrect,
  OPTION_LETTERS,
  POINTS,
  QUESTIONS,
  secondsLeft,
  standings,
  TICK_MS,
  type DemoState,
} from './demo'

const DEMO_PIN = '467635'
const RING_LENGTH = 264
/** Çeviri anahtarları küçük harflidir (CODING_RULES §7.6). */
const OPTION_KEYS = { A: 'a', B: 'b', C: 'c', D: 'd' } as const
const TILTS = [-1.5, 1.2, 1.5, -1.2] as const

function CountdownRing({ seconds }: { seconds: number }): JSX.Element {
  return (
    <div className="demo-clock">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="42" className="stroke-line" />
        <circle
          cx="50"
          cy="50"
          r="42"
          className="stroke-accent"
          strokeDasharray={RING_LENGTH}
          strokeDashoffset={(RING_LENGTH * (ASK_SECONDS - seconds)) / ASK_SECONDS}
          data-full={seconds === ASK_SECONDS}
        />
      </svg>
      <span className="font-mono font-semibold">{seconds}</span>
    </div>
  )
}

function QuestionScene({ state }: { state: DemoState }): JSX.Element {
  const { t } = useTranslation()
  const question = QUESTIONS[state.question] ?? QUESTIONS[0]
  const revealed = state.phase === 'reveal'
  return (
    <div key={question.id} className="demo-question">
      <div className="demo-question-row">
        <p className="demo-prompt demo-card">{t(`landing.demo.questions.${question.id}.text`)}</p>
        <CountdownRing seconds={secondsLeft(state)} />
      </div>
      <ol className="demo-options">
        {OPTION_LETTERS.map((letter, i) => {
          const correct = i === question.correct
          return (
            <li
              key={letter}
              data-opt={String(i)}
              data-result={revealed ? (correct ? 'correct' : 'wrong') : undefined}
              className="demo-card demo-option"
              style={{ '--i': i, '--tilt': `${String(TILTS[i] ?? 0)}deg` } as CSSProperties}
            >
              <span className="demo-letter bg-opt text-opt-on">{revealed ? (correct ? '✓' : '✕') : letter}</span>
              <span>{t(`landing.demo.questions.${question.id}.${OPTION_KEYS[letter]}`)}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function ScoreScene({ state }: { state: DemoState }): JSX.Element {
  const { t } = useTranslation()
  return (
    <ul className="demo-board">
      {standings(state).map(({ team, score, rank }) => (
        <li key={team.id} data-you={team.id === 'you'} className="demo-card demo-row" style={{ '--rank': rank } as CSSProperties}>
          <TeamMark team={team.mark} size="1.3em" />
          <span className="flex-1">{t(`landing.demo.teams.${team.id}`)}</span>
          <span className="font-mono font-semibold">{score}</span>
        </li>
      ))}
    </ul>
  )
}

function Phone({ state, onPress }: { state: DemoState; onPress: (option: number) => void }): JSX.Element {
  const { t } = useTranslation()
  const { phase } = state
  const correct = isCorrect(state)
  const answer = QUESTIONS[state.question]?.correct
  const closed = phase === 'reveal' || phase === 'score'
  const message =
    phase === 'ask'
      ? t('landing.demo.try')
      : phase === 'lock'
        ? t('landing.demo.sent')
        : correct
          ? t('landing.demo.correct', { points: POINTS })
          : t('landing.demo.wrong')

  return (
    <section aria-label={t('landing.demo.phone')} className="demo-phone" data-cheer={phase === 'reveal' && correct}>
      {/* Sahne kendi kendine oynarken susar; yalnız ziyaretçinin cevabı duyurulur. */}
      <p aria-live={state.byVisitor ? 'polite' : 'off'} className="demo-message">
        {message}
      </p>
      <div className="demo-keys">
        {OPTION_LETTERS.map((letter, i) => (
          <button
            key={letter}
            type="button"
            data-opt={String(i)}
            data-lit={phase === 'ask' ? undefined : i === (closed ? answer : state.picked)}
            aria-disabled={phase !== 'ask'}
            aria-label={t('landing.demo.option', { letter })}
            onClick={() => { onPress(i); }}
            className="bg-opt text-opt-on"
          >
            <span aria-hidden="true">{letter}</span>
            <OptionShape index={i} size="1.75rem" />
          </button>
        ))}
      </div>
    </section>
  )
}

/** Kendi kendine oynayan küçük oyun: salon ekranı ve telefon. Ziyaretçi telefondaki tuşlara basabilir (DESIGN §5.0). */
export function LiveDemo({ paused, onToggle }: { paused: boolean; onToggle: () => void }): JSX.Element {
  const { t } = useTranslation()
  const [state, dispatch] = useReducer(demoReducer, INITIAL)

  useEffect(() => {
    const timer = setInterval(() => { dispatch({ type: 'tick', paused }); }, TICK_MS)
    return () => { clearInterval(timer); }
  }, [paused])

  return (
    <div className="demo-stage">
      <section aria-label={t('landing.demo.screen')} data-theme="paper" className="demo-screen bg-paper text-ink">
        <div className="demo-top font-mono font-semibold">
          <Wordmark className="demo-logo" />
          <span>
            {state.phase === 'score'
              ? t('landing.demo.scoreboard')
              : t('landing.demo.counter', { current: state.question + 1, total: QUESTIONS.length })}
          </span>
          <span className="demo-pin">PIN {DEMO_PIN}</span>
        </div>
        {state.phase === 'score' ? <ScoreScene state={state} /> : <QuestionScene state={state} />}
      </section>
      <div data-theme="paper" className="contents">
        <Phone state={state} onPress={(option) => { dispatch({ type: 'press', option }); }} />
      </div>
      <button
        type="button"
        onClick={onToggle}
        aria-label={paused ? t('landing.demo.resume') : t('landing.demo.pause')}
        className="absolute bottom-0 left-0 grid size-11 place-items-center rounded-pill border-(length:--bw-2) border-edge bg-paper text-ink hover:brightness-95"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" className="size-5">
          <path d={paused ? 'M7 4L20 12L7 20Z' : 'M6 4h4v16H6ZM14 4h4v16h-4Z'} />
        </svg>
      </button>
    </div>
  )
}
