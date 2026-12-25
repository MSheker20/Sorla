import type { HostState, HostTeam } from '@/api/types'

export type PhoneStatus = { key: 'waiting' | 'thinking' | 'correct' | 'wrong' | 'missed' } | { key: 'answered'; label: string }

/** Telefonda görünen: süre akarken seçtiği harf, cevap açılınca sonucu. */
export function phoneStatus(state: HostState, team: HostTeam): PhoneStatus {
  const status = state.session?.status
  const q = state.question
  if (q === undefined || (status !== 'answering' && status !== 'paused' && status !== 'locked' && status !== 'revealed')) return { key: 'waiting' }
  const picked = q.options.find((o) => o.id === team.answer?.option_id)
  if (status === 'revealed') return { key: picked === undefined ? 'missed' : picked.is_correct ? 'correct' : 'wrong' }
  if (picked !== undefined) return { key: 'answered', label: picked.label }
  return { key: status === 'locked' ? 'missed' : 'thinking' }
}
