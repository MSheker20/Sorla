import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'
import type { HostState } from '@/api/types'
import { Dialog } from '@/components/Dialog'

import { ConfirmRemove } from './Controllers'
import { errorText } from '@/lib/errorText'
import { getHostGame, getStageTeams, getTeamDevices, hostKeys, hostRemoveTeam, hostRemoveTeams, putStageTeams, revokeTeamDevice, withdrawStageTeam } from './hostApi'
import { isSingleStage, MAX_STAGE_TEAMS, nextStageTeamIds, pickText, resolveTitle, stageEditMode } from './hostLogic'
import { btnDanger, btnPrimary, btnSecondary, inputCls } from './ui'

interface DialogProps {
  state: HostState
  locales: readonly string[]
  onClose: () => void
}

function ErrorLine({ error }: { error: unknown }): JSX.Element | null {
  const { i18n } = useTranslation('host')
  if (error === null || error === undefined) return null
  return (
    <p role="alert" className="font-semibold text-bad">
      {errorText(i18n, isApiError(error) ? error.code : 'unknown')}
    </p>
  )
}

/** Etap grupları: `pending` etapta tam değiştirme, açık oturumda yalnız ekleme (PC §8.4). */
export function StageTeamsDialog({ state, locales, onClose }: DialogProps): JSX.Element {
  const { t } = useTranslation('host')
  const qc = useQueryClient()
  const session = state.session
  const single = isSingleStage(state)
  const game = useQuery({ queryKey: hostKeys.game(), queryFn: ({ signal }) => getHostGame(signal), retry: false })
  const stages = (game.data?.stages ?? []).filter((s) => s.status !== 'completed')
  const [picked, setPicked] = useState(session?.stage_id ?? '')
  const stage = stages.find((s) => s.id === picked) ?? stages[0]
  const rows = useQuery({
    queryKey: hostKeys.stageTeams(stage?.id ?? ''),
    queryFn: ({ signal }) => getStageTeams(stage?.id ?? '', signal),
    enabled: stage !== undefined,
    retry: false,
  })
  const [edits, setEdits] = useState<Record<string, boolean>>({})
  const mode = stage === undefined ? 'none' : stageEditMode(stage, session)
  const gameTeams = game.data?.teams ?? []
  const rowOf = (teamId: string) => rows.data?.find((r) => r.team_id === teamId)
  const isChecked = (teamId: string): boolean => {
    const r = rowOf(teamId)
    return edits[teamId] ?? (r !== undefined && r.status !== 'withdrawn')
  }
  const checked = new Set(gameTeams.filter((g) => isChecked(g.id)).map((g) => g.id))
  const save = useMutation({
    mutationFn: () => putStageTeams(stage?.id ?? '', nextStageTeamIds(rows.data ?? [], gameTeams.map((g) => g.id), checked, mode)),
    onSuccess: () => {
      setEdits({})
      void qc.invalidateQueries({ queryKey: hostKeys.stageTeams(stage?.id ?? '') })
      void qc.invalidateQueries({ queryKey: liveKeys.host() })
    },
  })

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault()
    save.mutate()
  }
  const overLimit = checked.size > MAX_STAGE_TEAMS

  return (
    <Dialog title={t(single ? 'single.teams_title' : 'stage_teams.title')} onClose={onClose} className="max-w-xl">
      <form className="flex flex-col gap-3" onSubmit={submit}>
        {!single && (
          <>
            <label htmlFor="stage-teams-stage" className="text-sm font-semibold">
              {t('stage_teams.stage')}
            </label>
            <select
              id="stage-teams-stage"
              className={inputCls}
              value={stage?.id ?? ''}
              onChange={(e) => {
                setPicked(e.target.value)
                setEdits({})
                save.reset()
              }}
            >
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {resolveTitle(s.title, locales)}
                </option>
              ))}
            </select>
          </>
        )}
        <p className="text-sm text-ink-muted">{t(single ? `single.mode_${mode}` : `stage_teams.mode_${mode}`)}</p>
        <fieldset className="flex flex-col gap-1" disabled={mode === 'none' || save.isPending}>
          <legend className="text-sm font-semibold">{t('stage_teams.teams')}</legend>
          {gameTeams.map((g) => {
            const r = rowOf(g.id)
            const withdrawn = r?.status === 'withdrawn'
            const locked = withdrawn || (r !== undefined && (mode === 'append' || r.entry === 'advanced'))
            const on = isChecked(g.id)
            return (
              <label key={g.id} className="flex min-h-[2.75rem] items-center gap-3 rounded-1 px-2 hover:bg-hover">
                <input
                  type="checkbox"
                  className="size-5 accent-accent"
                  checked={on}
                  disabled={locked || (!on && checked.size >= MAX_STAGE_TEAMS)}
                  onChange={(e) => {
                    setEdits((cur) => ({ ...cur, [g.id]: e.target.checked }))
                  }}
                />
                <span className="min-w-0 flex-1 truncate">{resolveTitle(g.name, locales)}</span>
                {withdrawn && <span className="text-sm text-ink-muted">{t('stage_teams.withdrawn')}</span>}
                {r?.entry === 'advanced' && !withdrawn && <span className="text-sm text-ink-muted">{t('stage_teams.advanced')}</span>}
              </label>
            )
          })}
        </fieldset>
        <p className="font-mono text-sm text-ink-muted">{t('stage_teams.count', { count: checked.size, max: MAX_STAGE_TEAMS })}</p>
        <ErrorLine error={save.error ?? rows.error ?? game.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>
            {t('pair.close')}
          </button>
          <button type="submit" className={btnPrimary} disabled={mode === 'none' || overLimit || save.isPending || Object.keys(edits).length === 0}>
            {t('stage_teams.save')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

/** Grubu güncel etaptan çeker; neden zorunlu, 1–200 karakter (PC §8.4). */
export function WithdrawDialog({ state, locales, onClose }: DialogProps): JSX.Element {
  const { t } = useTranslation('host')
  const qc = useQueryClient()
  const stageId = state.session?.stage_id ?? ''
  const rows = useQuery({ queryKey: hostKeys.stageTeams(stageId), queryFn: ({ signal }) => getStageTeams(stageId, signal), retry: false })
  const candidates = (rows.data ?? []).filter((r) => r.status !== 'withdrawn')
  const [teamId, setTeamId] = useState('')
  const [reason, setReason] = useState('')
  const chosen = candidates.find((r) => r.team_id === teamId)?.team_id ?? candidates[0]?.team_id ?? ''
  const reasonOk = reason.trim().length >= 1 && reason.trim().length <= 200
  const withdraw = useMutation({
    mutationFn: () => withdrawStageTeam(stageId, chosen, reason.trim()),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: hostKeys.stageTeams(stageId) })
      void qc.invalidateQueries({ queryKey: liveKeys.host() })
      onClose()
    },
  })

  return (
    <Dialog title={t(isSingleStage(state) ? 'single.withdraw_title' : 'withdraw.title')} onClose={onClose} className="max-w-md">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (chosen !== '' && reasonOk) withdraw.mutate()
        }}
      >
        <label htmlFor="withdraw-team" className="text-sm font-semibold">
          {t('withdraw.team')}
        </label>
        <select id="withdraw-team" className={inputCls} value={chosen} onChange={(e) => { setTeamId(e.target.value) }}>
          {candidates.map((r) => (
            <option key={r.team_id} value={r.team_id}>
              {pickText(r.team.name, locales)}
            </option>
          ))}
        </select>
        <label htmlFor="withdraw-reason" className="text-sm font-semibold">
          {t('withdraw.reason')}
        </label>
        <input id="withdraw-reason" className={inputCls} maxLength={200} value={reason} onChange={(e) => { setReason(e.target.value) }} />
        <ErrorLine error={withdraw.error ?? rows.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>
            {t('confirm.cancel')}
          </button>
          <button type="submit" className={btnDanger} disabled={chosen === '' || !reasonOk || withdraw.isPending}>
            {t('withdraw.submit')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

/** Hazır grup modunda grubu oyundan çıkarır (DESIGN §5.2 "Grup çıkarma"; onaylı). */
export function RemoveTeamDialog({ state, locales, onClose }: DialogProps): JSX.Element {
  const { t } = useTranslation('host')
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: hostRemoveTeam,
    onSettled: () => qc.invalidateQueries({ queryKey: liveKeys.host() }),
  })
  return (
    <Dialog title={t('remove_team.title')} onClose={onClose} className="max-w-md">
      <ul className="flex flex-col gap-2">
        {state.teams.map((tm) => (
          <li key={tm.id} className="flex flex-wrap items-center gap-3 rounded-1 border-(length:--bw-1) border-line px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-semibold">{pickText(tm.name, locales)}</span>
            <ConfirmRemove
              label={t('teams.remove')}
              confirmLabel={t('teams.remove_yes')}
              message={t('teams.remove_confirm', { name: pickText(tm.name, locales) })}
              disabled={remove.isPending}
              onConfirm={() => {
                remove.mutate(tm.id)
              }}
            />
          </li>
        ))}
      </ul>
      <ErrorLine error={remove.error} />
      <button type="button" className={`${btnSecondary} self-end`} onClick={onClose}>
        {t('pair.close')}
      </button>
    </Dialog>
  )
}

