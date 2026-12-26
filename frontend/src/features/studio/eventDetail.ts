import type { i18n as I18n } from 'i18next'

import type { PlatformEvent } from '@/api/types'

import { CAPABILITIES, formatCapability } from './accountLimits'
import { studioText } from './errorText'
import { formatDateTime } from './formatDate'

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** "Son işlemler" satırının ayrıntısı: eski → yeni değer ve sebep. Ayrıntı yoksa ya da tanınmıyorsa boş metin. */
export function eventDetail(i18n: I18n, { action, detail }: Pick<PlatformEvent, 'action' | 'detail'>): string {
  if (!isObject(detail)) return ''
  const { from, to } = detail
  if (typeof from === 'string' && typeof to === 'string') {
    const group = action === 'duty_changed' ? 'duty' : action === 'plan_changed' ? 'plan' : null
    const name = (v: string): string => (group === null ? v : studioText(i18n, `limits.${group}.${v}`, { defaultValue: v }))
    return `${name(from)} → ${name(to)}`
  }
  const capability = CAPABILITIES.find((c) => c === detail.capability)
  if (capability === undefined) {
    return typeof detail.reason === 'string' ? studioText(i18n, 'notify.reason', { reason: studioText(i18n, `explore.reason.${detail.reason}`, { defaultValue: detail.reason }) }) : ''
  }
  const end = (v: unknown): string => {
    if (!isObject(v)) return studioText(i18n, 'admin.event_plan_value')
    const value = formatCapability(i18n, capability, typeof v.value === 'number' ? v.value : null)
    return typeof v.expires_at === 'string' ? `${value} (${studioText(i18n, 'limits.until', { date: formatDateTime(i18n.language, v.expires_at) })})` : value
  }
  const set = isObject(to) ? to : from
  const reason = isObject(set) && typeof set.reason === 'string' ? ` · ${studioText(i18n, 'notify.reason', { reason: set.reason })}` : ''
  return `${studioText(i18n, `limits.name.${capability}`)}: ${end(from)} → ${end(to)}${reason}`
}
