import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError, saveBlob } from '@/api/client'
import type { GameListItem, GameSummary, Locale, TeamFinding } from '@/api/types'
import { gameCard, studioTeamCard, type CardSpec } from '@/features/share/cardSpec'

import { ConfirmInline } from './ConfirmInline'
import { DownloadButton } from './DownloadButton'
import { ErrorAlert } from './ErrorAlert'
import { GameSummaryPanel } from './GameSummaryPanel'
import { errorText, studioText } from './errorText'
import { formatDateTime } from './formatDate'
import { QuizFrame } from './QuizFrame'
import {
  deleteGame,
  downloadResults,
  finishGame,
  getResults,
  getSummary,
  handOffToHost,
  listGames,
  listHostSessions,
  listSessions,
  revokeHostSession,
  studioKeys,
} from './studioApi'
import { isVoteOnly, resolveText } from './studioLogic'
import { useToast } from './toastContext'
import { btnPrimary, btnSecondary, errorCls, headingCls, helpCls, panelCls } from './ui'

/** Rota: /studio/quizzes/:quizId/games — oyun geçmişi, sonuçlar ve Excel indirme (DESIGN §5.4). */
export default function GamesPage(): JSX.Element {
  return <QuizFrame>{(q) => <GamesView quiz={{ id: q.id, default_locale: q.default_locale, gamesKey: studioKeys.games(q.id), load: () => listGames(q.id) }} />}</QuizFrame>
}

/** Oyun geçmişinin kaynağı: quiz (hızlı oyun) ya da yarışma. */
export interface GamesOwner {
  id: string
  default_locale: Locale
  gamesKey: readonly unknown[]
  load: () => Promise<GameListItem[]>
}

export function GamesView({ quiz }: { quiz: GamesOwner }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const query = useQuery({ queryKey: quiz.gamesKey, queryFn: quiz.load, retry: false })
  const [openId, setOpenId] = useState<string | null>(null)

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
  if (query.data.length === 0) return <p className={helpCls}>{t('games.empty')}</p>

  return (
    <ul aria-label={t('games.list')} className="flex flex-col gap-4">
      {query.data.map((g) => (
        <GameRow
          key={g.id}
          game={g}
          quiz={quiz}
          expanded={openId === g.id}
          onToggle={() => {
            setOpenId((cur) => (cur === g.id ? null : g.id))
          }}
        />
      ))}
    </ul>
  )
}

function GameRow({ game: g, quiz, expanded, onToggle }: { game: GameListItem; quiz: GamesOwner; expanded: boolean; onToggle: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const navigate = useNavigate()
  const notify = useToast()
  const panelId = useId()
  const when = formatDateTime(i18n.language, g.started_at)
  const winner = g.winner === null ? null : resolveText(g.winner.name, [i18n.language, quiz.default_locale])
  const refresh = async (): Promise<void> => {
    await Promise.all([qc.invalidateQueries({ queryKey: quiz.gamesKey }), qc.invalidateQueries({ queryKey: ['studio', 'quizzes'] }), qc.invalidateQueries({ queryKey: ['studio', 'competitions'] })])
  }
  const finish = useMutation({
    mutationFn: () => finishGame(g.id),
    onSuccess: async () => {
      notify(t('games.finished_toast'))
      await refresh()
    },
  })
  const remove = useMutation({
    mutationFn: () => deleteGame(g.id),
    onSuccess: async () => {
      notify(t('games.deleted'))
      await refresh()
    },
  })
  const resume = useMutation({
    mutationFn: async () => handOffToHost(g.id, null),
    onSuccess: (path) => {
      void navigate(path)
    },
  })

  return (
    <li className={`${panelCls} flex flex-col gap-3`}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <p className="font-bold">
          <time dateTime={g.started_at}>{when}</time>
        </p>
        <p className="text-sm">{studioText(i18n, `play.mode.${g.join_mode}`)}</p>
        <p className="text-sm text-ink-muted">
          {t('quizzes.teams', { count: g.team_count })} · {t('games.stages', { count: g.stage_count })}
        </p>
        <p className="text-sm">{winner !== null && winner !== '' ? t('games.winner', { name: winner }) : ''}</p>
        <span className="rounded-1 border-(length:--bw-1) border-edge px-2 text-xs font-bold uppercase">{studioText(i18n, `games.status.${g.status}`)}</span>
      </div>
      <ErrorAlert error={finish.error ?? remove.error ?? resume.error} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnSecondary} aria-expanded={expanded} aria-controls={panelId} onClick={onToggle}>
          {t('games.results', { date: when })}
        </button>
        {g.status === 'open' && (
          <>
            <button
              type="button"
              className={btnPrimary}
              disabled={resume.isPending}
              onClick={() => {
                resume.mutate()
              }}
            >
              {t('games.go_host')}
            </button>
            <ConfirmInline
              label={t('games.finish')}
              variant="secondary"
              message={t('games.finish_confirm')}
              confirmLabel={t('games.finish_yes')}
              pending={finish.isPending}
              onConfirm={() => {
                finish.mutate()
              }}
            />
          </>
        )}
        {g.status === 'finished' && (
          <ConfirmInline
            label={t('games.delete')}
            message={t('games.delete_confirm')}
            confirmLabel={t('games.delete_yes')}
            pending={remove.isPending}
            onConfirm={() => {
              remove.mutate()
            }}
          />
        )}
      </div>
      <div id={panelId}>{expanded && <GameDetails game={g} quiz={quiz} />}</div>
    </li>
  )
}

