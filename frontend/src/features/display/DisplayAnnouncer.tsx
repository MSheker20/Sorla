import { correctIdsOf } from '@/lib/correctOptions'
import { isCeremonyView } from '@/lib/ceremony'
import { plainText } from '@/lib/richText'
import { formatDecimal } from '@/lib/decimal'
import { useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'

import type { CeremonyView, DisplayState } from '@/api/types'
import { LiveAnnouncer } from '@/components/LiveAnnouncer'
import { useCountdown } from '@/hooks/useLiveState'
import { currentLanguage } from '@/i18n'
import { trackTimerAnnouncement } from '@/lib/announce'
import { currentMatch, isFinalMatch } from '@/lib/versus'

import { ceilSeconds, sortByRank, stageOf } from './derive'

/** Süre sayacı bu aralıkla okunur; yalnız eşik geçişi için, ekranda gösterim `TimerRing`'dedir. */
const TICK_MS = 250

interface Memory {
  /** `durum|sq_id|final görünümü`: değişince durum duyurusu çıkar. İlk çizimde null (açılışta sessiz). */
  key: string | null
  status: string | null
  seconds: number | null
  /** "Süre doldu" söylenen soru: ardından gelen "kilitlendi" tekrar söylenmez. */
  timeUpFor: string | null
  /** Bu soru/tur için söylenmiş süre eşikleri (yeniden çekim zıplamasında aynı eşik tekrar okunmaz). */
  spoken: readonly number[]
  message: ReactNode
  nonce: number
}

const INITIAL: Memory = { key: null, status: null, seconds: null, timeUpFor: null, spoken: [], message: '', nonce: 0 }

/** Çeviri metnine yerleştirilen yer tutucu: içerik metni sonradan `lang`'lı öğeyle konur. */
const CONTENT_MARK = '\uE000'

/** İçerik metni arayüzden farklı dildeyse `lang`'lı öğeyle sarılır (ekran okuyucu doğru sesi seçsin). */
function withContent(message: string, text: string, contentLang: string, uiLang: string): ReactNode {
  if (contentLang === '' || contentLang === uiLang) return message.replace(CONTENT_MARK, () => text)
  const at = message.indexOf(CONTENT_MARK)
  if (at < 0) return message
  return (
    <>
      {message.slice(0, at)}
      <span lang={contentLang}>{text}</span>
      {message.slice(at + CONTENT_MARK.length)}
    </>
  )
}

/** Büyük final adımı; perde ve yarışta sıra söylenmez (sunucu da göndermez). */
function ceremonyMessage(t: TFunction<'display'>, view: CeremonyView, state: DisplayState): string {
  if (view === 'curtain') return t('ceremony.curtain')
  if (view === 'race') return t('ceremony.race')
  const place = view === 'third' ? 3 : view === 'second' ? 2 : 1
  const names = sortByRank(state.teams).filter((team) => team.rank === place).map((team) => team.name.text).join(', ')
  return t('ceremony.place', { place, names })
}

/** Ekrandaki özet bulgusu: ödülün adı ve kime/neye ait olduğu. */
function findingMessage(t: TFunction<'display'>, uiLang: string, state: DisplayState): ReactNode {
  const view = state.final_view
  const f = state.summary
  if (isCeremonyView(view)) return ceremonyMessage(t, view, state)
  if (view === undefined || view === 'podium' || f === undefined) return ''
  const title = t(`final.${view}.title`)
  if (f.question !== undefined) {
    const detail = t('final.hardest.detail', { count: f.question.correct, total: f.question.teams })
    return withContent(`${title}: ${CONTENT_MARK} ${detail}`, plainText(f.question.text.text), f.question.text.locale, uiLang)
  }
  return `${title}: ${(f.teams ?? []).map((team) => team.name.text).join(', ')}`
}

/** "O mu bu mu" duyuruları; null ise sorunun genel duyurusu geçerlidir. */
function versusMessage(t: TFunction<'display'>, state: DisplayState, prevSq: string | undefined, spokenLock: boolean): string | null {
  const versus = state.question?.versus
  const match = versus === undefined ? undefined : currentMatch(versus)
  if (versus === undefined || match === undefined) return null
  const name = (id: string | null): string => versus.entries.find((e) => e.id === id)?.text.text ?? ''
  switch (state.session?.status ?? '') {
    case 'question_shown':
      return prevSq === state.question?.sq_id ? t('announce.match', { a: name(match.entry_a_id), b: name(match.entry_b_id) }) : null
    case 'locked':
      return spokenLock ? '' : t('announce.votes_locked')
    case 'revealed': {
      if (match.winner_entry_id === null) return t('versus.tie')
      const winner = name(match.winner_entry_id)
      return isFinalMatch(match, versus.matches) ? t('announce.champion', { name: winner }) : t('announce.match_winner', { name: winner })
    }
    default:
      return null
  }
}

/** Durum geçişi için duyuru metni; duyurulmayacak geçişte boş. */
function statusMessage(
  t: TFunction<'display'>,
  uiLang: string,
  state: DisplayState,
  prev: Memory,
  seconds: number | null,
  sqId: string,
): ReactNode {
  const session = state.session
  const status = session?.status ?? ''
  const question = state.question
  const vote = versusMessage(t, state, prev.key?.split('|')[1], prev.timeUpFor === sqId)
  if (vote !== null) return vote
  switch (status) {
    case 'question_shown':
      if (question === undefined) return ''
      return withContent(
        t('announce.question', { ordinal: question.ordinal, total: question.total, text: CONTENT_MARK }),
        plainText(question.text.text),
        question.text.locale,
        uiLang,
      )
    case 'answering':
      if (seconds === null) return t('announce.started_plain')
      return t(prev.status === 'paused' ? 'announce.resumed' : 'announce.started', { count: seconds })
    case 'paused':
      return t('state.paused')
    case 'locked':
      return prev.timeUpFor === sqId ? '' : t('announce.locked')
    case 'revealed': {
      if (question?.correct_value !== undefined) return t('announce.revealed_value', { value: formatDecimal(question.correct_value, uiLang) })
      const ids = correctIdsOf(question)
      const labels = question?.options.filter((option) => ids.includes(option.id)).map((option) => option.label) ?? []
      return labels.length === 0 ? t('announce.revealed_plain') : t('announce.revealed', { label: labels.join(', ') })
    }
    case 'scoreboard':
      return t(state.session?.scores_closed === true ? 'closed.title' : 'board.scoreboard')
    case 'stage_results':
      if (state.session?.scores_closed === true) return t('closed.title')
      return state.champion !== undefined ? t('announce.champion', { name: state.champion.text.text }) : t(stageOf(state)?.stageCount === 1 ? 'board.results' : 'board.stage_results')
    case 'finished':
      if (state.summary !== undefined || isCeremonyView(state.final_view)) return findingMessage(t, uiLang, state)
      if (state.champion !== undefined) return t('announce.champion', { name: state.champion.text.text })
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
  const { t, i18n } = useTranslation('display')
  const session = state.session
  const status = session?.status ?? null
  const sqId = state.question?.sq_id ?? ''
  const ticking = useCountdown(status === 'answering' ? (session?.remaining_ms ?? null) : null, receivedAt, TICK_MS)
  const seconds = ticking === null ? null : ceilSeconds(ticking)
  // Beraberlik karara bağlanınca durum değişmez, kazanan değişir.
  const versus = state.question?.versus
  const winner = versus === undefined ? null : currentMatch(versus)?.winner_entry_id
  const key = `${status ?? ''}|${sqId}|${state.final_view ?? ''}|${winner ?? ''}`

  const [memory, setMemory] = useState<Memory>(INITIAL)

  // Render sırasında türetilen durum (useEffect + setState yerine): geçişi bir kez yakalar.
  let next: Memory | null = null
  if (memory.key === null) {
    next = { ...memory, key, status, seconds }
  } else if (key !== memory.key) {
    const message = statusMessage(t, currentLanguage(i18n), state, memory, seconds, sqId)
    // Süre yeniden açıldığında (duraklatmadan devam hariç) önceki tur eşikleri ve "süre doldu" bayrağı geçersizdir.
    const reopened = status === 'answering' && memory.status !== 'paused'
    next = {
      ...memory,
      key,
      status,
      seconds,
      timeUpFor: reopened || memory.timeUpFor !== sqId ? null : memory.timeUpFor,
      spoken: reopened || memory.key.split('|')[1] !== sqId ? [] : memory.spoken,
      message: message === '' ? memory.message : message,
      nonce: message === '' ? memory.nonce : memory.nonce + 1,
    }
  } else if (seconds !== memory.seconds) {
    const tracked = trackTimerAnnouncement(memory.spoken, memory.seconds, seconds)
    const timer = tracked.announcement
    next = { ...memory, seconds, spoken: tracked.spoken }
    if (timer !== null) {
      next.message = timer.kind === 'time_up' ? t('state.time_up') : t('timer.remaining', { count: timer.seconds })
      next.nonce = memory.nonce + 1
      if (timer.kind === 'time_up') next.timeUpFor = sqId
    }
  }
  if (next !== null) setMemory(next)

  return <LiveAnnouncer message={(next ?? memory).message} nonce={(next ?? memory).nonce} />
}
