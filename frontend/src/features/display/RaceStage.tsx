import { useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayRace, Timestamp } from '@/api/types'
import { teamColorProps } from '@/components/team/hues'
import { TeamMark } from '@/components/team/TeamMark'
import { useReducedMotion } from '@/hooks/useReducedMotion'

import { formatNumber } from './format'
import { canAnimate, useFlip } from './useFlip'

/** Yarışın süresi; kareler bu süreye eşit bölünür. */
export const RACE_MS = 20_000

interface RaceStageProps {
  race: DisplayRace
  serverNow: Timestamp
  /** `serverNow`'ın alındığı istemci anı. */
  receivedAt: number
}

/**
 * Puan yarışı (DESIGN §5.1.8): en çok 8 çubuk, puanların kapandığı yerde durur ve son karede bekler.
 * Yer sunucu saatinden hesaplanır (`server_now − started_at`): sayfa yenilenince yarış kaldığı saniyeden sürer.
 */
export function RaceStage({ race, serverNow, receivedAt }: RaceStageProps): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const reduced = useReducedMotion()
  const steps = race.frames.length - 1
  const stepMs = RACE_MS / Math.max(1, steps)
  const startedAt = receivedAt - (Date.parse(serverNow) - Date.parse(race.started_at))
  const last = reduced || !canAnimate()
  // Çizilen kare: çubuklar bir önceki kareden bu kareye uzar. `steps + 1` = yarış bitti, son kare durur.
  const [at, setAt] = useState(() => Math.min(steps + 1, Math.floor(Math.max(0, Date.now() - startedAt) / stepMs) + 1))
  const done = last || at > steps
  const step = done ? steps : at
  useEffect(() => {
    if (done) return undefined
    const timer = setTimeout(() => {
      // Sekme uyuduysa aradaki kareler atlanır; zamanlayıcı birkaç ms erken gelse de en az bir kare ilerler.
      setAt(Math.min(steps + 1, Math.max(step + 1, Math.floor((Date.now() - startedAt) / stepMs) + 1)))
    }, startedAt + step * stepMs - Date.now())
    return () => {
      clearTimeout(timer)
    }
  }, [done, step, steps, stepMs, startedAt])

  const listRef = useRef<HTMLOListElement>(null)
  const frame = race.frames[step]
  const before = race.frames[step - 1]
  const bars = frame?.bars ?? []
  const max = Math.max(1, ...race.frames.flatMap((f) => f.bars.map((b) => b.total)))
  const teams = new Map(race.teams.map((team) => [team.id, team]))
  useFlip(listRef, bars.map((b) => b.team_id).join(), !last)

  return (
    <section data-testid="race" data-frame={step} className="flex min-h-0 flex-1 flex-col gap-6" aria-labelledby="race-title">
      <div className="flex shrink-0 items-baseline justify-between gap-8">
        <h1 id="race-title" className="text-d-title leading-none font-title font-extrabold uppercase [font-stretch:118%]">
          {t('ceremony.race')}
        </h1>
        <p className="font-mono text-d-score font-semibold tabular-nums">
          {done ? t('closed.title') : t('ceremony.race_question', { ordinal: frame?.ordinal ?? 0 })}
        </p>
      </div>
      <ol ref={listRef} className="grid min-h-0 flex-1 list-none content-start gap-3 p-0" style={{ gridTemplateRows: 'repeat(8, minmax(0, 1fr))' }}>
        {bars.map((bar) => {
          const team = teams.get(bar.team_id)
          if (team === undefined) return null
          const prev = before?.bars.find((b) => b.team_id === bar.team_id)
          return (
            <li key={bar.team_id} data-flip={bar.team_id} className="grid min-w-0 grid-cols-[40rem_minmax(0,1fr)_12rem] items-center gap-5">
              <span className="flex min-w-0 items-center gap-4">
                <TeamMark team={team} size="3.5rem" />
                <span className="truncate text-d-score leading-tight font-bold" lang={team.name.locale}>
                  {team.name.text}
                </span>
              </span>
              <Bar color={team.color} from={(prev?.total ?? bar.total) / max} to={bar.total / max} step={step} startAt={startedAt + (step - 1) * stepMs} stepMs={stepMs} still={last} />
              <span className="text-right font-mono text-d-score leading-none font-semibold tabular-nums">{formatNumber(bar.total, i18n.language)}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

interface BarProps {
  color: string
  from: number
  to: number
  step: number
  /** Bu karenin başladığı istemci anı; ortasından açılan sayfada çubuk kaldığı yerden uzar. */
  startAt: number
  stepMs: number
  still: boolean
}

/** Tek çubuk: yalnız `transform` (scaleX) akar, yerleşim hiç değişmez. */
function Bar({ color, from, to, step, startAt, stepMs, still }: BarProps): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null)
  const start = useRef(startAt)
  useLayoutEffect(() => {
    start.current = startAt
  }, [startAt])
  useLayoutEffect(() => {
    if (still || ref.current === null) return undefined
    const animation = ref.current.animate([{ transform: `scaleX(${String(clamp(from))})` }, { transform: `scaleX(${String(clamp(to))})` }], { duration: stepMs })
    animation.currentTime = Math.max(0, Date.now() - start.current)
    return () => {
      animation.cancel()
    }
  }, [step, from, to, stepMs, still])
  return (
    <span className="h-[3.5rem] overflow-hidden rounded-1 bg-paper-2">
      <span ref={ref} {...barProps(color, to)} className="block h-full origin-left bg-group" />
    </span>
  )
}

/** Elle düzeltmeyle eksiye düşen puan çubuk çizmez. */
function clamp(x: number): number {
  return Math.min(1, Math.max(0, x))
}

function barProps(color: string, to: number): ReturnType<typeof teamColorProps> {
  const props = teamColorProps(color)
  return { ...props, style: { ...props.style, transform: `scaleX(${String(clamp(to))})` } }
}
