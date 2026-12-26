import type { i18n as I18n } from 'i18next'

import type { LocalizedText, PlatformEvent } from '@/api/types'

import { CAPABILITIES, formatCapability, formatStorage } from './accountLimits'
import { studioText } from './errorText'
import { formatDateTime } from './formatDate'
import { resolveText } from './studioLogic'

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** "Son işlemler" satırının ayrıntısı: eski → yeni değer ve sebep. Ayrıntı yoksa ya da tanınmıyorsa boş metin. */
export function eventDetail(i18n: I18n, { action, detail }: Pick<PlatformEvent, 'action' | 'detail'>): string {
  if (!isObject(detail)) return ''
  // Quiz işlemlerinde quizin adı başta durur.
  const quiz = isObject(detail.quiz_title) ? resolveText(detail.quiz_title as LocalizedText, [i18n.language, 'tr', 'en']) : ''
  return [quiz, changeText(i18n, action, detail)].filter((x) => x !== '').join(' · ')
}

function changeText(i18n: I18n, action: PlatformEvent['action'], detail: Record<string, unknown>): string {
  const { from, to } = detail
  if (typeof from === 'string' && typeof to === 'string') {
    const group = action === 'duty_changed' ? 'duty' : action === 'plan_changed' ? 'plan' : null
    const name = (v: string): string => (group === null ? v : studioText(i18n, `limits.${group}.${v}`, { defaultValue: v }))
    return `${name(from)} → ${name(to)}`
  }
  if (action === 'default_quota_changed' && typeof from === 'number' && typeof to === 'number') {
    return `${formatStorage(i18n.language, from)} → ${formatStorage(i18n.language, to)}`
  }
  const capability = CAPABILITIES.find((c) => c === detail.capability)
  if (capability === undefined) {
    return typeof detail.reason === 'string' ? studioText(i18n, 'notify.reason', { reason: studioText(i18n, `explore.reason.${detail.reason}`, { defaultValue: detail.reason }) }) : ''
  }
  const end = (v: unknown): string => {
    if (!isObject(v)) return studioText(i18n, capability === 'media_quota_mb' ? 'admin.event_site_value' : 'admin.event_plan_value')
    const value = formatCapability(i18n, capability, typeof v.value === 'number' ? v.value : null)
    return typeof v.expires_at === 'string' ? `${value} (${studioText(i18n, 'limits.until', { date: formatDateTime(i18n.language, v.expires_at) })})` : value
  }
  const set = isObject(to) ? to : from
  const reason = isObject(set) && typeof set.reason === 'string' ? ` · ${studioText(i18n, 'notify.reason', { reason: set.reason })}` : ''
  return `${studioText(i18n, `limits.name.${capability}`)}: ${end(from)} → ${end(to)}${reason}`
}
