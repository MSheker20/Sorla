import { useTranslation } from 'react-i18next'

import type { ControlId, SecondaryAction } from './hostLogic'

/** Birincil düğmenin adı; lobide "İlk soruyu göster". */
export function usePrimaryLabel(): (id: ControlId, status: string) => string {
  const { t } = useTranslation('host')
  return (id, status) => t(`controls.${id === 'show_question' && status === 'lobby' ? 'first_question' : id}`)
}

/** İkincil eylemlerin kısa adları; birincildekinden farklı olanlar burada. */
export function useSecondaryLabel(): (a: SecondaryAction) => string {
  const { t } = useTranslation('host')
  return (a) => {
    if (a.id === 'add_time') return t('controls.add_seconds', { n: a.seconds })
    if (a.id === 'show_question') return t('controls.next_question')
    if (a.id === 'reveal') return t('controls.reveal_now')
    if (a.id === 'close') return t('controls.close_short')
    return t(`controls.${a.id}`)
  }
}
