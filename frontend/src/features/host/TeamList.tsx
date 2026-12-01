import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState, HostTeam } from '@/api/types'
import { TeamBadge } from '@/components/team/TeamBadge'

import { AnswerEditor } from './AnswerEditor'
import { canEditAnswers, pickText } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnSecondary } from './ui'

interface TeamListProps {
  state: HostState
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
}

/** Sağ bölge: gruplar, bağlantı, cevap durumu (host seçimi görür), puan ve cevap girişi. */
export function TeamList({ state, locales, runner, connected }: TeamListProps): JSX.Element {
  const { t } = useTranslation('host')
  const [editing, setEditing] = useState<string | null>(null)
  const session = state.session
  const question = state.question
  const lobby = session?.status === 'lobby'
  const answered = state.teams.filter((tm) => tm.answer !== null).length
  const editable = session !== null && question !== undefined && canEditAnswers(session.status)

  const optionLabel = (team: HostTeam): string | null => {
    const id = team.answer?.option_id
    return question?.options.find((o) => o.id === id)?.label ?? null
  }

  return (
    <section aria-label={t('teams.label')} className="flex flex-col gap-2">
      <ul className="flex flex-col gap-1">
        {state.teams.map((team) => {
          const label = optionLabel(team)
          const hasAnswer = team.answer !== null
          const playersOnly = question?.answer_mode === 'players'
          const canNew = !hasAnswer && !playersOnly
          const canEdit = editable && connected && (hasAnswer || canNew)
          return (
            <li key={team.id} className="rounded-1 border-(length:--bw-1) border-line px-3 py-1">
              <div className="flex min-h-[2.75rem] items-center gap-3">
                <TeamBadge
                  team={team}
                  name={pickText(team.name, locales)}
                  className="min-w-0 flex-1 text-sm"
                />
                {lobby && (
                  <span className="shrink-0 font-mono text-xs text-ink-muted">
                    {t('teams.devices', { count: team.connected_devices })}
                  </span>
                )}
                {hasAnswer && (
                  <span className="shrink-0 font-mono text-sm font-bold" aria-label={t('teams.answered_with', { option: label ?? '?' })}>
                    ✓ {label ?? '?'}
                  </span>
                )}
                <span className="w-12 shrink-0 text-right font-mono font-bold tabular-nums">{team.total}</span>
                {editable && (
                  <button
                    type="button"
                    className={`${btnSecondary} px-2`}
                    disabled={!canEdit || runner.pending !== null}
                    aria-expanded={editing === team.id}
                    title={playersOnly && !hasAnswer ? t('teams.players_enter') : undefined}
                    onClick={() => {
                      setEditing(editing === team.id ? null : team.id)
                    }}
                  >
                    {hasAnswer ? t('teams.change') : t('teams.enter')}
                  </button>
                )}
              </div>
              {editing === team.id && session !== null && question !== undefined && (
                <AnswerEditor
                  key={`${team.id}:${team.answer?.option_id ?? ''}`}
                  session={session}
                  question={question}
                  team={team}
                  locales={locales}
                  runner={runner}
                  onClose={() => {
                    setEditing(null)
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
      {question !== undefined && (
        <p className="font-mono text-sm text-ink-muted">
          {t('teams.answer_count', { answered, total: state.teams.length })}
        </p>
      )}
    </section>
  )
}
