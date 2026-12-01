import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Competition, Team } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'

import { ConfirmInline } from './ConfirmInline'
import { formatJoinCode } from './contentLogic'
import { ErrorAlert } from './ErrorAlert'
import { errorText } from './errorText'
import { SectionFrame } from './SectionFrame'
import { StageTeamsPanel } from './StageTeamsPanel'
import { deleteTeam, invalidateContent, listTeams, rotateTeamCode, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { TeamDevices } from './TeamDevices'
import { TeamForm } from './TeamForm'
import { btnPrimary, btnSecondary, helpCls, panelCls } from './ui'
import { useToast } from './toastContext'

/** Rota: /studio/competitions/:competitionId/teams */
export default function TeamsPage(): JSX.Element {
  return <SectionFrame section="teams">{(c) => <TeamsView competition={c} />}</SectionFrame>
}

type Editing = { kind: 'new' } | { kind: 'edit'; id: string } | null

function TeamsView({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const teamsQuery = useQuery({ queryKey: studioKeys.teams(c.id), queryFn: () => listTeams(c.id), retry: false })
  const [editing, setEditing] = useState<Editing>(null)
  const notify = useToast()
  const addRef = useRef<HTMLButtonElement>(null)
  const [devicesOpen, setDevicesOpen] = useState<string | null>(null)

  const nameOf = (team: Team): string => resolveText(team.name, [i18n.language, c.default_locale]) || t('team.unnamed')

  const rotate = useMutation({
    mutationFn: (team: Team) => rotateTeamCode(team.id),
    onSuccess: async (res, team) => {
      // Yeni kod yalnız ekranda gösterilir; cihazlar iptal edildiği için sayaç da tazelenir.
      qc.setQueryData<Team[]>(studioKeys.teams(c.id), (list) =>
        list?.map((x) => (x.id === team.id ? { ...x, join_code: res.join_code, device_count: 0 } : x)),
      )
      notify(t('team.rotated', { name: nameOf(team) }))
      await Promise.all([
        qc.invalidateQueries({ queryKey: studioKeys.teams(c.id) }),
        qc.invalidateQueries({ queryKey: ['studio', 'devices'] }),
      ])
    },
  })

  const remove = useMutation({
    mutationFn: (team: Team) => deleteTeam(team.id),
    onSuccess: async () => {
      notify(t('team.deleted'))
      await invalidateContent(qc, c.id, [studioKeys.teams(c.id), ['studio', 'stage-teams'], ['studio', 'stages', c.id]])
    },
  })

  const closeForm = (): void => {
    setEditing(null)
    addRef.current?.focus()
  }

  if (teamsQuery.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  if (teamsQuery.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="font-semibold text-bad">{errorText(i18n, isApiError(teamsQuery.error) ? teamsQuery.error.code : 'unknown')}</p>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            void teamsQuery.refetch()
          }}
        >
          {t('status.retry')}
        </button>
      </div>
    )
  }

  const teams = teamsQuery.data
  const editingTeam = editing?.kind === 'edit' ? teams.find((x) => x.id === editing.id) : undefined
  const formOpen = editing !== null && (editing.kind === 'new' || editingTeam !== undefined)

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="teams-heading" className="flex flex-col gap-5">
        <h2 id="teams-heading" className="text-lg font-bold">
          {t('team.list_title', { count: teams.length })}
        </h2>
        <ErrorAlert error={rotate.error ?? remove.error} />
        {teams.length === 0 ? (
          <div className={`${panelCls} flex max-w-2xl flex-col gap-2`}>
            <p className="font-semibold">{t('team.empty_title')}</p>
            <p className={helpCls}>{t('team.empty_help')}</p>
          </div>
        ) : (
          <ul className="flex max-w-3xl flex-col gap-3" aria-label={t('team.list')}>
            {teams.map((team) => (
              <li key={team.id} className={`${panelCls} flex flex-col gap-3`}>
                <div className="flex flex-wrap items-center gap-3">
                  <TeamMark team={team} size="2rem" label={nameOf(team)} />
                  <h3 className="min-w-0 flex-1 truncate text-lg font-bold" title={nameOf(team)}>
                    {nameOf(team)}
                  </h3>
                </div>
                <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                  <div className="flex gap-2">
                    <dt className="text-ink-muted">{t('team.join_code')}</dt>
                    <dd className="font-mono font-semibold tracking-wider">{formatJoinCode(team.join_code)}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="text-ink-muted">{t('team.devices')}</dt>
                    <dd className="font-semibold tabular-nums">{team.device_count ?? 0}</dd>
                  </div>
                </dl>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={btnSecondary}
                    aria-label={t('team.edit_named', { name: nameOf(team) })}
                    onClick={() => {
                      setEditing({ kind: 'edit', id: team.id })
                    }}
                  >
                    {t('stage.edit_action')}
                  </button>
                  <ConfirmInline
                    label={t('team.rotate')}
                    variant="secondary"
                    message={t('team.rotate_confirm', { name: nameOf(team), count: team.device_count ?? 0 })}
                    confirmLabel={t('team.rotate_yes')}
                    pending={rotate.isPending}
                    onConfirm={() => {
                      rotate.mutate(team)
                    }}
                  />
                  <ConfirmInline
                    label={t('team.delete')}
                    message={t('team.delete_confirm', { name: nameOf(team) })}
                    confirmLabel={t('team.delete_yes')}
                    pending={remove.isPending}
                    onConfirm={() => {
                      remove.mutate(team)
                    }}
                  />
                </div>
                <div>
                  <button
                    type="button"
                    className={btnSecondary}
                    aria-expanded={devicesOpen === team.id}
                    aria-label={t('device.toggle_named', { name: nameOf(team) })}
                    onClick={() => {
                      setDevicesOpen((cur) => (cur === team.id ? null : team.id))
                    }}
                  >
                    {t('device.toggle', { count: team.device_count ?? 0 })}
                  </button>
                </div>
                {devicesOpen === team.id && <TeamDevices teamId={team.id} competitionId={c.id} />}
              </li>
            ))}
          </ul>
        )}

        {formOpen ? (
          <TeamForm
            key={editing.kind === 'new' ? 'new' : editing.id}
            competition={c}
            {...(editingTeam !== undefined ? { team: editingTeam } : {})}
            existingCount={teams.length}
            onDone={() => {
              notify(t('team.saved'))
              closeForm()
            }}
            onCancel={closeForm}
          />
        ) : (
          <div>
            <button
              ref={addRef}
              type="button"
              className={btnPrimary}
              onClick={() => {
                setEditing({ kind: 'new' })
              }}
            >
              {t('team.add')}
            </button>
          </div>
        )}
      </section>

      <StageTeamsPanel competition={c} teams={teams} />
    </div>
  )
}
