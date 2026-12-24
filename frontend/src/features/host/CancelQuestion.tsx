import { useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { liveKeys } from '@/api/queryKeys'
import type { HostState } from '@/api/types'

import { ChoiceButton } from './ChoiceButton'
import { availableControls, canCancelQuestion, inTiebreakRound, versusOf } from './hostLogic'
import type { HostRunner } from './useHostRunner'

/** Cevabı açılmamış soruyu bırakma: bir daha sorulmaz ya da sona ertelenir (`skip`, PC §4.3). */
export function CancelQuestion({ state, runner, connected }: { state: HostState; runner: HostRunner; connected: boolean }): JSX.Element | null {
  const { t } = useTranslation('host')
  const qc = useQueryClient()
  const session = state.session
  if (session === null || !canCancelQuestion(state)) return null

  const cancel = async (discard: boolean): Promise<void> => {
    if (!(await runner.runAction(session.id, 'skip', session.version, { discard }))) return
    // Puan tablosunda beklenmez. Sırada yalnız ertelenen soru kaldıysa durulur (sunucu onu yeniden önerir).
    const next = qc.getQueryData<HostState>(liveKeys.host())
    if (next?.session?.status !== 'scoreboard') return
    const id = availableControls(next).find((c) => c.primary)?.id
    const sameAgain = next.next_question?.game_question_id === state.question?.game_question_id
    if (id === 'show_slide' || (id === 'show_question' && !sameAgain)) void runner.runAction(next.session.id, id, next.session.version)
  }
  const choice = (discard: boolean) => ({
    label: t(discard ? 'cancel_question.discard' : 'cancel_question.later'),
    hint: t(discard ? 'cancel_question.discard_hint' : 'cancel_question.later_hint'),
    onSelect: () => {
      void cancel(discard)
    },
  })
  return (
    <ChoiceButton
      label={t('corrections.void')}
      title={t(versusOf(state) === null ? 'corrections.void_title' : 'cancel_question.vote_title')}
      // Eşitlik havuzunun sorusu bir kez kullanılır; ertelenemez.
      choices={inTiebreakRound(state) ? [choice(true)] : [choice(true), choice(false)]}
      disabled={!connected || runner.pending !== null}
    />
  )
}
