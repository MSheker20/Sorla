import type { HostState, HostTeam } from '@/api/types'
import { canTeamAnswer, isAnswerCorrect } from '@/features/host/hostLogic'
import { formatDecimal } from '@/lib/decimal'
import { currentMatch } from '@/lib/versus'

export type PhoneStatus =
  | { key: 'waiting' | 'thinking' | 'correct' | 'wrong' | 'missed' | 'by_host' | 'side_won' | 'side_lost' }
  | { key: 'answered'; label: string }

/** Telefonda görünen: süre akarken seçtiği harf ya da yazdığı sayı, cevap açılınca sonucu. */
export function phoneStatus(state: HostState, team: HostTeam, lang: string): PhoneStatus {
  const status = state.session?.status
  const q = state.question
  if (q === undefined || (status !== 'answering' && status !== 'paused' && status !== 'locked' && status !== 'revealed')) return { key: 'waiting' }
  if (!canTeamAnswer(state, team)) return { key: 'waiting' }
  const { answer } = team
  const label = answer?.value !== undefined ? formatDecimal(answer.value, lang) : q.options.find((o) => o.id === answer?.option_id)?.label
  if (label === undefined) {
    if (status === 'answering' || status === 'paused') return { key: q.answer_mode === 'host' ? 'by_host' : 'thinking' }
    return { key: q.answer_mode === 'host' && status === 'locked' ? 'by_host' : 'missed' }
  }
  if (status !== 'revealed') return { key: 'answered', label }
  if (q.versus === undefined) return { key: isAnswerCorrect(q, team) ? 'correct' : 'wrong' }
  // Berabere kalan eşleşmenin kazananı henüz yoktur.
  const winner = currentMatch(q.versus)?.winner_entry_id ?? null
  if (winner === null) return { key: 'answered', label }
  return { key: winner === answer?.option_id ? 'side_won' : 'side_lost' }
}
