import { apiRequest, choiceBody, newRequestId, type AnswerChoice } from '@/api/client'
import { clearSession, getSession, setSession } from '@/api/session'
import type { OpenGameResult, PlayJoinResponse } from '@/api/types'
import { createDisplayTicket } from '@/features/host/hostApi'

/** Sahte grubun oyundaki kimliği. */
export interface Bot {
  team_id: string
  token: string
}

/** Neyin demosu: hesabın quiz'i ya da yarışması; null = hazır demo quiz'i. */
export type DemoSource = { quiz_id: string } | { competition_id: string } | null

export interface DemoRun {
  gameId: string
  /** Yarışmanın hazır grupları; quiz demosunda boştur, gruplar PIN ile katılır. */
  bots: Bot[]
  /** Tek kullanımlık bilet `#` parçasındadır; yarışma ekranının çerçevesi açılınca tüketir. */
  displaySrc: string
}

let ending: Promise<unknown> = Promise.resolve()

/** Demo oyununu açar, host oturumunu bu sekmeye yazar. Süren silme beklenir: geç kalırsa yeni demoyu silerdi. */
export async function startDemo(lang: string, source: DemoSource): Promise<DemoRun> {
  await ending
  const res = await apiRequest<OpenGameResult & { bots: Bot[] }>('/demo', { method: 'POST', auth: 'admin', query: { lang }, ...(source === null ? {} : { body: source }) })
  setSession('host', res.host_token ?? '', res.game.id)
  const ticket = await createDisplayTicket()
  return { gameId: res.game.id, bots: res.bots, displaySrc: `/display${new URL(ticket.display_url).hash}` }
}

/**
 * Demoyu siler. Oturum düşmüşse istek gitmez: demo zaten kapanmıştır ve hesabın yeni demosu (başka sekme) silinirdi.
 * Silme ulaşmazsa sunucu 3 saatte süpürür.
 */
export function endDemo(gameId: string): void {
  if (getSession('host')?.gameId !== gameId) return
  clearSession('host')
  clearSession('display')
  ending = apiRequest('/demo', { method: 'DELETE', auth: 'admin', keepalive: true }).catch(() => undefined)
}

/** Sahte grup belirteçleri yalnız bellektedir: `play` oturumuna yazılsa bu tarayıcının gerçek grubu ezilirdi. */
export async function joinBot(pin: string, name: string): Promise<Bot> {
  const res = await apiRequest<PlayJoinResponse>('/play/join', { method: 'POST', body: { pin, team_name: name } })
  return { team_id: res.team.id, token: res.player_token }
}

export function answerBot(token: string, sqId: string, choice: AnswerChoice): Promise<unknown> {
  return apiRequest('/play/answers', { method: 'POST', token, body: { sq_id: sqId, ...choiceBody(choice), request_id: newRequestId() } })
}

export function voteBot(token: string, matchId: string, entryId: string): Promise<unknown> {
  return apiRequest('/play/vote', { method: 'POST', token, body: { match_id: matchId, entry_id: entryId, request_id: newRequestId() } })
}

export function pingBot(token: string): Promise<unknown> {
  return apiRequest('/play/ping', { method: 'POST', token })
}
