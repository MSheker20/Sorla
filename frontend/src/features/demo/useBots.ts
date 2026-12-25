import { useEffect, useRef, useState } from 'react'

import type { HostState } from '@/api/types'

import { answerBot, joinBot, pingBot } from './demoApi'

/** Grup başına doğru bilme olasılığı: puanlar ayrışsın, sıralama değişsin. */
export const BOT_SKILL = [0.9, 0.7, 0.5, 0.35] as const
const MIN_DELAY_MS = 1_500
const MAX_DELAY_MS = 9_000
/** Sunucu 30 sn haber alamadığı grubu "bağlantı yok" gösterir. */
const PING_MS = 10_000

interface Bot {
  teamId: string
  token: string
}

export function pickOption(options: readonly { id: string; is_correct: boolean }[], skill: number, random: () => number = Math.random): string | null {
  const right = random() < skill
  const pool = options.filter((o) => o.is_correct === right)
  const from = pool.length > 0 ? pool : options
  return from[Math.floor(random() * from.length)]?.id ?? null
}

/** Sahte grupları oyuna sokar ve cevaplatır. Gerçek telefonların uçlarını kullanır; kararlar sunucudadır. */
export function useBots(state: HostState | undefined, names: readonly string[]): void {
  const [bots, setBots] = useState<readonly Bot[]>([])
  const joining = useRef(false)
  const latest = useRef(state)
  useEffect(() => {
    latest.current = state
  })

  const pin = state?.game.pin
  useEffect(() => {
    if (pin === undefined || joining.current) return
    joining.current = true
    void Promise.allSettled(names.map((name) => joinBot(pin, name))).then((all) => {
      setBots(all.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
    })
  }, [pin, names])

  const sqId = state?.question?.sq_id
  const answering = state?.session?.status === 'answering'
  // Duraklatıp sürdürünce yeniden kurulur; o ana dek cevap vermiş grup atlanır.
  useEffect(() => {
    if (!answering || sqId === undefined) return undefined
    const timers = bots.map((bot, i) =>
      setTimeout(
        () => {
          const now = latest.current
          if (now?.question?.sq_id !== sqId || now.teams.find((t) => t.id === bot.teamId)?.answer != null) return
          const option = pickOption(now.question.options, BOT_SKILL[i % BOT_SKILL.length] ?? 0.5)
          if (option !== null) answerBot(bot.token, sqId, option).catch(() => undefined)
        },
        MIN_DELAY_MS + Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS),
      ),
    )
    return () => {
      timers.forEach(clearTimeout)
    }
  }, [answering, sqId, bots])

  useEffect(() => {
    const id = setInterval(() => {
      for (const bot of bots) pingBot(bot.token).catch(() => undefined)
    }, PING_MS)
    return () => {
      clearInterval(id)
    }
  }, [bots])
}