/** Grubun bağlı telefonları; yanlış ya da kaybolan telefon çıkarılır (onaylı). Kod aynı kalır. */
export function DevicesDialog({ state, locales, onClose }: DialogProps): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const qc = useQueryClient()
  const first = state.teams.find((tm) => tm.connected_devices > 0) ?? state.teams[0]
  const [teamId, setTeamId] = useState(first?.id ?? '')
  const devices = useQuery({
    queryKey: hostKeys.devices(teamId),
    queryFn: ({ signal }) => getTeamDevices(teamId, signal),
    enabled: teamId !== '',
  })
  const revoke = useMutation({
    mutationFn: (deviceId: string) => revokeTeamDevice(teamId, deviceId),
    onSettled: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: hostKeys.devices(teamId) }), qc.invalidateQueries({ queryKey: liveKeys.host() })])
    },
  })
  const time = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' })
  return (
    <Dialog title={t('devices.title')} onClose={onClose} className="max-w-md">
      <label className="flex flex-col gap-1 text-sm font-semibold">
        {t('devices.team')}
        <select
          className={inputCls}
          value={teamId}
          onChange={(e) => {
            setTeamId(e.target.value)
            revoke.reset()
          }}
        >
          {state.teams.map((tm) => (
            <option key={tm.id} value={tm.id}>
              {pickText(tm.name, locales)} · {t('teams.devices', { count: tm.connected_devices })}
            </option>
          ))}
        </select>
      </label>
      {devices.isPending ? (
        <p role="status">{t('devices.loading')}</p>
      ) : devices.data !== undefined && devices.data.length === 0 ? (
        <p>{t('devices.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {devices.data?.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-1 border-(length:--bw-1) border-line px-3 py-2">
              <span className="min-w-0 flex-1">
                {/* Sıra numarası değil kimlik parçası: çıkarmadan sonra kalanların adı kaymaz. */}
                <span className="block truncate font-semibold">{d.label ?? t('devices.unnamed', { n: d.id.slice(0, 4).toUpperCase() })}</span>
                <span className="block font-mono text-xs text-ink-muted">{t('devices.last_seen', { time: time.format(new Date(d.last_seen_at)) })}</span>
              </span>
              <ConfirmRemove
                label={t('devices.remove')}
                confirmLabel={t('devices.remove_yes')}
                message={t('devices.remove_confirm')}
                disabled={revoke.isPending}
                onConfirm={() => {
                  revoke.mutate(d.id)
                }}
              />
            </li>
          ))}
        </ul>
      )}
      <ErrorLine error={devices.error ?? revoke.error} />
      <button type="button" className={`${btnSecondary} self-end`} onClick={onClose}>
        {t('pair.close')}
      </button>
    </Dialog>
  )
}

