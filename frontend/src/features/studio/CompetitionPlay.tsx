import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import { Dialog } from '@/components/Dialog'
import { Icon } from '@/components/Icon'
import { TeamMark } from '@/components/team/TeamMark'

import { competitionKeys, getCompetitionReadiness, listCompetitionTeams, openCompetitionGame, type Competition } from './competitionApi'
import { errorText } from './errorText'
import { ReadinessList } from './ReadinessList'
import { OpenGameChoice } from './OpenGameChoice'
import { finishGame, handOffToHost } from './studioApi'
import { resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, errorCls, helpCls } from './ui'

const MAX_TEAMS_PER_STAGE = 40

/** "Oyna" / "Devam": yarışma oyununu açar ya da açık oyunun host paneline gider (DESIGN §5.4 Yarışmalar). */
export function CompetitionPlay({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const resume = async (gameId: string): Promise<void> => {
    setPending(true)
    setError(null)
    try {
      void navigate(await handOffToHost(gameId, null))
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      setPending(false)
    }
  }
  const start = (): void => {
    if (c.open_game_id !== null) void resume(c.open_game_id)
    else setOpen(true)
  }

  // Liste sağ tık menüsünden "Oyna": bir kez başlatılır; state silinir ki yenilemede yeniden açılmasın.
  const location = useLocation()
  const wanted = (location.state as { play?: boolean } | null)?.play === true
  const handled = useRef(false)
  useEffect(() => {
    if (!wanted || handled.current) return
    handled.current = true
    void navigate('.', { replace: true, state: null })
    start()
  })

  return (
    <>
      <button
        type="button"
        className={btnPrimary}
        disabled={pending}
        onClick={() => {
          start()
        }}
      >
        <Icon name={c.open_game_id === null ? 'player-play' : 'player-track-next'} className="size-4.5" />
        {c.open_game_id === null ? t('play.open') : t('play.resume')}
      </button>
      {error !== null && (
        <p role="alert" className={`${errorCls} w-full`}>
          {errorText(i18n, error)}
        </p>
      )}
      {open && (
        <CompetitionPlayDialog
          competition={c}
          onClose={() => {
            setOpen(false)
          }}
        />
      )}
    </>
  )
}

function CompetitionPlayDialog({ competition: c, onClose }: { competition: Competition; onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const navigate = useNavigate()
  const qc = useQueryClient()
  const requestId = useRef(crypto.randomUUID())
  const submitting = useRef(false)
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{ code: string; gameId: string | null } | null>(null)

  const readyQ = useQuery({ queryKey: competitionKeys.readiness(c.id), queryFn: () => getCompetitionReadiness(c.id), retry: false })
  const teamsQ = useQuery({ queryKey: competitionKeys.teams(c.id), queryFn: () => listCompetitionTeams(c.id), retry: false })
  const teams = teamsQ.data ?? []
  const chosen = teams.filter((x) => !excluded.has(x.id))
  const problems = readyQ.data?.problems ?? []
  const teamsOk = chosen.length >= 2 && chosen.length <= MAX_TEAMS_PER_STAGE
  const canStart = readyQ.isSuccess && problems.length === 0 && teamsOk && !pending

  const enter = async (gameId: string, token: string | null): Promise<void> => {
    const path = await handOffToHost(gameId, token)
    await qc.invalidateQueries({ queryKey: competitionKeys.all() })
    void navigate(path)
  }

  const submit = async (e?: SyntheticEvent): Promise<void> => {
    e?.preventDefault()
    if (!canStart || submitting.current) return
    submitting.current = true
    setPending(true)
    setError(null)
    try {
      const res = await openCompetitionGame(c.id, { team_ids: chosen.map((x) => x.id), request_id: requestId.current })
      await enter(res.game.id, res.host_token)
    } catch (err) {
      if (isApiError(err)) {
        const gid = err.details?.game_id
        setError({ code: err.code, gameId: typeof gid === 'string' ? gid : null })
      } else setError({ code: 'unknown', gameId: null })
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  // Açık oyunu (oturumu dahil) bitirip yeni oyunu aynı onayla açar.
  const closeAndStart = async (gameId: string): Promise<void> => {
    setPending(true)
    try {
      await finishGame(gameId)
    } catch (err) {
      setError({ code: isApiError(err) ? err.code : 'unknown', gameId: null })
      setPending(false)
      return
    }
    requestId.current = crypto.randomUUID()
    setPending(false)
    await submit()
  }

  return (
    <Dialog title={t('competitions.play_title')} onClose={onClose} className="max-w-2xl">
      <form
        className="flex flex-col gap-5"
        noValidate
        onSubmit={(e) => {
          void submit(e)
        }}
      >
        {readyQ.isPending && <p role="status">{t('status.loading')}</p>}
        {readyQ.isSuccess && <ReadinessList problems={readyQ.data.problems} warnings={readyQ.data.warnings} />}
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-bold">{t('competitions.play_teams')}</legend>
          {teams.length === 0 && teamsQ.isSuccess && <p className={helpCls}>{t('competitions.play_no_teams')}</p>}
          <ul className="grid gap-2 sm:grid-cols-2">
            {teams.map((team) => {
              const name = resolveText(team.name, [i18n.language, c.default_locale]) || t('team.unnamed')
              return (
                <li key={team.id}>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!excluded.has(team.id)}
                      onChange={(e) => {
                        const next = new Set(excluded)
                        if (e.target.checked) next.delete(team.id)
                        else next.add(team.id)
                        setExcluded(next)
                      }}
                    />
                    <TeamMark team={team} size="1.5rem" label={name} />
                    <span>{name}</span>
                  </label>
                </li>
              )
            })}
          </ul>
          {teamsQ.isSuccess && !teamsOk && <p className={errorCls}>{t('competitions.play_team_range', { max: MAX_TEAMS_PER_STAGE })}</p>}
        </fieldset>
        <div aria-live="assertive">
          {error !== null && (
            <div role="alert" className="flex flex-col items-start gap-2">
              <p className={errorCls}>{errorText(i18n, error.code)}</p>
              {error.code === 'game_open' && error.gameId !== null && (
                <OpenGameChoice
                  pending={pending}
                  onGo={() => {
                    if (error.gameId !== null) void enter(error.gameId, null)
                  }}
                  onCloseAndStart={() => {
                    if (error.gameId !== null) void closeAndStart(error.gameId)
                  }}
                />
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={btnPrimary} disabled={!canStart}>
            {pending ? t('status.loading') : t('play.start')}
          </button>
          <Link to={`/studio/demo?competition=${c.id}`} className={btnSecondary} onClick={onClose}>
            {t('demo.try')}
          </Link>
          <button type="button" className={btnSecondary} onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
