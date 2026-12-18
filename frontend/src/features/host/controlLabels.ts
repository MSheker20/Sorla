import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { nextFinalView, type ControlId, type SecondaryAction } from './hostLogic'

/** Birincil düğmenin adı; lobide "İlk soruyu göster", oyun bitince sıradaki özet adımı. */
export function usePrimaryLabel(): (id: ControlId, state: HostState) => string {
  const { t } = useTranslation('host')
  return (id, state) => {
    if (id === 'set_final_view') {
      if (nextFinalView(state) === 'podium') return t('controls.final_podium')
      return t((state.session?.final_view ?? 'podium') === 'podium' ? 'controls.final_start' : 'controls.final_next')
    }
    return t(`controls.${id === 'show_question' && state.session?.status === 'lobby' ? 'first_question' : id}`)
  }
}

/** İkincil eylemlerin kısa adları; birincildekinden farklı olanlar burada. */
export function useSecondaryLabel(): (a: SecondaryAction) => string {
  const { t } = useTranslation('host')
  return (a) => {
    if (a.id === 'add_time') return t('controls.add_seconds', { n: a.seconds })
    if (a.id === 'show_question') return t('controls.next_question')
    if (a.id === 'reveal') return t('controls.reveal_now')
    if (a.id === 'close') return t('controls.close_short')
    if (a.id === 'set_final_view') return t('controls.final_next')
    return t(`controls.${a.id}`)
  }
}