/** Açık girişte birden çok grubu tek onayla çıkarır (PC §3.6). */
export function RemoveTeamsDialog({ state, locales, onClose }: DialogProps): JSX.Element {
  const { t } = useTranslation('host')
  const qc = useQueryClient()
  const teams = state.teams.filter((tm) => tm.status !== 'withdrawn')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  // Pencere açıkken ayrılan grup seçimde kalmaz; sonradan katılan kendiliğinden seçilmez.
  const ids = teams.filter((tm) => picked.has(tm.id)).map((tm) => tm.id)
  const remove = useMutation({
    mutationFn: () => hostRemoveTeams(ids),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: liveKeys.host() })
      onClose()
    },
  })
  const row = 'flex min-h-11 items-center gap-3 rounded-1 px-2 hover:bg-hover'
  return (
    <Dialog title={t('remove_teams.title')} onClose={onClose} className="max-w-md">
      <p className="text-sm text-ink-muted">{t(state.session?.status === 'lobby' ? 'remove_teams.body' : 'remove_teams.body_live')}</p>
      {!state.game.join_closed && <p className="text-sm font-semibold text-warn">{t('remove_teams.join_open')}</p>}
      <fieldset className="flex flex-col gap-1" disabled={remove.isPending}>
        <legend className="text-sm font-semibold">{t('teams.label')}</legend>
        <label className={`${row} font-semibold`}>
          <input
            type="checkbox"
            className="size-5 accent-accent"
            checked={teams.length > 0 && ids.length === teams.length}
            onChange={(e) => {
              setPicked(new Set(e.target.checked ? teams.map((tm) => tm.id) : []))
            }}
          />
          {t('remove_teams.all')}
        </label>
        <div className="max-h-[45vh] overflow-y-auto">
          {teams.map((tm) => (
            <label key={tm.id} className={row}>
              <input
                type="checkbox"
                className="size-5 accent-accent"
                checked={picked.has(tm.id)}
                onChange={(e) => {
                  const next = new Set(picked)
                  if (e.target.checked) next.add(tm.id)
                  else next.delete(tm.id)
                  setPicked(next)
                }}
              />
              <span className="min-w-0 flex-1 truncate">{pickText(tm.name, locales)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <ErrorLine error={remove.error} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btnSecondary} onClick={onClose}>
          {t('pair.close')}
        </button>
        <ConfirmRemove
          label={t('remove_teams.submit', { count: ids.length })}
          confirmLabel={t('teams.remove_yes')}
          message={t('remove_teams.confirm', { count: ids.length })}
          disabled={ids.length === 0 || remove.isPending}
          onConfirm={() => {
            remove.mutate()
          }}
        />
      </div>
    </Dialog>
  )
}
