import type { CSSProperties } from 'react'

/**
 * `team-N` anahtarı → OKLCH hue (DESIGN §3.1.4 üretim kuralı: altın oran adımı, 335° başlangıç).
 * Renk yalnız CSS değişkenlerinden (`--g-h`, `--g-color`) gelir; burada sabit renk yoktur.
 */
export const TEAM_COUNT = 20

const GOLDEN = 0.6180339887

export function teamIndex(color: string): number | null {
  const m = /^team-(\d{1,2})$/.exec(color)
  if (m === null) return null
  const n = Number(m[1])
  return n >= 1 && n <= TEAM_COUNT ? n - 1 : null
}

export function teamHue(i: number): number {
  return Math.round((((i * GOLDEN * 310) % 310) + 335) % 360)
}

/** Grup renk değişkenlerini yazan öznitelikler; kök öğeye uygulanır. */
export function teamColorProps(color: string): {
  'data-g': string
  'data-g-parity': 'even' | 'odd'
  style: CSSProperties
} {
  const i = teamIndex(color) ?? 0
  return {
    'data-g': String(i),
    'data-g-parity': i % 2 === 0 ? 'even' : 'odd',
    style: { ['--g-h' as string]: String(teamHue(i)) },
  }
}

