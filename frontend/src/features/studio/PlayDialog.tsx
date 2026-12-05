import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useMemo, useRef, useState, type JSX, type KeyboardEvent, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import type { GameDetail, JoinMode, OpenGameInput } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'

import { MAX_STAGES, MAX_TEAMS_PER_GAME, newPlanRow, planPayload, validatePlan, type PlanRow } from './contentLogic'
import { errorText, studioText } from './errorText'
import { LocalizedFields } from './LocalizedFields'
import { ReadinessList } from './ReadinessList'
import { getGame, getQuiz, getReadiness, handOffToHost, listGames, listTeams, openGame, studioKeys } from './studioApi'
import { JOIN_MODES, resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls } from './ui'

function planFrom(detail: GameDetail): PlanRow[] {
  if (detail.stages.length < 2) return []
  return detail.stages.map((s) => ({
    ...newPlanRow(s.question_count),
    title: { ...s.title },
    advanceCount: s.advance_count === null ? '' : String(s.advance_count),
    carry: s.carry_points,
  }))
}

/**
 * "Oyna" diyaloğu (DESIGN §5.4): katılım modu, hazır grup seçimi, etap planı ve hazırlık sorunları.
 * Başarıda host token'ı host oturumuna yazılır ve host paneline gidilir (PC §8.3, §9.3).
 */
