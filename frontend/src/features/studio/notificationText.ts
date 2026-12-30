import type { i18n as I18n } from 'i18next'

import type { AccountNotification, Capability, LocalizedText } from '@/api/types'

import { CAPABILITIES, formatCapability } from './accountLimits'
import { studioText } from './errorText'
import { formatDateTime } from './formatDate'
import { resolveText } from './studioLogic'

export interface NotificationText {
  title: string
  detail: string
  /** İlgili ekran; yoksa bildirim bağlantı değildir. */
  to?: string
  /** İşlemi ekip yaptı; kopyalama ve süre dolumu kendiliğinden olur. */
  team: boolean
}

type Data = Record<string, unknown>
const isData = (v: unknown): v is Data => typeof v === 'object' && v !== null
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

const ACCOUNT = '/studio/account'

/** Bildirimin metni ve bağlantısı. Sunucu yeni bir tür ya da eksik veri gönderirse genel metin döner. */
export function notificationText(i18n: I18n, { kind, data: raw }: Pick<AccountNotification, 'kind' | 'data'>): NotificationText {
  const data: Data = isData(raw) ? raw : {}
  const t = (key: string, opts?: Record<string, unknown>): string => studioText(i18n, `notify.${key}`, opts)
  const join = (...parts: string[]): string => parts.filter((p) => p !== '').join(' · ')
  const unknown: NotificationText = { title: t('unknown'), detail: '', team: false }

  const quiz = isData(data.quiz_title) ? resolveText(data.quiz_title as LocalizedText, [i18n.language, 'tr', 'en']) : ''
  const quizTitle = quiz || studioText(i18n, 'quizzes.untitled')
  const quizId = encodeURIComponent(str(data.quiz_id))
  const why = join(data.reason === undefined ? '' : t('reason', { reason: studioText(i18n, `explore.reason.${str(data.reason)}`, { defaultValue: str(data.reason) }) }), str(data.note))

  switch (kind) {
    case 'account_requested':
      return { title: t(kind), detail: '', to: '/studio/admin?bolum=istekler', team: false }
    case 'feedback_received':
    case 'feedback_resolved': {
      const topic = ['bug', 'idea', 'other'].find((k) => k === data.kind)
      if (topic === undefined) return unknown
      return kind === 'feedback_received'
        ? { title: t(`${kind}.${topic}`), detail: str(data.account_name), to: '/studio/admin?bolum=geri-bildirim', team: false }
        : { title: t(`${kind}.${topic}`), detail: str(data.excerpt), team: true }
    }
    case 'name_changed':
      return { title: t(kind, { to: str(data.to) }), detail: t('before', { from: str(data.from) }), to: ACCOUNT, team: true }
    case 'duty_changed':
    case 'plan_changed': {
      const name = (v: unknown): string => studioText(i18n, `limits.${kind === 'duty_changed' ? 'duty' : 'plan'}.${str(v)}`, { defaultValue: str(v) })
      return { title: t(kind, { to: name(data.to) }), detail: t('before', { from: name(data.from) }), to: ACCOUNT, team: true }
    }
    case 'override_set':
    case 'override_removed':
    case 'override_expired': {
      const capability = CAPABILITIES.find((c) => c === data.capability)
      if (capability === undefined) return unknown
      const limit = studioText(i18n, `limits.name.${capability}`)
      if (kind === 'override_expired') {
        const restored = capability === 'share' && isData(data.from) && data.from.value === 0
        return restored
          ? { title: t('share_restored'), detail: t('share_restored_detail'), to: ACCOUNT, team: false }
          : { title: t(kind, { limit }), detail: t('see_account'), to: ACCOUNT, team: false }
      }
      if (kind === 'override_removed') return { title: t(kind, { limit }), detail: t('see_account'), to: ACCOUNT, team: true }
      const end = isData(data.to) ? data.to : {}
      const until = str(end.expires_at)
      const reason = str(end.reason)
      return {
        title: setTitle(i18n, capability, typeof end.value === 'number' ? end.value : null),
        detail: join(until === '' ? '' : t('until', { date: formatDateTime(i18n.language, until) }), reason === '' ? '' : t('reason', { reason })),
        to: ACCOUNT,
        team: true,
      }
    }
    case 'quiz_removed':
      return { title: t(kind), detail: join(quizTitle, why), to: `/studio/quizzes/${quizId}/settings`, team: true }
    case 'quiz_unlocked':
      return { title: t(kind), detail: join(quizTitle, t('quiz_unlocked_detail')), to: `/studio/quizzes/${quizId}/settings`, team: true }
    case 'quiz_deleted':
      return { title: t(kind), detail: join(quizTitle, why), team: true }
    case 'report_reviewed':
      return { title: t(kind), detail: quizTitle, team: true }
    case 'quiz_copied':
      return { title: t(kind, { title: quizTitle, count: typeof data.count === 'number' ? data.count : 1 }), detail: '', to: `/studio/explore/${quizId}`, team: false }
    default:
      return unknown
  }
}

function setTitle(i18n: I18n, capability: Capability, value: number | null): string {
  if (capability === 'explore' || capability === 'share') return studioText(i18n, `notify.set.${capability}_${value === 0 ? 'off' : 'on'}`)
  if (value === null) return studioText(i18n, 'notify.set.open_games_unlimited')
  return studioText(i18n, `notify.set.${capability}`, { value: capability === 'media_quota_mb' ? formatCapability(i18n, capability, value) : value })
}
