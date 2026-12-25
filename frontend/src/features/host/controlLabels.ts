import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { nextFinalView, optionsHidden, versusOf, type ControlId, type SecondaryAction } from './hostLogic'

/** Birincil düğmenin adı; lobide "İlk soruyu göster", oyun bitince sıradaki özet adımı. */
export function usePrimaryLabel(): (id: ControlId, state: HostState) => string {
  const { t } = useTranslation('host')
  return (id, state) => {
    if (id === 'set_final_view') {
      const step = state.session?.next_final_view
      if (step !== undefined) return t(`ceremony.open.${step}`)
      if (nextFinalView(state) === 'podium') return t('controls.final_podium')
      return t((state.session?.final_view ?? 'podium') === 'podium' ? 'controls.final_start' : 'controls.final_next')
    }
    const versus = versusOf(state)
    if (versus !== null) {
      if (id === 'start_timer') return t('versus.start')
      if (id === 'reveal') return t(versus.final ? 'versus.reveal_final' : 'versus.reveal')
      if (id === 'next_match') return t('versus.next_match')
    }
    if (id === 'start_timer' && optionsHidden(state)) return t('controls.start_with_options')
    if (id === 'resolve_tie') return t('versus.coin')
    if (id === 'next_match') return t('versus.next_match')
    if (id === 'show_question' && state.next_question?.type === 'versus') return t('versus.show_table')
    return t(`controls.${id === 'show_question' && state.session?.status === 'lobby' ? 'first_question' : id}`)
  }
}

/** İkincil eylemlerin kısa adları; birincildekinden farklı olanlar burada. */
export function useSecondaryLabel(): (a: SecondaryAction) => string {
  const { t } = useTranslation('host')
  return (a) => {
    if (a.id === 'add_time') return t('controls.add_seconds', { n: a.seconds })
    if (a.id === 'show_question') return t('controls.next_question')
    if (a.id === 'resolve_tie') return t('versus.coin')
    if (a.id === 'next_match') return t('versus.next_match')
    if (a.id === 'reveal') return t('controls.reveal_now')
    if (a.id === 'close') return t('controls.close_short')
    if (a.id === 'set_final_view') return t('controls.final_next')
    return t(`controls.${a.id}`)
  }
}
