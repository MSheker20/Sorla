import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'

import type { DisplayState } from '@/api/types'
import { LiveAnnouncer } from '@/components/LiveAnnouncer'
import { useCountdown } from '@/hooks/useLiveState'
import { timerAnnouncement } from '@/lib/announce'

import { ceilSeconds, stageOf } from './derive'

/** Süre sayacı bu aralıkla okunur; yalnız eşik geçişi için, ekranda gösterim `TimerRing`'dedir. */
const TICK_MS = 250

interface Memory {
  /** `durum|sq_id`: değişince durum duyurusu çıkar. İlk çizimde null (açılışta sessiz). */
  key: string | null
  status: string | null
  seconds: number | null
  /** "Süre doldu" söylenen soru: ardından gelen "kilitlendi" tekrar söylenmez. */
  timeUpFor: string | null
  message: string
  nonce: number
}

const INITIAL: Memory = { key: null, status: null, seconds: null, timeUpFor: null, message: '', nonce: 0 }

/** Durum geçişi için duyuru metni; duyurulmayacak geçişte boş. */
function statusMessage(
  t: TFunction<'display'>,
  state: DisplayState,
  prev: Memory,
  seconds: number | null,
  sqId: string,
): string {
  const session = state.session
  const status = session?.status ?? ''
  const question = state.question
  switch (status) {
    case 'question_shown':
      if (question === undefined) return ''
      return t('announce.question', {
        ordinal: question.ordinal,
        total: question.total,
        text: question.text.text,
      })
    case 'answering':
      if (seconds === null) return t('announce.started_plain')
      return t(prev.status === 'paused' ? 'announce.resumed' : 'announce.started', { count: seconds })
    case 'paused':
      return t('state.paused')
    case 'locked':
      return prev.timeUpFor === sqId ? '' : t('announce.locked')
    case 'revealed': {
      const correct = question?.options.find((option) => option.id === question.correct_option_id)
      return correct === undefined ? t('announce.revealed_plain') : t('announce.revealed', { label: correct.label })
    }
    case 'scoreboard':
      return t('board.scoreboard')
    case 'stage_results':
      return t('board.stage_results')
    case 'finished':
      return stageOf(state)?.isLast === true ? t('podium.over') : t('board.finished')
    case 'lobby':
      return t('announce.lobby')
    case 'aborted':
      return t('aborted.title')
    default:
      return ''
  }
}

/**
 * Ekran okuyucu için aşırı konuşmayan duyurular (WCAG 4.1.3): yalnız durum geçişleri ve süre eşikleri
 * (10 / 5 sn, süre doldu). Saniye saniye değişim, grup cevap sayısı ve katılım sayısı duyurulmaz.
 * Kendi bileşeninde durur: 250 ms'lik sayaç görünümün geri kalanını yeniden çizdirmesin.
 * Bölge sürekli DOM'dadır (`LiveAnnouncer`); ilk çizimde (sayfa açılışı) sessizdir.
 */
export function DisplayAnnouncer({ state, receivedAt }: { state: DisplayState; receivedAt: number }): JSX.Element {
  const { t } = useTranslation('display')
  const session = state.session
  const status = session?.status ?? null
  const sqId = state.question?.sq_id ?? ''
  const ticking = useCountdown(status === 'answering' ? (session?.remaining_ms ?? null) : null, receivedAt, TICK_MS)
  const seconds = ticking === null ? null : ceilSeconds(ticking)
  const key = `${status ?? ''}|${sqId}`

  const [memory, setMemory] = useState<Memory>(INITIAL)

  // Render sırasında türetilen durum (useEffect + setState yerine): geçişi bir kez yakalar.
  let next: Memory | null = null
  if (memory.key === null) {
    next = { ...memory, key, status, seconds }
  } else if (key !== memory.key) {
    const message = statusMessage(t, state, memory, seconds, sqId)
    next = {
      ...memory,
      key,
      status,
      seconds,
      message: message === '' ? memory.message : message,
      nonce: message === '' ? memory.nonce : memory.nonce + 1,
    }
  } else if (seconds !== memory.seconds) {
    const timer = timerAnnouncement(memory.seconds, seconds)
    next = { ...memory, seconds }
    if (timer !== null) {
      next.message = timer.kind === 'time_up' ? t('state.time_up') : t('timer.remaining', { count: timer.seconds })
      next.nonce = memory.nonce + 1
      if (timer.kind === 'time_up') next.timeUpFor = sqId
    }
  }
  if (next !== null) setMemory(next)

  return <LiveAnnouncer message={(next ?? memory).message} nonce={(next ?? memory).nonce} />
}
