import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'
import type { CurrentShortcut } from '@/components/ShortcutHelp'

import { availableControls, canEditAnswers, CONTROL_KEYS, hasLiveSession, secondaryActions, SHORTCUT_ADD_SECONDS } from './hostLogic'
import { usePrimaryLabel, useSecondaryLabel } from './controlLabels'

/** `?` penceresinin ilk bölümü: yalnız bu durumda çalışan tuşlar (DESIGN §5.5). */
export function useCurrentShortcuts(state: HostState | undefined): CurrentShortcut[] {
  const { t } = useTranslation('host')
  const primaryLabel = usePrimaryLabel()
  const secondaryLabel = useSecondaryLabel()
  const rows: CurrentShortcut[] = []
  // Oyun bitince yalnız özet adımı (Boşluk) vardır; panel yoktur.
  if (state !== undefined && (hasLiveSession(state) || availableControls(state).length > 0)) {
    const status = state.session?.status ?? ''
    const primary = availableControls(state).find((c) => c.primary)?.id
    if (primary !== undefined) {
      const label = primaryLabel(primary, state)
      rows.push({ keys: ['@space'], label: primary === 'reveal' ? t('keys.hold', { label }) : label })
    }
    for (const a of secondaryActions(state)) {
      const key = a.id === 'add_time' ? (a.seconds === SHORTCUT_ADD_SECONDS ? '+' : undefined) : CONTROL_KEYS[a.id]
      if (key !== undefined) rows.push({ keys: [key], label: secondaryLabel(a, state) })
    }
    const question = state.question
    if (question !== undefined && question.answer_mode !== 'players' && canEditAnswers(status)) {
      if (question.type === 'numeric') rows.push({ keys: ['Enter'], label: t('keys.save_number') })
      else rows.push({ keys: question.options.map((o) => o.label), label: t('keys.write') })
      rows.push({ keys: ['↑', '↓'], label: t('keys.move') })
      if (question.type !== 'versus') rows.push({ keys: ['Delete'], label: t('keys.delete') })
    }
    if (hasLiveSession(state)) rows.push({ keys: ['M'], label: t('panel.title') })
  }
  rows.push({ keys: ['W'], label: t('display.title') }, { keys: ['Q'], label: t('pair.open') }, { keys: ['Esc'], label: t('keys.close') })
  return rows
}
