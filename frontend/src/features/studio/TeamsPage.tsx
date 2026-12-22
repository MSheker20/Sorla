import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { isApiError } from '@/api/client'
import { Icon } from '@/components/Icon'
import { TeamMark } from '@/components/team/TeamMark'

import { ConfirmInline } from './ConfirmInline'
import { formatJoinCode } from '@/lib/joinCode'

import { moveId } from './contentLogic'
import { ErrorAlert } from './ErrorAlert'
import { errorText } from './errorText'
import { ImportPanel } from './ImportPanel'
import {
  competitionKeys,
  deleteCompetitionTeam,
  downloadTeamTemplate,
  importCompetitionTeams,
  invalidateCompetitionTeams,
  listCompetitionTeams,
  reorderCompetitionTeams,
  rotateCompetitionTeamCode,
  type CompetitionTeam,
  type TeamOwner,
} from './competitionApi'
import { resolveText } from './studioLogic'
import { TeamForm } from './TeamForm'
import { useToast } from './toastContext'
import { btnIcon, btnPrimary, btnSecondary, helpCls, panelCls } from './ui'

/** Yarışma düzenleyicisindeki hazır gruplar bölümü (DESIGN §5.4); kodlar yalnız burada ve kart sayfasında görünür. */
export function TeamsSection({ owner }: { owner: TeamOwner }): JSX.Element {
  return <TeamsView quiz={owner} />
}

type Editing = { kind: 'new' } | { kind: 'edit'; id: string } | null

function TeamsView({ quiz }: { quiz: TeamOwner }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const teamsQuery = useQuery({ queryKey: competitionKeys.teams(quiz.id), queryFn: () => listCompetitionTeams(quiz.id), retry: false })
  const [editing, setEditing] = useState<Editing>(null)
  const [importing, setImporting] = useState(false)
  const notify = useToast()
  const addRef = useRef<HTMLButtonElement>(null)
  const importRef = useRef<HTMLButtonElement>(null)
  const nameOf = (team: CompetitionTeam): string => resolveText(team.name, [i18n.language, quiz.default_locale]) || t('team.unnamed')

  const rotate = useMutation({
    mutationFn: (team: CompetitionTeam) => rotateCompetitionTeamCode(team.id),
    onSuccess: async (res, team) => {
      // Yeni kod yalnız ekranda gösterilir; açık oyundaki cihazlar sunucuda iptal edilir.
      qc.setQueryData<CompetitionTeam[]>(competitionKeys.teams(quiz.id), (list) => list?.map((x) => (x.id === team.id ? { ...x, join_code: res.join_code } : x)))
      notify(t('team.rotated', { name: nameOf(team) }))
      await qc.invalidateQueries({ queryKey: competitionKeys.teams(quiz.id) })
    },
  })
  const remove = useMutation({
    mutationFn: (team: CompetitionTeam) => deleteCompetitionTeam(team.id),
    onSuccess: async () => {
      notify(t('team.deleted'))
      await invalidateCompetitionTeams(qc, quiz.id)
    },
  })
  const reorder = useMutation({
    mutationFn: (ids: string[]) => reorderCompetitionTeams(quiz.id, ids),
    onSuccess: (rows) => {
      qc.setQueryData(competitionKeys.teams(quiz.id), rows)
    },
    onError: async () => {
      await qc.invalidateQueries({ queryKey: competitionKeys.teams(quiz.id) })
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
  const move = (team: CompetitionTeam, dir: -1 | 1): void => {
    const next = moveId(
      teams.map((x) => x.id),
      team.id,
      dir,
    )
    if (next !== null && !reorder.isPending) reorder.mutate(next)
  }

  return (
    <section aria-labelledby="teams-heading" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="teams-heading" className="flex-1 text-lg font-bold">
          {t('team.list_title', { count: teams.length })}
        </h2>
        <button
          ref={importRef}
          type="button"
          className={btnSecondary}
          aria-expanded={importing}
          onClick={() => {
            setImporting((v) => !v)
          }}
        >
          {t('import.open')}
        </button>
        {teams.length > 0 && (
          <Link to={`/studio/competitions/${quiz.id}/teams/cards`} className={btnSecondary}>
            {t('team.print_cards')}
          </Link>
        )}
      </div>
      <p className={helpCls}>{t('team.intro')}</p>
      {importing && (
        <ImportPanel
          context="team"
          template={(lang) => downloadTeamTemplate(quiz.id, lang)}
          upload={(file, mode) => importCompetitionTeams(quiz.id, file, mode)}
          onImported={() => invalidateCompetitionTeams(qc, quiz.id)}
          onClose={() => {
            setImporting(false)
            importRef.current?.focus()
          }}
        />
      )}
      <ErrorAlert error={rotate.error ?? remove.error ?? reorder.error} />
      {teams.length === 0 ? (
        <div className={`${panelCls} flex max-w-2xl flex-col gap-2`}>
          <p className="font-semibold">{t('team.empty_title')}</p>
          <p className={helpCls}>{t('team.empty_help')}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3" aria-label={t('team.list')}>
          {teams.map((team, i) => (
            <li key={team.id} className={`${panelCls} p-3!`}>
              <div className="flex flex-wrap items-center gap-2">
                <TeamMark team={team} size="2rem" label={nameOf(team)} />
                <div className="min-w-0 flex-1 basis-40 pl-1 max-sm:basis-[70%]">
                  <h3 className="truncate font-bold" title={nameOf(team)}>
                    {nameOf(team)}
                  </h3>
                  <p className={helpCls}>
                    {t('team.join_code')} <span className="font-mono font-semibold tracking-wider text-ink">{formatJoinCode(team.join_code)}</span>
                  </p>
                </div>
                <button
                  type="button"
                  className={btnIcon}
                  disabled={i === 0 || reorder.isPending}
                  aria-label={t('team.move_up', { name: nameOf(team) })}
                  onClick={() => {
                    move(team, -1)
                  }}
                >
                  <Icon name="arrow-up" />
                </button>
                <button
                  type="button"
                  className={btnIcon}
                  disabled={i === teams.length - 1 || reorder.isPending}
                  aria-label={t('team.move_down', { name: nameOf(team) })}
                  onClick={() => {
                    move(team, 1)
                  }}
                >
                  <Icon name="arrow-down" />
                </button>
                <button
                  type="button"
                  className={btnIcon}
                  aria-label={t('team.edit_named', { name: nameOf(team) })}
                  title={t('team.edit_action')}
                  onClick={() => {
                    setEditing({ kind: 'edit', id: team.id })
                  }}
                >
                  <Icon name="edit" />
                </button>
                <ConfirmInline
                  label={t('team.rotate')}
                  icon="refresh"
                  variant="secondary"
                  message={t('team.rotate_confirm', { name: nameOf(team) })}
                  confirmLabel={t('team.rotate_yes')}
                  pending={rotate.isPending}
                  onConfirm={() => {
                    rotate.mutate(team)
                  }}
                />
                <ConfirmInline
                  label={t('team.delete')}
                  icon="trash"
                  message={t('team.delete_confirm', { name: nameOf(team) })}
                  confirmLabel={t('team.delete_yes')}
                  pending={remove.isPending}
                  onConfirm={() => {
                    remove.mutate(team)
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {formOpen ? (
        <TeamForm
          key={editing.kind === 'new' ? 'new' : editing.id}
          quiz={quiz}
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
            <Icon name="plus" className="size-4.5" />
            {t('team.add')}
          </button>
        </div>
      )}
    </section>
  )
}
