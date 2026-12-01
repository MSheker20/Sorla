import type { HostTeamCard } from '@/api/types'

/** Kodu gösterim biçimine getirir: `ABCD-EFGH` (PC §9.4). Biçimi bozuk kod olduğu gibi büyütülür. */
export function formatJoinCode(raw: string): string {
  const clean = raw.replace(/[^0-9A-Za-z]/g, '').toUpperCase()
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean
}

/** Karttaki QR içeriği: katılım sayfası + kod parçası (sorgu değil; sunucu log'una girmez). */
export function joinUrl(origin: string, code: string): string {
  return `${origin}/play#c=${formatJoinCode(code)}`
}

export function cardName(card: HostTeamCard): string {
  return typeof card.name === 'string' ? card.name : card.name.text
}

export const cardsKeys = {
  list: (competitionId: string) => ['host', 'team-cards', competitionId] as const,
}
