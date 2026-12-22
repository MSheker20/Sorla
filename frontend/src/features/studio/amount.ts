import type { i18n } from 'i18next'

import { DEFAULT_POINTS, DEFAULT_TIME, DEFAULT_VOTE_TIME, POINTS_MAX, POINTS_MIN, TIME_MAX, TIME_MIN, VOTE_TIME_MAX } from './contentLogic'
import { studioText } from './errorText'

/** Editörün Süre ve Puan panelleri: sınırlar, hazır değerler, adımlar ve yazılanı okuma. */
export type AmountKind = 'time' | 'points'

export interface AmountRule {
  min: number
  max: number
  def: number
  presets: readonly number[]
}

const TIME: AmountRule = { min: TIME_MIN, max: TIME_MAX, def: DEFAULT_TIME, presets: [10, 20, 30, 45, 60, 90, 120, 300] }
const VOTE: AmountRule = { min: TIME_MIN, max: VOTE_TIME_MAX, def: DEFAULT_VOTE_TIME, presets: [5, 10, 15, 20, 30, 60] }
const POINTS: AmountRule = { min: POINTS_MIN, max: POINTS_MAX, def: DEFAULT_POINTS, presets: [5, 10, 20, 50, 100, 500, 1000] }

export function amountRule(kind: AmountKind, versus: boolean): AmountRule {
  return kind === 'points' ? POINTS : versus ? VOTE : TIME
}

const step = (kind: AmountKind, n: number): number =>
  kind === 'time' ? (n < 60 ? 5 : n < 300 ? 15 : 60) : n < 50 ? 5 : n < 200 ? 10 : n < 1000 ? 50 : 100

/** Bir sonraki yuvarlak değer (23 → 25, 60 → 55), sınırlar içinde. */
export function stepAmount(kind: AmountKind, n: number, dir: -1 | 1, { min, max }: AmountRule): number {
  const s = step(kind, dir < 0 ? n - 1 : n)
  return Math.min(max, Math.max(min, (dir > 0 ? Math.floor(n / s) + 1 : Math.ceil(n / s) - 1) * s))
}

const CLOCK = /^(\d+):([0-5]?\d)$/
const UNITS = /^(?:(\d+(?:\.\d+)?)\s*(?:dk|dakika|d|min|minutes?|m))?\s*(?:(\d+)\s*(?:sn|saniye|sec|seconds?|s)?)?$/
const NUMBER = /^(\d+|\d{1,3}(?:[.,\s]\d{3})+)\s*(?:puan|points?|pts?)?$/

/** Yazılanı sayıya çevirir: süre "90", "1:30", "2 dk", "1,5 dk", "1 dk 30 sn"; puan "1.000 puan". Okunamazsa null. */
export function readAmount(kind: AmountKind, raw: string): number | null {
  const text = raw.trim().toLowerCase()
  if (kind === 'points') {
    const m = NUMBER.exec(text)
    return m?.[1] === undefined ? null : Number(m[1].replace(/\D/g, ''))
  }
  const clock = CLOCK.exec(text)
  if (clock !== null) return Number(clock[1]) * 60 + Number(clock[2])
  const m = UNITS.exec(text.replace(',', '.'))
  if (m === null || (m[1] === undefined && m[2] === undefined)) return null
  return Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0))
}

/** "20 sn", "1 dk 30 sn" ya da "1.000 puan". */
export function amountText(i18n: i18n, kind: AmountKind, n: number): string {
  if (kind === 'points') return studioText(i18n, 'amount.pts', { n: n.toLocaleString(i18n.language) })
  const [min, sec] = [Math.floor(n / 60), n % 60]
  return [min > 0 && studioText(i18n, 'amount.min', { n: min }), (sec > 0 || min === 0) && studioText(i18n, 'amount.sec', { n: sec })].filter(Boolean).join(' ')
}
