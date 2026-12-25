import { useEffect, useRef, useState } from 'react'

import type { AnswerChoice } from '@/api/client'
import type { HostQuestion, HostState } from '@/api/types'
import { canTeamAnswer } from '@/features/host/hostLogic'

import { answerBot, joinBot, pingBot, voteBot, type Bot } from './demoApi'

const MIN_DELAY_MS = 1_500
const MAX_DELAY_MS = 9_000
/** Sunucu 30 sn haber alamadığı grubu "bağlantı yok" gösterir. */
const PING_MS = 10_000
const MAX_VALUE = 1e15

/** Doğru bilme olasılığı ilk gruptan sona 0,9'dan 0,35'e iner: puanlar ayrışsın, sıralama değişsin. */
export function botSkill(i: number, count: number): number {
  return 0.9 - (0.55 * i) / Math.max(1, count - 1)
}

export function pickOption(options: readonly { id: string; is_correct: boolean }[], skill: number, random: () => number = Math.random): string | null {
  const right = random() < skill
  const pool = options.filter((o) => o.is_correct === right)
  const from = pool.length > 0 ? pool : options
  return from[Math.floor(random() * from.length)]?.id ?? null
}

/** Doğru değerin çevresinde, onun kadar basamaklı bir tahmin; becerikli grup daha az sapar. */
export function pickValue(correct: number, skill: number, random: () => number = Math.random): number {
  const digits = Math.min(10, String(correct).split('.')[1]?.length ?? 0)
  const spread = (1 - skill) * Math.max(Math.abs(correct) * 0.3, 5 / 10 ** digits)
  const value = Number((correct + (random() * 2 - 1) * spread).toFixed(digits))
  return Math.min(MAX_VALUE, Math.max(correct < 0 ? -MAX_VALUE : 0, value))
}

function choose(q: HostQuestion, skill: number): AnswerChoice | null {
  if (q.type !== 'numeric') return pickOption(q.options, skill)
  return q.correct_value === undefined ? null : pickValue(q.correct_value, skill)
}

/** Aynı soruda her eşleşme ayrı oylanır. */
const askKey = (q: HostQuestion): string => q.versus?.match_id ?? q.sq_id

/** Sahte grup şimdi cevap verir mi: soruda sırası var, cevabı yok ve gruba gerçek bir telefon da katılmamış. */
export function botMayAnswer(state: HostState, teamId: string): boolean {
  const team = state.teams.find((t) => t.id === teamId)
  return team !== undefined && team.answer === null && team.connected_devices <= 1 && canTeamAnswer(state, team)
}

/**
 * Sahte grupları cevaplatır; hazır grup gelmediyse (quiz demosu) önce PIN ile oyuna sokar. Gerçek telefonların
 * uçlarını kullanır; kararlar sunucudadır.
 */
export function useBots(state: HostState | undefined, ready: readonly Bot[], names: readonly string[]): void {
  const [bots, setBots] = useState(ready)
  const joining = useRef(false)
  const latest = useRef(state)
  useEffect(() => {
    latest.current = state
  })

  const pin = state?.game.pin
  useEffect(() => {
    if (pin === undefined || ready.length > 0 || joining.current) return
    joining.current = true
    void Promise.allSettled(names.map((name) => joinBot(pin, name))).then((all) => {
      setBots(all.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
    })
  }, [pin, ready, names])

  const key = state?.question === undefined ? undefined : askKey(state.question)
  // Cevapları yalnız sunucunun girdiği soruda telefonlar susar.
  const answering = state?.session?.status === 'answering' && state.question?.answer_mode !== 'host'
  // Duraklatıp sürdürünce yeniden kurulur; o ana dek cevap vermiş grup atlanır.
  useEffect(() => {
    if (!answering || key === undefined) return undefined
    const deadline = latest.current?.session?.deadline_at
    const left = deadline == null ? Infinity : Date.parse(deadline) - Date.parse(latest.current?.server_now ?? '')
    const max = Math.min(MAX_DELAY_MS, left * 0.7)
    const min = Math.min(MIN_DELAY_MS, max)
    const timers = bots.map((bot, i) =>
      setTimeout(
        () => {
          const now = latest.current
          const q = now?.question
          if (now === undefined || q === undefined || askKey(q) !== key || !botMayAnswer(now, bot.team_id)) return
          const choice = choose(q, botSkill(i, bots.length))
          if (choice === null) return
          const sent = q.versus === undefined ? answerBot(bot.token, q.sq_id, choice) : voteBot(bot.token, q.versus.match_id, String(choice))
          sent.catch(() => undefined)
        },
        min + Math.random() * (max - min),
      ),
    )
    return () => {
      timers.forEach(clearTimeout)
    }
  }, [answering, key, bots])

  useEffect(() => {
    const id = setInterval(() => {
      for (const bot of bots) pingBot(bot.token).catch(() => undefined)
    }, PING_MS)
    return () => {
      clearInterval(id)
    }
  }, [bots])
}
