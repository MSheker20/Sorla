import type { PlayState, ScoreRow } from '@/api/types'

export function findOwnRow(state: PlayState): ScoreRow | undefined {
  return state.scoreboard.find((r) => r.team_id === state.team.id)
}
