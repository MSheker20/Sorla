import { useId, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { formatSeconds, parseSeconds, setRangeEdge, trimSeconds, type TrimRange } from './contentLogic'
import { errorCls } from './ui'

/** Tutamak genişliği (px): `.trim-range` ile aynı; dolgu tutamakların ortasından başlar. */
const THUMB = 20
/** Uçlar tam saniyedir: bundan kısa kayıt kesilmez. */
const MIN_TRIM = 2

const TIME_INPUT = 'h-9.5 w-14 rounded-1 border-(length:--bw-1) border-field-edge bg-field text-center font-mono text-sm text-ink tabular-nums placeholder:text-ink-muted aria-[invalid=true]:border-bad'

/** Kesme aralığı ve sorunu (`invalid`); soru sesi, şık sesi ve videoda ortak. */
export interface Trim {
  range: TrimRange
  invalid: boolean
  onChange: (range: TrimRange) => void
}

/** Tek satırlık kesme: üstünde oynatma çizgisi olan iki tutamaklı bar ve elle yazılan başlangıç–bitiş. */
export function TrimBar({
  trim: { range, invalid, onChange },
  duration,
  time,
  onSeek,
}: {
  trim: Trim
  /** Tam saniye; bilinmiyorsa 0 (bar kapalı, süreler yine yazılır). */
  duration: number
  /** Oynatıcının o anki yeri (saniye). */
  time: number
  onSeek: (sec: number) => void
}): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  const max = Math.max(duration, 1)
  const { start, end } = trimSeconds(range, max)
  const pos = (sec: number): string => `calc(${String(THUMB / 2)}px + (100% - ${String(THUMB)}px) * ${String(sec / max)})`
  const name = (edge: 'start' | 'end'): string => t(edge === 'start' ? 'question.video_start' : 'question.video_end')
  const handle = (edge: 'start' | 'end', value: number): JSX.Element => (
    <input
      type="range"
      min={0}
      max={max}
      step={1}
      value={value}
      disabled={duration < MIN_TRIM}
      aria-label={name(edge)}
      aria-valuetext={formatSeconds(value)}
      // İki tutamak üst üste gelince hareket edebilecek olan üstte durur.
      className={`trim-range ${edge === 'start' && start > max / 2 ? 'z-10' : ''}`}
      onChange={(e) => {
        const sec = Number(e.target.value)
        const to = edge === 'start' ? Math.min(sec, end - 1) : Math.max(sec, start + 1)
        onChange(setRangeEdge(range, edge, to, max))
        onSeek(to)
      }}
    />
  )
  const field = (edge: 'start' | 'end', placeholder: string): JSX.Element => (
    <input
      type="text"
      inputMode="decimal"
      className={TIME_INPUT}
      placeholder={placeholder}
      value={range[edge]}
      aria-label={name(edge)}
      aria-invalid={invalid}
      aria-describedby={`${uid}-msg`}
      onChange={(e) => {
        onChange({ ...range, [edge]: e.target.value })
      }}
      // Alandan çıkınca yazılan "1.30" ya da "90", anlaşılan hâliyle ("1:30") gösterilir.
      onBlur={() => {
        const n = parseSeconds(range[edge])
        if (n !== null && !Number.isNaN(n) && formatSeconds(n) !== range[edge]) onChange({ ...range, [edge]: formatSeconds(n) })
      }}
    />
  )

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="relative h-9.5 min-w-24 flex-1">
          <span className="absolute inset-x-2.5 top-1/2 h-1 -translate-y-1/2 rounded-pill bg-line" />
          <span className="absolute top-1/2 h-1 -translate-y-1/2 bg-accent" style={{ left: pos(start), right: `calc(100% - ${pos(end)})` }} />
          <input
            type="range"
            min={0}
            max={max}
            step={0.1}
            value={Math.min(time, max)}
            disabled={duration === 0}
            aria-label={t('question.trim_position')}
            aria-valuetext={formatSeconds(Math.floor(time))}
            className="trim-seek"
            onChange={(e) => {
              onSeek(Number(e.target.value))
            }}
          />
          {handle('start', start)}
          {handle('end', end)}
        </div>
        <div className="flex items-center gap-1.5 text-ink-muted">
          {field('start', '0:00')}
          <span aria-hidden="true">–</span>
          {field('end', duration > 0 ? formatSeconds(duration) : t('question.video_end_placeholder'))}
        </div>
      </div>
      <p id={`${uid}-msg`} className={invalid ? errorCls : 'sr-only'}>
        {invalid && `${t('form.error.video_range')} `}
        {t('question.video_range_help')}
      </p>
    </div>
  )
}