export function PlayDialog({ quizId, onClose }: { quizId: string; onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const dialogRef = useRef<HTMLDivElement>(null)
  const requestId = useRef(crypto.randomUUID())
  const [mode, setMode] = useState<JoinMode | null>(null)
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const [rows, setRows] = useState<PlanRow[] | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{ code: string; gameId: string | null } | null>(null)
  const submitting = useRef(false)

  const quizQ = useQuery({ queryKey: studioKeys.quiz(quizId), queryFn: () => getQuiz(quizId), retry: false })
  const teamsQ = useQuery({ queryKey: studioKeys.teams(quizId), queryFn: () => listTeams(quizId), retry: false })
  const gamesQ = useQuery({ queryKey: studioKeys.games(quizId), queryFn: () => listGames(quizId), retry: false })
  const last = gamesQ.data?.[0]
  const lastDetailQ = useQuery({
    queryKey: studioKeys.game(last?.id ?? ''),
    queryFn: () => getGame(last?.id ?? ''),
    enabled: last?.join_mode === 'teams',
    retry: false,
  })
  const quiz = quizQ.data
  const joinMode: JoinMode = mode ?? last?.join_mode ?? quiz?.default_join_mode ?? 'open'
  const readyQ = useQuery({
    queryKey: studioKeys.readiness(quizId, joinMode),
    queryFn: () => getReadiness(quizId, joinMode),
    retry: false,
  })

  const teams = useMemo(() => teamsQ.data ?? [], [teamsQ.data])
  const chosen = teams.filter((x) => !excluded.has(x.id))
  const planRows = rows ?? (lastDetailQ.data !== undefined ? planFrom(lastDetailQ.data) : [])
  const locales = quiz?.content_locales ?? []
  const def = quiz?.default_locale ?? 'tr'
  const total = quiz?.question_count ?? 0
  const planErrors = joinMode === 'teams' ? validatePlan(planRows, locales, def, total) : {}
  const teamsOk = joinMode === 'open' || (chosen.length >= 2 && chosen.length <= MAX_TEAMS_PER_GAME)
  const problems = readyQ.data?.problems ?? []
  const canStart = quiz !== undefined && readyQ.isSuccess && problems.length === 0 && teamsOk && Object.keys(planErrors).length === 0 && !pending
  const label = (id: string): string => resolveText(teams.find((x) => x.id === id)?.name, [i18n.language, def]) || t('team.unnamed')

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.querySelector<HTMLElement>('input[type="radio"]:checked')?.focus()
    return () => {
      opener?.focus()
    }
  }, [])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    const target = e.target
    const typing = target instanceof HTMLInputElement ? target.type === 'text' : target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
    if (!typing && !e.altKey && !e.ctrlKey && !e.metaKey && (e.key === '1' || e.key === '2')) {
      setMode(e.key === '1' ? 'open' : 'teams')
      return
    }
    if (e.key === 'Tab') {
      const nodes = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]') ?? [],
      ).filter((n) => !n.hasAttribute('disabled'))
      const first = nodes[0]
      const lastNode = nodes[nodes.length - 1]
      if (first === undefined || lastNode === undefined) return
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        lastNode.focus()
      } else if (!e.shiftKey && document.activeElement === lastNode) {
        e.preventDefault()
        first.focus()
      }
    }
  }

  const enter = async (gameId: string, token: string | null): Promise<void> => {
    const path = await handOffToHost(gameId, token)
    await qc.invalidateQueries({ queryKey: studioKeys.quizzes() })
    void navigate(path)
  }

  const submit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (!canStart || submitting.current) return
    submitting.current = true
    setPending(true)
    setError(null)
    try {
      const body: OpenGameInput = { join_mode: joinMode, request_id: requestId.current }
      if (joinMode === 'teams') {
        body.team_ids = chosen.map((x) => x.id)
        if (planRows.length > 0) body.stages = planPayload(planRows, locales)
      }
      const res = await openGame(quizId, body)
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

  const goOpen = async (gameId: string): Promise<void> => {
    setPending(true)
    try {
      await enter(gameId, null)
    } catch (err) {
      setError({ code: isApiError(err) ? err.code : 'unknown', gameId: null })
      setPending(false)
    }
  }

  const setRow = (key: string, patch: Partial<PlanRow>): void => {
    setRows(planRows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }
  const addStage = (): void => {
    if (planRows.length === 0) {
      const a = Math.ceil(total / 2)
      setRows([newPlanRow(a), newPlanRow(Math.max(total - a, 1))])
    } else setRows([...planRows, newPlanRow(1)])
  }

  return (
    <div className="fixed inset-0 z-(--z-overlay) grid place-items-center overflow-y-auto bg-ink/40 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-h`}
        className="flex max-h-full w-full max-w-2xl flex-col gap-5 overflow-y-auto rounded-2 border-(length:--bw-2) border-ink bg-paper p-6 text-ink shadow-(--shadow-stamp)"
        onKeyDown={onKeyDown}
      >
        <h2 id={`${uid}-h`} className="text-xl font-extrabold">
          {t('play.title')}
        </h2>
        {quizQ.isError && (
          <p role="alert" className={errorCls}>
            {errorText(i18n, isApiError(quizQ.error) ? quizQ.error.code : 'unknown')}
          </p>
        )}
        {quiz === undefined && quizQ.isPending && (
          <p role="status" className="text-ink-muted">
            {t('status.loading')}
          </p>
        )}
        {quiz !== undefined && (
          <form
            noValidate
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              void submit(e)
            }}
          >
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="sr-only">{t('play.mode_legend')}</legend>
              {JOIN_MODES.map((m, i) => (
                <label
                  key={m}
                  className="flex cursor-pointer flex-col gap-1 rounded-2 border-(length:--bw-2) border-line p-4 has-checked:border-ink has-checked:bg-paper-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
                >
                  <span className="flex items-center gap-2 font-bold">
                    <input
                      type="radio"
                      name={`${uid}-mode`}
                      className="size-5 accent-accent"
                      checked={joinMode === m}
                      aria-keyshortcuts={String(i + 1)}
                      onChange={() => {
                        setMode(m)
                      }}
                    />
                    {studioText(i18n, `play.mode.${m}`)}
                  </span>
                  <span className={helpCls}>{studioText(i18n, `play.mode_help.${m}`)}</span>
                </label>
              ))}
            </fieldset>

            {joinMode === 'teams' && (
              <>
                <fieldset className="flex flex-col gap-2">
                  <legend className={labelCls}>{t('play.teams')}</legend>
                  {teamsQ.isPending && <p role="status">{t('status.loading')}</p>}
                  {teamsQ.isSuccess && teams.length === 0 && <p className={helpCls}>{t('play.no_teams')}</p>}
                  <ul className="flex flex-col gap-1">
                    {teams.map((x) => (
                      <li key={x.id}>
                        <label className="flex min-h-10 items-center gap-3">
                          <input
                            type="checkbox"
                            className="size-5 accent-accent"
                            checked={!excluded.has(x.id)}
                            onChange={(e) => {
                              const next = new Set(excluded)
                              if (e.target.checked) next.delete(x.id)
                              else next.add(x.id)
                              setExcluded(next)
                            }}
                          />
                          <TeamMark team={x} size="1.5rem" />
                          {label(x.id)}
                        </label>
                      </li>
                    ))}
                  </ul>
                  {!teamsOk && teamsQ.isSuccess && (
                    <p role="alert" className={errorCls}>
                      {t('play.teams_range', { min: 2, max: MAX_TEAMS_PER_GAME })}
                    </p>
                  )}
                </fieldset>

                <section aria-labelledby={`${uid}-plan`} className="flex flex-col gap-3">
                  <h3 id={`${uid}-plan`} className={labelCls}>
                    {t('play.plan')}
                  </h3>
                  {planRows.length === 0 ? (
                    <p className={helpCls}>{t('play.plan_single', { count: total })}</p>
                  ) : (
                    <ol className="flex flex-col gap-3">
                      {planRows.map((r, i) => {
                        const code = planErrors[r.key]
                        return (
                          <li key={r.key} className="flex flex-col gap-3 rounded-1 border-(length:--bw-1) border-line p-3">
                            <LocalizedFields
                              labelKey="play.stage_title_in"
                              labelVars={{ n: i + 1 }}
                              locales={locales}
                              defaultLocale={def}
                              values={r.title}
                              onChange={(title) => {
                                setRow(r.key, { title })
                              }}
                              max={80}
                              errorPrefix={r.key}
                              errors={{}}
                              required
                            />
                            <div className="flex flex-wrap gap-4">
                              <div className="flex flex-col gap-1">
                                <label htmlFor={`${r.key}-n`} className={labelCls}>
                                  {t('play.stage_questions', { n: i + 1 })}
                                </label>
                                <input
                                  id={`${r.key}-n`}
                                  inputMode="numeric"
                                  className={`${inputCls} w-28`}
                                  value={r.questionCount}
                                  onChange={(e) => {
                                    setRow(r.key, { questionCount: e.target.value })
                                  }}
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <label htmlFor={`${r.key}-a`} className={labelCls}>
                                  {t('play.stage_advance', { n: i + 1 })}
                                </label>
                                <input
                                  id={`${r.key}-a`}
                                  inputMode="numeric"
                                  className={`${inputCls} w-28`}
                                  value={r.advanceCount}
                                  placeholder={t('play.stage_advance_none')}
                                  onChange={(e) => {
                                    setRow(r.key, { advanceCount: e.target.value })
                                  }}
                                />
                              </div>
                              <label className="flex min-h-11 items-end gap-2 pb-2 text-md">
                                <input
                                  type="checkbox"
                                  className="size-5 accent-accent"
                                  checked={r.carry}
                                  disabled={r.advanceCount.trim() === ''}
                                  onChange={(e) => {
                                    setRow(r.key, { carry: e.target.checked })
                                  }}
                                />
                                {t('play.stage_carry', { n: i + 1 })}
                              </label>
                              <button
                                type="button"
                                className={`${btnSecondary} self-end`}
                                aria-label={t('play.stage_remove', { n: i + 1 })}
                                onClick={() => {
                                  setRows(planRows.filter((x) => x.key !== r.key))
                                }}
                              >
                                {t('question.remove')}
                              </button>
                            </div>
                            {code !== undefined && (
                              <p role="alert" className={errorCls}>
                                {studioText(i18n, `play.plan_error.${code}`, { total })}
                              </p>
                            )}
                          </li>
                        )
                      })}
                    </ol>
                  )}
                  <div className="flex flex-wrap gap-3">
                    <button type="button" className={btnSecondary} disabled={total < 2 || planRows.length >= MAX_STAGES} onClick={addStage}>
                      {t('play.stage_add')}
                    </button>
                    {planRows.length > 0 && (
                      <button
                        type="button"
                        className={btnSecondary}
                        onClick={() => {
                          setRows([])
                        }}
                      >
                        {t('play.plan_clear')}
                      </button>
                    )}
                  </div>
                </section>
              </>
            )}

            <section aria-labelledby={`${uid}-ready`} className="flex flex-col gap-2">
              <h3 id={`${uid}-ready`} className={labelCls}>
                {t('readiness.title')}
              </h3>
              {readyQ.isPending && <p role="status">{t('status.loading')}</p>}
              {readyQ.isError && (
                <p role="alert" className={errorCls}>
                  {errorText(i18n, isApiError(readyQ.error) ? readyQ.error.code : 'unknown')}
                </p>
              )}
              {readyQ.isSuccess && <ReadinessList problems={readyQ.data.problems} warnings={readyQ.data.warnings} />}
            </section>

            <div aria-live="assertive">
              {error !== null && (
                <div role="alert" className="flex flex-col items-start gap-2">
                  <p className={errorCls}>{errorText(i18n, error.code)}</p>
                  {error.code === 'game_open' && error.gameId !== null && (
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={pending}
                      onClick={() => {
                        if (error.gameId !== null) void goOpen(error.gameId)
                      }}
                    >
                      {t('play.go_open')}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-3">
              <button type="submit" className={btnPrimary} disabled={!canStart}>
                {pending ? t('play.starting') : t('play.start')}
              </button>
              <button type="button" className={btnSecondary} onClick={onClose}>
                {t('common.cancel')}
              </button>
            </div>
          </form>
        )}
        {quiz === undefined && !quizQ.isPending && (
          <div>
            <button type="button" className={btnSecondary} onClick={onClose}>
              {t('common.cancel')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
