import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { ConfirmInline } from './ConfirmInline'
import { ErrorAlert } from './ErrorAlert'
import { finishGame, handOffToHost, invalidateGames } from './studioApi'
import { useToast } from './toastContext'
import { btnPrimary } from './ui'

/** Açık oyunun düğmeleri: host paneline dön ya da bitir (oyun geçmişi ve anasayfa). */
export function OpenGameActions({ gameId, resumeLabel, name }: { gameId: string; resumeLabel: string; name?: string }): JSX.Element {
  const { t } = useTranslation('studio')
  const qc = useQueryClient()
  const navigate = useNavigate()
  const notify = useToast()
  const named = (label: string) => (name === undefined ? {} : { ariaLabel: `${label}: ${name}` })
  const finish = useMutation({
    mutationFn: () => finishGame(gameId),
    onSuccess: async () => {
      notify(t('games.finished_toast'))
      await invalidateGames(qc)
    },
  })
  const resume = useMutation({
    mutationFn: () => handOffToHost(gameId, null),
    onSuccess: (path) => {
      void navigate(path)
    },
  })
  return (
    <>
      <button
        type="button"
        className={btnPrimary}
        disabled={resume.isPending}
        aria-label={named(resumeLabel).ariaLabel}
        onClick={() => {
          resume.mutate()
        }}
      >
        {resumeLabel}
      </button>
      <ConfirmInline
        label={t('games.finish')}
        {...named(t('games.finish'))}
        variant="secondary"
        message={t('games.finish_confirm')}
        confirmLabel={t('games.finish_yes')}
        pending={finish.isPending}
        onConfirm={() => {
          finish.mutate()
        }}
      />
      {(finish.isError || resume.isError) && <ErrorAlert error={finish.error ?? resume.error} />}
    </>
  )
}
