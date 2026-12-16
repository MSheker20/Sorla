import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { liveKeys } from '@/api/queryKeys'
import type { HostState, HostTeam } from '@/api/types'
import { TeamBadge } from '@/components/team/TeamBadge'

import { AnswerEditor } from './AnswerEditor'
import { ConfirmRemove } from './Controllers'
import { formatDecimal } from '@/lib/decimal'
import { hostSubmitAnswer } from '@/api/client'

import { hostRemoveTeam } from './hostApi'
import { canEditAnswers, isInteractiveTarget, isPlainKey, optionLabelOfKey, pickText, teamIndexOfKey } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnSecondary } from './ui'

/** Açık giriş grup sınırı (PC §3.7; sunucuda maxOpenTeams). */
const MAX_OPEN_TEAMS = 100

interface TeamListProps {
  state: HostState
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
}

/** Sağ bölge: gruplar, bağlantı, cevap durumu (host seçimi görür), puan ve cevap girişi. */
export function TeamList({ state, locales, runner, connected }: TeamListProps): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const queryClient = useQueryClient()
  // Klavyeyle seçili grup (1–9, 0); cevap penceresinde `set_locale` kapalı olduğundan D ile çakışmaz.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [keyed, setKeyed] = useState<{ option?: string } | null>(null)
  const session = state.session
  const question = state.question
  const lobby = session?.status === 'lobby'
  // Açık girişte (uygunsuz ad vb.) grup çıkarma: lobide ve oyun sürerken, onaylı (PC §3.6, E15, E46).
  // Hazır gruplarda etap grupları diyaloğundaki "çek" kullanılır.
  const removable = state.game.join_mode === 'open' && state.game.status === 'open'
  const remove = (id: string): void => {
    void runner.run(`remove:${id}`, async () => {
      await hostRemoveTeam(id)
      await queryClient.invalidateQueries({ queryKey: liveKeys.host() })
    })
  }
  // Eşitlik turunda yalnız eşit küme cevap verir; diğerleri izler (PC §4.7).
  const tieSet = session?.status === 'stage_results' ? null : (question?.tiebreak_team_ids ?? null)
  const watching = (id: string): boolean => tieSet !== null && !tieSet.includes(id)
  const answered = state.teams.filter((tm) => tm.answer !== null).length
  const editable = session !== null && question !== undefined && canEditAnswers(session.status)

  // Host-cevap kısayolları (DESIGN §5.5): 1–9/0 grubu seçer, A–F şıkkı işaretler, Delete cevabı siler.
  // Cevabı olan grupta neden gerektiği için düzenleyici açılır; boş grupta cevap doğrudan gider.
  const idle = connected && runner.pending === null
  const runnerRun = runner.run
  useEffect(() => {
    if (!editable) return undefined
    const onKey = (e: KeyboardEvent): void => {
      if (!isPlainKey(e) || isInteractiveTarget(e.target)) return
      const idx = teamIndexOfKey(e.code)
      const picked = state.teams.find((x) => x.id === selectedId)
      if (idx !== null) {
        const tm = state.teams[idx]
        if (tm === undefined || question.tiebreak_team_ids?.includes(tm.id) === false) return
        e.preventDefault()
        setSelectedId(tm.id)
        return
      }
      if (picked === undefined || !idle) return
      const label = optionLabelOfKey(e.code)
      const opt = label === null ? undefined : question.options.find((o) => o.label === label)
      if (e.key === 'Delete' && picked.answer !== null) {
        e.preventDefault()
        setKeyed({})
        setEditing(picked.id)
      } else if (opt !== undefined) {
        e.preventDefault()
        setSelectedId(null)
        if (picked.answer !== null) {
          setKeyed({ option: opt.id })
          setEditing(picked.id)
        } else if (question.answer_mode !== 'players') {
          void runnerRun(`answer:${picked.id}:${opt.id}`, async (requestId) => {
            await hostSubmitAnswer(session.id, { sqId: question.sq_id, teamId: picked.id, optionId: opt.id }, requestId)
          })
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [editable, idle, state.teams, selectedId, session, question, runnerRun])

  const optionLabel = (team: HostTeam): string | null => {
    const v = team.answer?.value
    if (v !== undefined) return formatDecimal(v, i18n.language)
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
          const withdrawn = team.status === 'withdrawn'
          const outside = watching(team.id)
          const canEdit = editable && connected && !withdrawn && !outside && (hasAnswer || canNew)
          return (
            <li
              key={team.id}
              aria-current={selectedId === team.id ? 'true' : undefined}
              className={`rounded-1 border-(length:--bw-1) px-3 py-1 ${selectedId === team.id ? 'border-ink bg-paper-2' : 'border-line'} ${withdrawn || outside ? 'opacity-60' : ''}`}
            >
              <div className="flex min-h-[2.75rem] flex-wrap items-center gap-3">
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
                {withdrawn && <span className="shrink-0 text-xs font-bold uppercase text-ink-muted">{t('teams.withdrawn')}</span>}
                {outside && !withdrawn && <span className="shrink-0 text-xs font-bold uppercase text-ink-muted">{t('teams.watching')}</span>}
                <span className="w-12 shrink-0 text-right font-mono font-bold tabular-nums">{team.total}</span>
                {removable && !withdrawn && (
                  <ConfirmRemove
                    label={t('teams.remove')}
                    confirmLabel={t('teams.remove_yes')}
                    message={t(lobby ? 'teams.remove_confirm' : 'teams.remove_confirm_live', { name: pickText(team.name, locales) })}
                    disabled={!connected || runner.pending !== null}
                    onConfirm={() => {
                      remove(team.id)
                    }}
                  />
                )}
                {editable && !withdrawn && !outside && (
                  <button
                    type="button"
                    className={`${btnSecondary} px-2`}
                    disabled={!canEdit || runner.pending !== null}
                    aria-expanded={editing === team.id}
                    title={playersOnly && !hasAnswer ? t('teams.players_enter') : undefined}
                    onClick={() => {
                      setKeyed(null)
                      setEditing(editing === team.id ? null : team.id)
                    }}
                  >
                    {hasAnswer ? t('teams.change') : t('teams.enter')}
                  </button>
                )}
              </div>
              {editing === team.id && session !== null && question !== undefined && (
                <AnswerEditor
                  key={`${team.id}:${team.answer?.option_id ?? ''}:${keyed?.option ?? ''}:${String(keyed !== null)}`}
                  session={session}
                  question={question}
                  team={team}
                  locales={locales}
                  runner={runner}
                  {...(keyed?.option !== undefined ? { initialOption: keyed.option } : {})}
                  focusReason={keyed !== null}
                  onClose={() => {
                    setEditing(null)
                    setKeyed(null)
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
      {removable && state.teams.length === 0 && (
        <p role="status" className="text-ink-muted">
          {t('teams.waiting')}
        </p>
      )}
      {removable && (
        <p className="font-mono text-sm text-ink-muted">{t('teams.count', { count: state.teams.length, max: MAX_OPEN_TEAMS })}</p>
      )}
      {editable && question.answer_mode !== 'players' && (
        <p className="text-sm text-ink-muted max-lg:hidden">{t('teams.select_hint')}</p>
      )}
      {question !== undefined && (
        <p className="font-mono text-sm text-ink-muted">
          {t('teams.answer_count', { answered, total: tieSet?.length ?? state.teams.length })}
        </p>
      )}
    </section>
  )
}
