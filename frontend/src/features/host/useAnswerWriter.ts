import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { hostDeleteAnswer, hostSubmitAnswer, isApiError, newRequestId, type AnswerChoice } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'
import type { HostAnswer, HostState, HostTeam } from '@/api/types'
import { errorText } from '@/lib/errorText'

import { hostOverrideAnswer, hostSubmitVote } from './hostApi'
import { answerScope } from './hostLogic'

interface LocalAnswer {
  /** Soru ya da (oylamada) eşleşme. */
  scope: string
  /** null = cevabı sil. */
  choice: AnswerChoice | null
  reason: string
  requestId: string
  phase: 'saving' | 'error'
}

export interface AnswerWriter {
  /** Yereldeki (kaydediliyor / kaydedilemedi) seçim varsa o, yoksa sunucudaki cevap. */
  choiceOf: (team: HostTeam) => AnswerChoice | null
  phaseOf: (team: HostTeam) => LocalAnswer['phase'] | null
  write: (teamId: string, choice: AnswerChoice | null, reason: string) => void
  retry: (teamId: string) => void
  /** Geçerli soruda kaydedilemeyen cevap sayısı. */
  unsaved: number
}

function serverChoice(answer: HostAnswer | null): AnswerChoice | null {
  return answer === null ? null : (answer.value ?? answer.option_id)
}

/** Ağ, hız sınırı ve sunucu hataları aynı `request_id` ile yeniden denenebilir; diğerleri kesin rettir. */
function isRetryable(err: unknown): boolean {
  return !isApiError(err) || err.code === 'network_error' || err.code === 'rate_limited' || err.status >= 500
}

/**
 * Hızlı cevap girişi: gruplar birbirini beklemez (genel kilit yok), aynı grubun yazmaları sıraya girer
 * ve yalnız son seçim gönderilir. Cevap yazmak oturum `version`'ını artırmaz, durum eylemleriyle çakışmaz.
 */
export function useAnswerWriter(state: HostState, notify: (text: string) => void): AnswerWriter {
  const { i18n } = useTranslation()
  const qc = useQueryClient()
  const [local, setLocal] = useState<Record<string, LocalAnswer>>({})
  const latest = useRef(new Map<string, string>())
  const queue = useRef(new Map<string, Promise<void>>())
  const scope = answerScope(state.question)

  const send = useCallback(
    async (teamId: string, job: LocalAnswer): Promise<void> => {
      const mine = (): boolean => latest.current.get(teamId) === job.requestId
      const settle = (phase: 'error' | null): void => {
        if (!mine()) return
        setLocal((cur) => {
          if (phase !== null) return { ...cur, [teamId]: { ...job, phase } }
          return Object.fromEntries(Object.entries(cur).filter(([id]) => id !== teamId))
        })
      }
      if (!mine()) return
      const now = qc.getQueryData<HostState>(liveKeys.host())
      const session = now?.session
      if (session == null || now?.question === undefined || answerScope(now.question) !== job.scope) {
        settle(null)
        return
      }
      const had = now.teams.find((tm) => tm.id === teamId)?.answer != null
      const target = { sqId: now.question.sq_id, teamId }
      try {
        let answer: HostAnswer | null = null
        if (now.question.versus !== undefined) {
          if (typeof job.choice === 'string') answer = await hostSubmitVote(session.id, { matchId: now.question.versus.match_id, teamId, entryId: job.choice }, job.requestId)
        } else if (job.choice === null) {
          if (had) await hostDeleteAnswer(session.id, { ...target, reason: job.reason })
        } else if (had || now.question.answer_mode === 'players') answer = await hostOverrideAnswer(session.id, { ...target, optionId: job.choice, reason: job.reason }, job.requestId)
        else answer = await hostSubmitAnswer(session.id, { ...target, optionId: job.choice }, job.requestId)
        // Canlı durum yeniden çekilene kadar satır boş görünmesin.
        qc.setQueryData<HostState>(liveKeys.host(), (cur) =>
          cur === undefined || answerScope(cur.question) !== job.scope ? cur : { ...cur, teams: cur.teams.map((tm) => (tm.id === teamId ? { ...tm, answer } : tm)) },
        )
        settle(null)
      } catch (err) {
        if (isRetryable(err)) settle('error')
        else {
          settle(null)
          notify(errorText(i18n, isApiError(err) ? err.code : 'unknown'))
        }
        void qc.invalidateQueries({ queryKey: liveKeys.host() })
      }
    },
    [qc, i18n, notify],
  )

  const enqueue = (teamId: string, job: LocalAnswer): void => {
    latest.current.set(teamId, job.requestId)
    setLocal((cur) => ({ ...cur, [teamId]: job }))
    queue.current.set(
      teamId,
      (queue.current.get(teamId) ?? Promise.resolve()).then(() => send(teamId, job)),
    )
  }

  const current = (teamId: string): LocalAnswer | null => {
    const entry = local[teamId]
    return entry !== undefined && entry.scope === scope ? entry : null
  }

  return {
    choiceOf: (team) => {
      const entry = current(team.id)
      return entry === null ? serverChoice(team.answer) : entry.choice
    },
    phaseOf: (team) => current(team.id)?.phase ?? null,
    write: (teamId, choice, reason) => {
      if (scope !== undefined) enqueue(teamId, { scope, choice, reason, requestId: newRequestId(), phase: 'saving' })
    },
    retry: (teamId) => {
      const entry = current(teamId)
      if (entry !== null) enqueue(teamId, { ...entry, phase: 'saving' })
    },
    unsaved: Object.values(local).filter((e) => e.scope === scope && e.phase === 'error').length,
  }
}
