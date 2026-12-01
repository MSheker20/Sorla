import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { Competition, Stage, StageTeam, Team } from '@/api/types'
import { TeamBadge } from '@/components/team/TeamBadge'

import { MAX_TEAMS_PER_STAGE, MAX_WITHDRAW_REASON, moveId } from './contentLogic'
import { ErrorAlert } from './ErrorAlert'
import { errorText, studioText } from './errorText'
import { invalidateContent, listStages, listStageTeams, setStageTeams, studioKeys, withdrawTeam } from './studioApi'
import { resolveText, runeCount } from './studioLogic'
import { btnDanger, btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls, linkCls, panelCls } from './ui'
import { useToast } from './toastContext'
import { UnsavedGuard } from './UnsavedChanges'

/** Etap seçimi URL'de (`?stage=`): bağlantı paylaşılabilir, sayfa yenilenince korunur. */
export function StageTeamsPanel({ competition: c, teams }: { competition: Competition; teams: Team[] }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const [params, setParams] = useSearchParams()
  const stagesQuery = useQuery({ queryKey: studioKeys.stages(c.id), queryFn: () => listStages(c.id), retry: false })
  const stages = stagesQuery.data ?? []
  const stageTitle = (s: Stage): string => resolveText(s.title, [i18n.language, c.default_locale]) || t('stage.untitled')
  const selected = stages.find((s) => s.id === params.get('stage')) ?? stages[0]

  return (
    <section aria-labelledby={`${uid}-h`} className="flex flex-col gap-4">
      <h2 id={`${uid}-h`} className="text-lg font-bold">
        {t('team.assign_title')}
      </h2>
      {stagesQuery.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {stagesQuery.isError && (
        <p role="alert" className={errorCls}>
          {errorText(i18n, isApiError(stagesQuery.error) ? stagesQuery.error.code : 'unknown')}
        </p>
      )}
      {stagesQuery.isSuccess && selected === undefined && (
        <p className={helpCls}>
          {t('team.assign_no_stage')}{' '}
          <Link to={`/studio/competitions/${c.id}/stages`} className={linkCls}>
            {t('detail.section.stages')}
          </Link>
        </p>
      )}
      {selected !== undefined && (
        <>
          <div className="flex flex-col gap-2">
            <label htmlFor={`${uid}-stage`} className={labelCls}>
              {t('team.assign_stage')}
            </label>
            <select
              id={`${uid}-stage`}
              className={`${inputCls} max-w-md`}
              value={selected.id}
              onChange={(e) => {
                setParams({ stage: e.target.value }, { replace: true })
              }}
            >
              {stages.map((s, i) => (
                <option key={s.id} value={s.id}>
                  {`${String(i + 1)}. ${stageTitle(s)}`}
                </option>
              ))}
            </select>
          </div>
          <StageAssignment key={selected.id} competition={c} stage={selected} teams={teams} />
        </>
      )}
    </section>
  )
}

function StageAssignment({ competition: c, stage, teams }: { competition: Competition; stage: Stage; teams: Team[] }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const query = useQuery({ queryKey: studioKeys.stageTeams(stage.id), queryFn: () => listStageTeams(stage.id), retry: false })
  /** Kullanıcının düzenlediği sıralı grup kimlikleri; null: sunucudaki hâl. */
  const [draft, setDraft] = useState<string[] | null>(null)
  const notify = useToast()
  const prefer = [i18n.language, c.default_locale]
  const nameOf = (team: Team): string => resolveText(team.name, prefer) || t('team.unnamed')

  const save = useMutation({
    mutationFn: (ids: string[]) => setStageTeams(stage.id, ids),
    onSuccess: async (rows) => {
      qc.setQueryData(studioKeys.stageTeams(stage.id), rows)
      setDraft(null)
      notify(t('team.assign_saved'))
      await invalidateContent(qc, c.id, [studioKeys.stages(c.id)])
    },
  })

  if (query.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className={errorCls}>{errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}</p>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            void query.refetch()
          }}
        >
          {t('status.retry')}
        </button>
      </div>
    )
  }

  const rows: StageTeam[] = [...query.data].sort((a, b) => a.position - b.position)
  const byTeam = new Map(rows.map((r) => [r.team_id, r]))
  const withdrawn = rows.filter((r) => r.status === 'withdrawn')
  const serverIds = rows.filter((r) => r.status !== 'withdrawn').map((r) => r.team_id)
  const ids = draft ?? serverIds
  const dirty = draft !== null && draft.join() !== serverIds.join()
  const teamById = new Map(teams.map((x) => [x.id, x]))
  const available = teams.filter((x) => !ids.includes(x.id) && byTeam.get(x.id)?.status !== 'withdrawn')
  const pendingStage = stage.status === 'pending'
  const full = ids.length >= MAX_TEAMS_PER_STAGE

  const edit = (next: string[]): void => {
    setDraft(next)
  }

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <UnsavedGuard dirty={dirty && !save.isPending} />
      {!pendingStage && <p className={helpCls}>{t('team.assign_not_pending')}</p>}
      <ErrorAlert error={save.error} />

      {ids.length === 0 ? (
        <p className={helpCls}>{t('team.assign_empty')}</p>
      ) : (
        <ol className="flex flex-col gap-2" aria-label={t('team.assigned_list')}>
          {ids.map((teamId, i) => {
            const team = teamById.get(teamId)
            const st = byTeam.get(teamId)
            if (team === undefined) return null
            return (
              <li key={teamId} className={`${panelCls} flex flex-wrap items-center gap-3 py-3`}>
                <TeamBadge team={{ ...team, number: i + 1 }} name={nameOf(team)} className="min-w-40 flex-1" />
                {st !== undefined && st.status !== 'active' && (
                  <span className="rounded-1 border-(length:--bw-1) border-line px-2 text-xs font-bold uppercase text-ink-muted">
                    {studioText(i18n, `team.stage_status.${st.status}`)}
                  </span>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={!pendingStage || i === 0}
                    aria-label={t('team.move_up', { name: nameOf(team) })}
                    onClick={() => {
                      const next = moveId(ids, teamId, -1)
                      if (next !== null) edit(next)
                    }}
                  >
                    <span aria-hidden="true">↑</span>
                  </button>
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={!pendingStage || i === ids.length - 1}
                    aria-label={t('team.move_down', { name: nameOf(team) })}
                    onClick={() => {
                      const next = moveId(ids, teamId, 1)
                      if (next !== null) edit(next)
                    }}
                  >
                    <span aria-hidden="true">↓</span>
                  </button>
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={!pendingStage || st?.entry === 'advanced'}
                    aria-label={t('team.unassign_named', { name: nameOf(team) })}
                    onClick={() => {
                      edit(ids.filter((x) => x !== teamId))
                    }}
                  >
                    {t('team.unassign')}
                  </button>
                  {st !== undefined && st.status === 'active' && stage.status !== 'completed' && (
                    <WithdrawControl stage={stage} team={team} name={nameOf(team)} competitionId={c.id} />
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}

      {withdrawn.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className={labelCls}>{t('team.withdrawn_title')}</h3>
          <ul className="flex flex-col gap-1 text-sm text-ink-muted">
            {withdrawn.map((r) => (
              <li key={r.id}>{nameOf(r.team)}</li>
            ))}
          </ul>
        </div>
      )}

      {available.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className={labelCls}>{t('team.available_title')}</h3>
          <ul className="flex flex-col gap-2">
            {available.map((team) => (
              <li key={team.id} className="flex flex-wrap items-center gap-3">
                <TeamBadge team={team} name={nameOf(team)} className="min-w-40 flex-1" />
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={full}
                  aria-label={t('team.assign_named', { name: nameOf(team) })}
                  onClick={() => {
                    edit([...ids, team.id])
                  }}
                >
                  {t('team.assign')}
                </button>
              </li>
            ))}
          </ul>
          {full && <p className={helpCls}>{t('team.assign_full', { max: MAX_TEAMS_PER_STAGE })}</p>}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={btnPrimary}
          disabled={!dirty || save.isPending}
          onClick={() => {
            if (!save.isPending) save.mutate(ids)
          }}
        >
          {save.isPending ? t('form.saving') : t('team.assign_save')}
        </button>
        {dirty && (
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              setDraft(null)
            }}
          >
            {t('team.assign_discard')}
          </button>
        )}
      </div>
    </div>
  )
}

/** Çekilme: zorunlu gerekçe ister (1–200 karakter) ve açık onayla gönderir. Geri alınamaz. */
function WithdrawControl({ stage, team, name, competitionId }: { stage: Stage; team: Team; name: string; competitionId: string }): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [invalid, setInvalid] = useState(false)

  const withdraw = useMutation({
    mutationFn: (r: string) => withdrawTeam(stage.id, team.id, r),
    onSuccess: async () => {
      setOpen(false)
      setReason('')
      await invalidateContent(qc, competitionId, [studioKeys.stageTeams(stage.id), studioKeys.stages(competitionId)])
    },
  })

  if (!open) {
    return (
      <button
        type="button"
        className={btnSecondary}
        aria-label={t('team.withdraw_named', { name })}
        onClick={() => {
          setOpen(true)
        }}
      >
        {t('team.withdraw')}
      </button>
    )
  }

  const submit = (): void => {
    const trimmed = reason.trim()
    if (trimmed === '' || runeCount(trimmed) > MAX_WITHDRAW_REASON) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    if (!withdraw.isPending) withdraw.mutate(trimmed)
  }

  return (
    <div
      role="group"
      aria-label={t('team.withdraw_named', { name })}
      className="flex w-full flex-col gap-3 rounded-1 border-(length:--bw-1) border-bad p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          setOpen(false)
        }
      }}
    >
      <p className={helpCls}>{t('team.withdraw_confirm', { name })}</p>
      <label htmlFor={`${uid}-reason`} className={labelCls}>
        {t('team.withdraw_reason')}
      </label>
      {/* Gerekçe zorunlu; açılınca odak alana gider. */}
      <input
        id={`${uid}-reason`}
        type="text"
        className={inputCls}
        value={reason}
        autoFocus
        aria-invalid={invalid}
        aria-describedby={`${uid}-reason-msg`}
        onChange={(e) => {
          setReason(e.target.value)
        }}
      />
      <p id={`${uid}-reason-msg`} className={invalid ? errorCls : helpCls}>
        {invalid ? t('team.withdraw_reason_invalid', { max: MAX_WITHDRAW_REASON }) : t('form.counter', { current: runeCount(reason.trim()), max: MAX_WITHDRAW_REASON })}
      </p>
      <ErrorAlert error={withdraw.error} />
      <div className="flex flex-wrap gap-3">
        <button type="button" className={btnDanger} disabled={withdraw.isPending} onClick={submit}>
          {t('team.withdraw_yes')}
        </button>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            setOpen(false)
          }}
        >
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}
