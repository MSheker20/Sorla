import type { QuizAudience, QuizCategory, ReportReason } from '@/api/types'

/** Sunucunun sabit listeleri (docs/EXPLORE.md); sıra arayüzdeki sıradır. */
export const CATEGORIES: readonly QuizCategory[] = ['history', 'science', 'music', 'film', 'sports', 'general', 'geography', 'literature', 'math', 'technology', 'art', 'language', 'other']
export const AUDIENCES: readonly QuizAudience[] = ['child', 'middle_school', 'high_school', 'adult', 'everyone']
export const REASONS: readonly ReportReason[] = ['wrong_info', 'inappropriate', 'copyright', 'personal_info', 'spam', 'other']
/** Bildirme, kaldırma ve silme notu. */
export const MAX_NOTE = 300

export interface ReasonDraft {
  reason: ReportReason | null
  note: string
}

export interface ReasonInput {
  reason: ReportReason
  note?: string
}

/** Gönderilecek sebep; seçilmediyse null. Boş not gönderilmez. */
export function reasonInput({ reason, note }: ReasonDraft): ReasonInput | null {
  if (reason === null) return null
  return { reason, ...(note.trim() !== '' && { note: note.trim() }) }
}
