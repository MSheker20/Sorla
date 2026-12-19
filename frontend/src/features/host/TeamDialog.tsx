import { useQueryClient } from '@tanstack/react-query'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { AnswerChoice } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'
import type { HostState, HostTeam } from '@/api/types'
import { Dialog } from '@/components/Dialog'
import { parseDecimal } from '@/lib/decimal'

import { ConfirmDialog } from './ConfirmDialog'
import { hostRemoveTeam } from './hostApi'
import { canEditAnswers, canTeamAnswer, shortOptionLabel } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnDanger, btnSecondary, inputCls, toggleCls } from './ui'

interface TeamDialogProps {
  state: HostState
  team: HostTeam
  name: string
  contentLocales: readonly string[]
  choice: AnswerChoice | null
  runner: HostRunner
  connected: boolean
  onClose: () => void
  onPoints: () => void
  /** null = cevabı sil. */
  onAnswer: (choice: AnswerChoice | null) => void
}

/** Grup adına dokununca: puan, cevap düzeltme/silme ve (açık girişte) çıkarma. */
export function TeamDialog({ state, team, name, contentLocales, choice, runner, connected, onClose, onPoints, onAnswer }: TeamDialogProps): JSX.Element {
  const { t } = useTranslation('host')
  const qc = useQueryClient()
  const [removing, setRemoving] = useState(false)
  const [value, setValue] = useState('')
  const status = state.session?.status ?? ''
  const question = state.question
  // Verilen oy düzeltilmez ve silinmez.
  const answerable = question !== undefined && question.type !== 'versus' && canEditAnswers(status) && canTeamAnswer(state, team) && connected
  // Gruplar girerken satırda düğme yoktur; istisna düzeltme buradan yapılır (PC §4.7).
  const changeable = answerable && question.answer_mode === 'players'
  // Açık girişte (uygunsuz ad vb.) grup çıkarma: lobide ve oyun sürerken, onaylı (PC §3.6, E15, E46).
  const removable = state.game.join_mode === 'open' && state.game.status === 'open' && team.status !== 'withdrawn'
  const parsed = parseDecimal(value)

  if (removing) {
    return (
      <ConfirmDialog
        title={t('teams.remove_title', { name })}
        body={t(status === 'lobby' ? 'teams.remove_body' : 'teams.remove_body_live')}
        yes={t('teams.remove_yes')}
        onClose={onClose}
        onYes={() => {
          onClose()
          void runner.run(`remove:${team.id}`, async () => {
            await hostRemoveTeam(team.id)
            await qc.invalidateQueries({ queryKey: liveKeys.host() })
          })
        }}
      />
    )
  }
  return (
    <Dialog title={name} onClose={onClose} className="max-w-md">
      <p className="text-ink-muted">
        {t('question.points', { count: team.total })} · {t('teams.devices', { count: team.connected_devices })}
      </p>
      <button type="button" className={`${btnSecondary} min-h-12`} onClick={onPoints}>
        {t('score.adjust')}
      </button>
      {changeable && question.type !== 'numeric' && (
        <div role="group" aria-label={t('entry.change')} className="flex flex-wrap items-center gap-2">
          <span className="basis-full text-sm font-semibold">{t('entry.change')}</span>
          {question.options.map((o) => (
            <button
              key={o.id}
              type="button"
              className={`${toggleCls} flex-1`}
              aria-pressed={choice === o.id}
              disabled={choice === o.id}
              onClick={() => {
                onAnswer(o.id)
              }}
            >
              {shortOptionLabel(question.type, o, contentLocales)}
            </button>
          ))}
        </div>
      )}
      {changeable && question.type === 'numeric' && (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (parsed !== null) onAnswer(parsed)
          }}
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-semibold">
            {t('entry.change')}
            <input
              className={`${inputCls} font-mono`}
              inputMode="decimal"
              autoComplete="off"
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
              }}
            />
          </label>
          <button type="submit" className={btnSecondary} disabled={parsed === null}>
            {t('entry.save')}
          </button>
        </form>
      )}
      {answerable && choice !== null && (
        <button
          type="button"
          className={`${btnSecondary} min-h-12`}
          onClick={() => {
            onAnswer(null)
          }}
        >
          {t('entry.delete')}
        </button>
      )}
      {removable && (
        <button
          type="button"
          className={`${btnDanger} min-h-12`}
          disabled={!connected || runner.pending !== null}
          onClick={() => {
            setRemoving(true)
          }}
        >
          {t('teams.remove')}
        </button>
      )}
      <button type="button" className={`${btnSecondary} min-h-12`} onClick={onClose}>
        {t('pair.close')}
      </button>
    </Dialog>
  )
}

const REASONS = ['spoken', 'mistake', 'device'] as const

/** Grubun kendi cevabını değiştirme/silme: nedeni seçmek onaydır (PC §4.7, neden zorunlu). */
export function ChangeAnswerDialog({
  name,
  deleting,
  byTeam,
  onReason,
  onClose,
}: {
  name: string
  deleting: boolean
  byTeam: boolean
  onReason: (reason: string) => void
  onClose: () => void
}): JSX.Element {
  const { t } = useTranslation('host')
  return (
    <Dialog title={t(deleting ? 'entry.delete_title' : 'entry.change_title', { name })} onClose={onClose} className="max-w-md">
      <p className="text-ink-muted">{t(byTeam ? 'entry.change_body' : 'entry.change_body_host')}</p>
      {REASONS.map((r) => (
        <button
          key={r}
          type="button"
          className={`${btnSecondary} min-h-12`}
          onClick={() => {
            onReason(t(`entry.reasons.${r}`))
          }}
        >
          {t(`entry.reasons.${r}`)}
        </button>
      ))}
      <button type="button" className={`${btnSecondary} min-h-12`} onClick={onClose}>
        {t('confirm.cancel')}
      </button>
    </Dialog>
  )
}