function GameDetails({ game: g, quiz }: { game: GameListItem; quiz: GamesOwner }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { t: tc } = useTranslation('common')
  const qc = useQueryClient()
  const prefer = [i18n.language, quiz.default_locale]
  const results = useQuery({ queryKey: studioKeys.results(g.id), queryFn: () => getResults(g.id), retry: false })
  const summary = useQuery({ queryKey: studioKeys.summary(g.id), queryFn: () => getSummary(g.id), enabled: g.status === 'finished', retry: false })
  const sessions = useQuery({ queryKey: studioKeys.sessions(g.id), queryFn: () => listSessions(g.id), retry: false })
  const hostSessions = useQuery({ queryKey: studioKeys.hostSessions(g.id), queryFn: () => listHostSessions(g.id), enabled: g.status === 'open', retry: false })
  const revoke = useMutation({
    mutationFn: (id: string) => revokeHostSession(g.id, id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: studioKeys.hostSessions(g.id) })
    },
  })
  const stageTitle = (id: string): string => {
    const s = results.data?.stages.find((x) => x.stage_id === id)
    return s === undefined ? t('games.unknown_stage') : resolveText(s.title, prefer) || t('games.untitled_stage')
  }
  const sum = summary.data?.summary ?? null
  const multiStage = (results.data?.stages.length ?? 0) > 1
  const cardInput = (s: GameSummary) => ({
    title: resolveText(summary.data?.title ?? {}, prefer),
    finishedAt: g.finished_at,
    summary: s,
    nameOf: (r: TeamFinding) => resolveText(r.name, prefer) || t('results.unnamed'),
  })
  // Stüdyo bilgisayardadır: kart paylaşılmaz, iner.
  const saveCard = async (spec: CardSpec): Promise<void> => {
    const { renderCard } = await import('@/features/share/renderCard')
    const file = await renderCard(spec, summary.data?.theme)
    saveBlob(file, file.name)
  }
  const ranked = (results.data?.stages ?? []).filter((s) => s.ranking.length > 0)

  return (
    <div className="flex flex-col gap-5 border-t-(length:--bw-1) border-line pt-4">
      <div className="flex flex-wrap items-start gap-3" role="group" aria-label={t('results.downloads')}>
        <DownloadButton label={t('results.download_xlsx')} action={() => downloadResults(g.id, i18n.language)} />
        {sum !== null && !isVoteOnly(sum) && results.isSuccess && (
          <DownloadButton label={t('summary.game_card')} action={() => saveCard(gameCard(tc, i18n.language, { ...cardInput(sum), multiStage }))} />
        )}
      </div>

      {(results.isPending || sessions.isPending) && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {results.isError && (
        <p role="alert" className={errorCls}>
          {errorText(i18n, isApiError(results.error) ? results.error.code : 'unknown')}
        </p>
      )}
      {summary.isError && <ErrorAlert error={summary.error} />}
      {sum !== null && (
        <GameSummaryPanel summary={sum} prefer={prefer} stageTitle={multiStage ? stageTitle : null} onTeamCard={(r) => saveCard(studioTeamCard(tc, i18n.language, cardInput(sum), r))} />
      )}
      {results.isSuccess && ranked.length === 0 && <p className={helpCls}>{t('results.empty')}</p>}
      {ranked.map((s) => {
        const title = resolveText(s.title, prefer) || t('games.untitled_stage')
        return (
          <div key={s.stage_id} className="flex flex-col gap-2">
            <h3 className="text-md font-bold">{`${String(s.position + 1)}. ${title}`}</h3>
            <div className="overflow-x-auto rounded-1 border-(length:--bw-1) border-line bg-paper">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">{t('results.caption', { stage: title })}</caption>
                <thead className="bg-paper-2">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-bold">
                      {t('results.rank')}
                    </th>
                    <th scope="col" className="px-3 py-2 font-bold">
                      {t('results.team')}
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-bold">
                      {t('results.total')}
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-bold">
                      {t('results.correct')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {s.ranking.map((r) => (
                    <tr key={r.team_id} className="border-t-(length:--bw-1) border-line">
                      <td className="px-3 py-2 font-mono tabular-nums">{r.rank ?? '–'}</td>
                      <td className="px-3 py-2">
                        {resolveText(r.name, prefer) || t('results.unnamed')}
                        {r.status === 'withdrawn' && <span className="ml-2 text-xs text-ink-muted">{t('results.withdrawn')}</span>}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.total}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.correct_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      })}

      {sessions.isSuccess && sessions.data.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className={headingCls}>{t('sessions.title')}</h3>
          <ul className="flex flex-col gap-2">
            {sessions.data.map((s) => {
              const name = stageTitle(s.stage_id)
              return (
                <li key={s.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 text-sm">
                  <span className="font-semibold">{name}</span>
                  <span>{studioText(i18n, `sessions.status.${s.status}`, { defaultValue: s.status })}</span>
                  <span className="text-ink-muted">{formatDateTime(i18n.language, s.started_at)}</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {g.status === 'open' && hostSessions.isSuccess && (
        <div className="flex flex-col gap-2">
          <h3 className={headingCls}>{t('games.host_sessions')}</h3>
          <ErrorAlert error={revoke.error} />
          {hostSessions.data.length === 0 && <p className={helpCls}>{t('games.no_host_sessions')}</p>}
          <ul className="flex flex-col gap-2">
            {hostSessions.data.map((h) => {
              const label = h.label ?? studioText(i18n, `games.origin.${h.origin}`, { defaultValue: h.origin })
              return (
                <li key={h.id} className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="font-semibold">{label}</span>
                  <span>{h.connected ? t('games.connected') : t('games.offline')}</span>
                  <span className="text-ink-muted">{formatDateTime(i18n.language, h.last_seen_at)}</span>
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={revoke.isPending}
                    aria-label={t('games.revoke_named', { name: label })}
                    onClick={() => {
                      revoke.mutate(h.id)
                    }}
                  >
                    {t('games.revoke')}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
