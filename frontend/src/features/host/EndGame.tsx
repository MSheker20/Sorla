import { useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { liveKeys } from '@/api/queryKeys'
import type { HostState } from '@/api/types'

import { ChoiceButton } from './ChoiceButton'
import { hostFinishGame } from './hostApi'
import { hasLiveSession } from './hostLogic'
import type { HostRunner } from './useHostRunner'

/** Oyunu her an bitirme: son sıralamayla ya da sonuçsuz (PC §4.3 `finish_game`). */
export function EndGame({ state, runner, connected }: { state: HostState; runner: HostRunner; connected: boolean }): JSX.Element | null {
  const { t } = useTranslation('host')
  const qc = useQueryClient()
  if (state.game.status !== 'open') return null
  const finish = (results: boolean) => ({
    label: t(results ? 'end.results' : 'end.close'),
    hint: t(results ? 'end.results_hint' : 'end.close_hint'),
    onSelect: () => {
      void runner.run('finish', async () => {
        await hostFinishGame(results)
        await qc.invalidateQueries({ queryKey: liveKeys.host() })
      })
    },
  })
  // Lobide gösterilecek sonuç, etap arasında da kapatılacak oturum yoktur.
  const choices = [...(state.session?.status === 'lobby' ? [] : [finish(true)]), ...(hasLiveSession(state) ? [finish(false)] : [])]
  return <ChoiceButton label={t('end.label')} title={t('end.title')} choices={choices} disabled={!connected || runner.pending !== null} />
}
