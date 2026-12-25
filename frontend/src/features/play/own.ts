import type { PlayState, ScoreRow } from '@/api/types'

export function findOwnRow(state: PlayState): ScoreRow | undefined {
  return state.scoreboard.find((r) => r.team_id === state.team.id)
}

/** Play'de is_last yok; son etap = etap sırası etap sayısına eşit. */
export function isLastStage(state: PlayState): boolean {
  return state.stage !== undefined && state.stage.ordinal === state.stage.stage_count
}

/** Oyun sonunda sıralanacak puan yok (ör. yalnız "O mu bu mu"): sıra, özet ve kart gösterilmez. */
export function isVoteOnly(state: PlayState): boolean {
  if (state.session?.scores_closed === true) return false // sıralama yok değil, kapalı
  const last = isLastStage(state)
  const ended = state.summary !== undefined ? state.summary.questions === 0 : last && state.session?.status === 'stage_results' && state.tie === undefined
  return ended && state.scoreboard.every((r) => r.total === 0)
}

/** Oyun henüz başlamadı: ekran uygulama görünümündedir, oyunun temasında değil. */
export function isWaiting(state: PlayState): boolean {
  return state.session === null || state.session.status === 'lobby'
}
