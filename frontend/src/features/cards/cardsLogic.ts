import type { HostTeamCard } from '@/api/types'
import { formatJoinCode } from '@/lib/joinCode'


/** Karttaki QR içeriği: katılım sayfası + kod parçası (sorgu değil; sunucu log'una girmez). */
export function joinUrl(origin: string, code: string): string {
  return `${origin}/play#c=${formatJoinCode(code)}`
}

export function cardName(card: HostTeamCard): string {
  return typeof card.name === 'string' ? card.name : card.name.text
}
