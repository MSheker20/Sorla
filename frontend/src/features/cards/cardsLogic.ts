import type { TFunction } from 'i18next'

import { fileSlug } from '@/features/share/cardSpec'
import { formatJoinCode } from '@/lib/joinCode'

/** Karta basılan grup; adı arayüz dilinde çözülmüştür. */
export interface JoinCard {
  id: string
  number: number
  name: string
  color: string
  shape: string
  fill: string
  joinCode: string
}

/** A4 sayfasına sığan kart sayısı: 8 küçük (95×67 mm) ya da 2 büyük (190×134 mm). */
export type PerPage = 8 | 2

/** Küçük kartın ölçüsü (mm); büyük kart tam iki katıdır, iki düzende de sayfada 190×268 mm yer kaplar. */
export const CARD_MM = { w: 95, h: 67 } as const
export const PAGE_MM = { w: 210, h: 297 } as const

export function sheetLayout(perPage: PerPage): { columns: number; scale: number } {
  return perPage === 8 ? { columns: 2, scale: 1 } : { columns: 1, scale: 2 }
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))
}

/** Karttaki QR içeriği: katılım sayfası + kod parçası (sorgu değil; sunucu log'una girmez). */
export function joinUrl(origin: string, code: string): string {
  return `${origin}/play#c=${formatJoinCode(code)}`
}

export function siteHost(origin: string): string {
  return origin.replace(/^https?:\/\//, '')
}

/** Sıra numarası adların çakışmasını önler ve zip içinde kart sırasını korur. */
export function cardFileName(card: JoinCard): string {
  const slug = fileSlug(card.name)
  return `sorla-${String(card.number).padStart(2, '0')}${slug === '' ? '' : `-${slug}`}.png`
}

/** Gruba gönderilecek hazır mesaj; telefonda karttaki QR okutulamadığı için bağlantıyı da taşır. */
export function cardMessage(t: TFunction<'studio'>, origin: string, card: JoinCard): string {
  return t('team.cards_message', { name: card.name, url: joinUrl(origin, card.joinCode), code: formatJoinCode(card.joinCode), interpolation: { escapeValue: false } })
}
