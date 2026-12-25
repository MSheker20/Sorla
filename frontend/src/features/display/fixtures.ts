import type { DisplayOption, DisplayQuestion, DisplayState, DisplayTeam } from '@/api/types'

import type { RankedTeam } from './derive'

/** Test fixture'ları: display yanıtının her durumdaki şekli (PC §5.1 görünürlük tablosu). */

export function txt(text: string, locale = 'tr'): { text: string; locale: string } {
  return { text, locale }
}

export function team(n: number, extra: Partial<RankedTeam> = {}): RankedTeam {
  return {
    id: `t${String(n)}`,
    number: n,
    name: txt(`Grup ${String(n)}`),
    color: `team-${String(n)}`,
    shape: 'circle',
    fill: 'solid',
    total: 0,
    rank: n,
    ...extra,
  }
}

export const OPTION_IDS = ['oa', 'ob', 'oc', 'od'] as const

export function option(i: number, text?: string): DisplayOption {
  const label = 'ABCDEF'[i] ?? '?'
  return { id: OPTION_IDS[i] ?? `o${String(i)}`, label, text: txt(text ?? `Şık ${label}`) }
}

export function question(extra: Partial<DisplayQuestion> = {}): DisplayQuestion {
  return {
    sq_id: 'sq1',
    type: 'multiple_choice',
    ordinal: 7,
    total: 12,
    text: txt('Başkent neresidir?'),
    options: [option(0), option(1), option(2), option(3)],
    ...extra,
  }
}

export interface StateOptions {
  status: string
  remaining_ms?: number | null
  host_connected?: boolean
  question?: DisplayQuestion
  teams?: DisplayTeam[]
  option_counts?: Record<string, number>
  content_locale?: string
  /** Soru süresi (ms). Verilmezse null. */
  time_limit_ms?: number | null
  stage?: StageFixture
  theme?: DisplayState['theme']
}

export interface StageFixture {
  name?: string
  ordinal?: number
  stage_count?: number
  advance_count?: number | null
  carry_in?: boolean
  is_last?: boolean
  tie_pending?: boolean
}

export function state(o: StateOptions): DisplayState {
  // Alanlar API tipinden bağımsız eklenir (tipler başka yerde evrilir; çalışma zamanı şekli esastır).
  const sessionExtra = { time_limit_ms: o.time_limit_ms ?? null }
  const out: DisplayState = {
    server_now: '2026-01-01T00:00:00.000Z',
    session: {
      status: o.status,
      version: 5,
      rev: 5,
      deadline_at: null,
      remaining_ms: o.remaining_ms ?? null,
      host_connected: o.host_connected ?? true,
      content_locale: o.content_locale ?? 'tr',
      ordinal: 7,
      total_questions: 12,
      ...sessionExtra,
    },
    teams: o.teams ?? [team(1), team(2), team(3)],
  }
  if (o.question !== undefined) out.question = o.question
  if (o.option_counts !== undefined) out.option_counts = o.option_counts
  if (o.theme !== undefined) out.theme = o.theme
  if (o.stage !== undefined) {
    const stage = {
      name: txt(o.stage.name ?? 'Eleme'),
      ordinal: o.stage.ordinal ?? 1,
      stage_count: o.stage.stage_count ?? 2,
      advance_count: o.stage.advance_count ?? null,
      carry_in: o.stage.carry_in ?? false,
      is_last: o.stage.is_last ?? false,
      tie_pending: o.stage.tie_pending ?? false,
    }
    Object.assign(out, { stage })
  }
  return out
}
