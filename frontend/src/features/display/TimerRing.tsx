import { useLayoutEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { computeRemaining, useCountdown } from '@/hooks/useLiveState'

import { ceilSeconds, formatClock, isClosing } from './derive'
import { canAnimate } from './useFlip'
import { useReducedMotion } from '@/hooks/useReducedMotion'

interface TimerRingProps {
  status: string
  sqId: string
  /** Sunucunun verdiği kalan süre; istemci saati hiçbir karara girmez (yalnız çizim). */
  remainingMs: number | null
  /** Soru süresi (`session.time_limit_ms`). Yoksa oran, bu soruda görülen en büyük `remaining_ms`'e göre alınır. */
  timeLimitMs?: number | null
  /** `remainingMs`'in alındığı istemci anı (geri sayım çapası). */
  receivedAt: number
}

const RADIUS = 44
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const TICK_COUNT = 5

/**
 * Süre halkası (DESIGN §5.1.2–5.1.4). Oran `remaining_ms / time_limit_ms`; `time_limit_ms` yoksa
 * yedek olarak bu soruda görülen en büyük `remaining_ms` kullanılır. Süre uzatılırsa halka yeni orana sıçrar.
 */
export function TimerRing({ status, sqId, remainingMs, timeLimitMs = null, receivedAt }: TimerRingProps): JSX.Element {
  const { t } = useTranslation('display')
  const reduced = useReducedMotion()
  const [peak, setPeak] = useState({ sqId, ms: 0 })
  let currentPeak = peak.ms
  if (peak.sqId !== sqId) {
    currentPeak = 0
    setPeak({ sqId, ms: 0 })
  }
  if (remainingMs !== null && remainingMs > currentPeak) {
    currentPeak = remainingMs
    setPeak({ sqId, ms: remainingMs })
  }

  const ticking = useCountdown(status === 'answering' ? remainingMs : null, receivedAt, reduced ? 1000 : 100)
  // Yalnız `answering` akar; `paused`/`locked` sunucunun dondurduğu değerde sabit kalır.
  const shownMs = status === 'answering' ? ticking : remainingMs
  const seconds = shownMs === null ? null : ceilSeconds(shownMs)

  const closing = isClosing(status, shownMs)
  const paused = status === 'paused'
  const ready = status === 'question_shown'

  const total = timeLimitMs ?? currentPeak
  let fraction = 0
  if (ready) fraction = 1
  else if (seconds !== null) {
    const ms = reduced ? seconds * 1000 : (shownMs ?? 0)
    if (total > 0) fraction = Math.min(1, ms / total)
  }

  const tone = paused ? 'text-ink-muted' : closing ? 'text-warn' : ready ? 'text-ink' : 'text-accent'
  const strokeWidth = closing ? 11 : 7.5
  const label =
    ready || seconds === null ? t('timer.ready') : t(paused ? 'timer.paused' : 'timer.remaining', { count: seconds })
  const activeTicks = closing && seconds !== null ? Math.min(TICK_COUNT, seconds) : 0
  // Nabız (DESIGN §6): son 5 sn her saniye halka atar; süre dolup kilitlenince bir kez tok vurur. Anahtar değişince yeniden oynar.
  const timeUp = status === 'locked' && (remainingMs === null || remainingMs <= 0)
  const beat = reduced ? null : closing && seconds !== null && seconds > 0 ? `s${String(seconds)}` : timeUp ? 'locked' : null

  // Halka React'ten bağımsız, tek animasyonla akar. `beat` svg'yi yeniden kurduğu için bağımlılıktır; kalan süre her
  // kuruluşta sunucu çapasından hesaplanır, sekme arka plandan dönünce ya da yeni durum gelince kayma olmaz.
  const arc = useRef<SVGCircleElement>(null)
  const flowing = status === 'answering' && !reduced
  useLayoutEffect(() => {
    if (!flowing || remainingMs === null || total <= 0 || arc.current === null || !canAnimate()) return
    const left = computeRemaining(receivedAt, remainingMs, Date.now())
    if (left <= 0) return
    const animation = arc.current.animate(
      [{ strokeDashoffset: CIRCUMFERENCE * (1 - Math.min(1, left / total)) }, { strokeDashoffset: CIRCUMFERENCE }],
      { duration: Math.min(left, total), delay: Math.max(0, left - total), fill: 'both' },
    )
    return () => {
      animation.cancel()
    }
  }, [flowing, remainingMs, receivedAt, total, beat])

  return (
    <div
      role="img"
      aria-label={label}
      data-last={closing && seconds !== null && seconds > 0 && seconds <= 3 ? seconds : undefined}
      className={`d-timer relative size-[20rem] shrink-0 ${tone}`}
    >
      {beat !== null && beat !== 'locked' && (
        <span key={`w${beat}`} aria-hidden="true" className="d-pulse-wave absolute inset-0 rounded-full border-[length:var(--bw-3)] border-current" />
      )}
      <svg
        key={beat ?? 'steady'}
        viewBox="0 0 100 100"
        className={`size-full -rotate-90 ${beat === null ? '' : beat === 'locked' ? 'd-lock-thud' : 'd-pulse'}`}
        focusable="false"
        aria-hidden="true"
      >
        <circle cx="50" cy="50" r={RADIUS} fill="none" strokeWidth={strokeWidth} className="stroke-line" />
        <circle
          ref={arc}
          cx="50"
          cy="50"
          r={RADIUS}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="butt"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - fraction)}
          className="stroke-current"
        />
        {Array.from({ length: TICK_COUNT }, (_, i) => {
          const angle = (i / TICK_COUNT) * 2 * Math.PI
          const on = i < activeTicks
          return (
            <line
              key={i}
              data-tick={on ? 'on' : 'off'}
              x1={50 + 38 * Math.cos(angle)}
              y1={50 + 38 * Math.sin(angle)}
              x2={50 + 30 * Math.cos(angle)}
              y2={50 + 30 * Math.sin(angle)}
              strokeWidth={2.5}
              className="stroke-current"
              opacity={on ? 1 : 0}
            />
          )
        })}
      </svg>
      <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center">
        {paused && (
          <svg viewBox="0 0 24 24" className="absolute top-[2.25rem] size-[3rem]" focusable="false">
            <rect x="6" y="4" width="4" height="16" fill="currentColor" />
            <rect x="14" y="4" width="4" height="16" fill="currentColor" />
          </svg>
        )}
        {ready || seconds === null ? (
          <svg viewBox="0 0 24 24" className="size-[6rem]" focusable="false">
            <path d="M7 4 L20 12 L7 20 Z" fill="currentColor" />
          </svg>
        ) : (
          <span
            key={closing ? seconds : 'steady'}
            className={`font-mono leading-none font-semibold text-ink tabular-nums ${closing ? 'd-thud' : ''} ${seconds >= 600 ? 'text-[4.5rem]' : seconds >= 100 ? 'text-[6rem]' : 'text-[9rem]'}`}
          >
            {formatClock(seconds)}
          </span>
        )}
      </div>
    </div>
  )
}
