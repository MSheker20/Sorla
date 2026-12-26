import type { i18n as I18n } from 'i18next'

import type { AccountCapabilities, AccountOverride, AccountPlan, Capability } from '@/api/types'

import { studioText } from './errorText'

/** Paketin belirlediği yetkiler. */
export type PlanCapability = Exclude<Capability, 'media_quota_mb'>
export const PLAN_CAPABILITIES: readonly PlanCapability[] = ['explore', 'share', 'open_games', 'teams_per_game']
export const CAPABILITIES: readonly Capability[] = [...PLAN_CAPABILITIES, 'media_quota_mb']

/**
 * Paketlerin tanıtım değerleri: `backend/internal/services/capabilities.go` aynası, istemcideki tek yer. Yalnız paket
 * kartlarında ve "Paketteki değer" satırında kullanılır; hesabın etkin değeri her zaman sunucudan gelir.
 * Depolama paketten bağımsızdır: varsayılanı site ayarıdır.
 */
export const PLANS: Record<AccountPlan, Omit<AccountCapabilities, 'media_quota_mb'>> = {
  limited: { explore: true, share: false, open_games: 1, teams_per_game: 20 },
  standard: { explore: true, share: true, open_games: null, teams_per_game: 100 },
  trusted: { explore: true, share: true, open_games: null, teams_per_game: 100 },
  institution: { explore: true, share: true, open_games: null, teams_per_game: 100 },
}
export const PLAN_KEYS = Object.keys(PLANS) as AccountPlan[]

/** Sunucunun kabul ettiği istisna aralıkları. */
export const NUMBER_RANGE = { media_quota_mb: [0, 1_000_000], open_games: [0, 1000], teams_per_game: [2, 100] } as const
export type NumberCapability = keyof typeof NUMBER_RANGE

export const isNumberCapability = (c: Capability): c is NumberCapability => c in NUMBER_RANGE

export const MB = 1024 * 1024

export function formatStorage(lang: string, mb: number): string {
  const num = (v: number, digits: number): string => new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(v)
  return mb >= 1024 ? `${num(mb / 1024, 2)} GB` : `${num(mb, 1)} MB`
}

/** "140 MB / 500 MB" */
export function storageUse(lang: string, bytes: number, quotaMB: number): string {
  return `${formatStorage(lang, bytes / MB)} / ${formatStorage(lang, quotaMB)}`
}

export const isOverQuota = (bytes: number, quotaMB: number): boolean => bytes > quotaMB * MB
export const isStorageFull = (bytes: number, quotaMB: number): boolean => bytes >= quotaMB * MB

/** Yetkinin istisna biçimindeki değeri: aç/kapa 0-1, null sınırsız. */
export function capabilityValue<K extends Capability>(c: Pick<AccountCapabilities, K>, key: K): number | null {
  const v = c[key]
  return typeof v === 'boolean' ? Number(v) : v
}

export function formatCapability(i18n: I18n, key: Capability, value: number | null): string {
  if (value === null) return studioText(i18n, 'limits.unlimited')
  if (!isNumberCapability(key)) return studioText(i18n, value === 1 ? 'limits.on' : 'limits.off')
  return key === 'media_quota_mb' ? formatStorage(i18n.language, value) : studioText(i18n, `limits.${key}`, { n: value })
}

/** Yetkiyi belirleyen istisna: süreli olan kalıcının önüne geçer. */
export function activeOverride<T extends Pick<AccountOverride, 'capability' | 'expires_at'>>(overrides: readonly T[], key: Capability): T | undefined {
  const own = overrides.filter((o) => o.capability === key)
  return own.find((o) => o.expires_at !== null) ?? own[0]
}

/** Yerel takvimde `YYYY-AA-GG`. */
export function localDate(d: Date): string {
  return [String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

/** Bugünden `date` gününe kaç takvim günü var; boş ya da geçersiz tarih null döner. */
export function daysUntil(date: string, now: Date): number | null {
  const days = (Date.parse(date) - Date.parse(localDate(now))) / 86_400_000
  return Number.isNaN(days) ? null : Math.round(days)
}

/** Yazılan değeri sunucunun birimine çevirir (virgül ondalıktır); aralık dışı ya da sayı olmayan null döner. */
export function parseLimit(key: NumberCapability, text: string, unit: 'MB' | 'GB'): number | null {
  const s = text.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const raw = Number(s)
  const value = key !== 'media_quota_mb' ? raw : Math.round(unit === 'GB' ? raw * 1024 : raw)
  const [min, max] = NUMBER_RANGE[key]
  return Number.isInteger(value) && value >= min && value <= max ? value : null
}
