import type { VersusMatch } from '@/api/types'

/** "O mu bu mu" tablosundan türetilenler; tabloyu her zaman sunucu kurar (PC §3.8b). */

interface Bracket {
  match_id: string
  matches: readonly VersusMatch[]
}

export function currentMatch(v: Bracket): VersusMatch | undefined {
  return v.matches.find((m) => m.id === v.match_id)
}

export function roundCount(matches: readonly VersusMatch[]): number {
  return matches.reduce((max, m) => Math.max(max, m.round), 0)
}

export function isFinalMatch(match: VersusMatch, matches: readonly VersusMatch[]): boolean {
  return match.round === roundCount(matches)
}

/** Oylanan eşleşmeler içinde kaçıncı olduğu; bay'ler sayılmaz. */
export function matchOrdinal(v: Bracket): { n: number; total: number } {
  const played = v.matches.filter((m) => m.decided_by !== 'bye')
  return { n: played.findIndex((m) => m.id === v.match_id) + 1, total: played.length }
}
