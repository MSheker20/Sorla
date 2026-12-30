import enFeedback from '@/locales/en/feedback.json'
import trFeedback from '@/locales/tr/feedback.json'

/** Geri bildirim metinleri ana pakete girmez; pencere açılırken ya da stüdyoyla yüklenir. */
export const feedbackResources = { tr: trFeedback, en: enFeedback } as const
