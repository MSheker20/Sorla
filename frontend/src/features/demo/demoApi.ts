import { apiRequest, newRequestId } from '@/api/client'
import { clearSession, getSession, setSession } from '@/api/session'
import type { OpenGameResult, PlayJoinResponse } from '@/api/types'
import { createDisplayTicket } from '@/features/host/hostApi'

export interface DemoRun {
  gameId: string
  /** Tek kullanımlık bilet `#` parçasındadır; yarışma ekranının çerçevesi açılınca tüketir. */
  displaySrc: string
}

let ending: Promise<unknown> = Promise.resolve()

/** Demo oyununu açar, host oturumunu bu sekmeye yazar. Süren silme beklenir: geç kalırsa yeni demoyu silerdi. */
export async function startDemo(lang: string): Promise<DemoRun> {
  await ending
  const res = await apiRequest<OpenGameResult>('/demo', { method: 'POST', auth: 'admin', query: { lang } })
  setSession('host', res.host_token ?? '', res.game.id)
  const ticket = await createDisplayTicket()
  return { gameId: res.game.id, displaySrc: `/display${new URL(ticket.display_url).hash}` }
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
export async function joinBot(pin: string, name: string): Promise<{ teamId: string; token: string }> {
  const res = await apiRequest<PlayJoinResponse>('/play/join', { method: 'POST', body: { pin, team_name: name } })
  return { teamId: res.team.id, token: res.player_token }
}

export function answerBot(token: string, sqId: string, optionId: string): Promise<unknown> {
  return apiRequest('/play/answers', { method: 'POST', token, body: { sq_id: sqId, option_id: optionId, request_id: newRequestId() } })
}

export function pingBot(token: string): Promise<unknown> {
  return apiRequest('/play/ping', { method: 'POST', token })
}
