import { apiRequest, choiceBody, newRequestId, type AnswerChoice } from '@/api/client'
import { setSession } from '@/api/session'
import type {
  DisplaySessionInfo,
  DisplayTicket,
  HostAnswer,
  HostAnswerResponse,
  HostDeviceInfo,
  HostGameOverview,
  HostPairResponse,
  PairingTicket,
  StageTeam,
  TeamDevice,
} from '@/api/types'

const enc = encodeURIComponent

/** Host cevap düzeltmesi (override; PC §4.7, §8.9). `revealed` öncesi, neden zorunlu. */
export function hostOverrideAnswer(
  sessionId: string,
  input: { sqId: string; teamId: string; optionId: AnswerChoice; reason: string },
  requestId: string = newRequestId(),
): Promise<HostAnswerResponse> {
  return apiRequest<HostAnswerResponse>(`/host/game/${enc(sessionId)}/answers/${enc(input.teamId)}`, {
    method: 'PUT',
    auth: 'host',
    body: { sq_id: input.sqId, ...choiceBody(input.optionId), reason: input.reason, request_id: requestId },
  })
}

/** "O mu bu mu": host'un grup adına oyu (PC §8.9). Oy kesindir; düzeltme ve silme yoktur. */
export async function hostSubmitVote(sessionId: string, input: { matchId: string; teamId: string; entryId: string }, requestId: string): Promise<HostAnswer> {
  const v = await apiRequest<{ entry_id: string; source: string; accepted_at: string }>(`/host/game/${enc(sessionId)}/votes`, {
    method: 'POST',
    auth: 'host',
    body: { match_id: input.matchId, team_id: input.teamId, entry_id: input.entryId, request_id: requestId },
  })
  return { option_id: v.entry_id, source: v.source, accepted_at: v.accepted_at, response_ms: null }
}

/** GET /host/game: oyun başlığı, etaplar, gruplar (PC §8.9). */
export function getHostGame(signal?: AbortSignal): Promise<HostGameOverview> {
  return apiRequest<HostGameOverview>('/host/game', signal ? { auth: 'host', signal } : { auth: 'host' })
}

/** Telefon eşleştirme (PC §8.8): bileti host token'ına çevirir ve oturuma yazar. Bilet yalnız gövdede gider. */
export async function hostPair(ticket: string, label: string): Promise<HostPairResponse> {
  const res = await apiRequest<HostPairResponse>('/host/pair', { method: 'POST', body: { ticket, label } })
  setSession('host', res.host_token, res.game_id)
  return res
}

/** Admin oturumu olan cihazda "Stüdyodan devam et": oyun için yeni host oturumu açar (PC §3.15). */
export async function hostContinueFromAdmin(gameId: string): Promise<void> {
  const res = await apiRequest<{ host_token: string }>(`/games/${enc(gameId)}/host-sessions`, {
    method: 'POST',
    auth: 'admin',
    body: {},
  })
  setSession('host', res.host_token, gameId)
}

export function createPairingTicket(): Promise<PairingTicket> {
  return apiRequest<PairingTicket>('/host/pairing-tickets', { method: 'POST', auth: 'host', body: {} })
}

export function createDisplayTicket(label?: string): Promise<DisplayTicket> {
  return apiRequest<DisplayTicket>('/host/display-tickets', {
    method: 'POST',
    auth: 'host',
    body: label !== undefined && label !== '' ? { label } : {},
  })
}

export function listHostSessions(): Promise<HostDeviceInfo[]> {
  return apiRequest<HostDeviceInfo[]>('/host/sessions', { auth: 'host' })
}

export function revokeHostSession(id: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/host/sessions/${enc(id)}`, { method: 'DELETE', auth: 'host' })
}

export function listDisplaySessions(): Promise<DisplaySessionInfo[]> {
  return apiRequest<DisplaySessionInfo[]>('/host/display-sessions', { auth: 'host' })
}

export function revokeDisplaySession(id: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/host/display-sessions/${enc(id)}`, { method: 'DELETE', auth: 'host' })
}

/** Grubu oyundan çıkarır (açık giriş lobisi; PC §8.4). */
export function hostRemoveTeam(teamId: string): Promise<{ deleted: boolean }> {
  return apiRequest<{ deleted: boolean }>(`/host/game/teams/${enc(teamId)}`, { method: 'DELETE', auth: 'host' })
}

/** Açık girişte seçilen grupları tek seferde çıkarır. */
export function hostRemoveTeams(teamIds: readonly string[]): Promise<{ removed: number }> {
  return apiRequest<{ removed: number }>('/host/game/teams/remove', { method: 'POST', auth: 'host', body: { team_ids: teamIds } })
}

/** Açık girişte yeni grup katılımını kapatır ya da açar. */
export function hostSetJoinClosed(closed: boolean): Promise<{ closed: boolean }> {
  return apiRequest<{ closed: boolean }>('/host/game/join', { method: 'PUT', auth: 'host', body: { closed } })
}

/** Oyunu bitirir; `results` doğruysa ekranda son sıralama kalır. */
export function hostFinishGame(results: boolean): Promise<unknown> {
  return apiRequest<unknown>('/host/game/finish', { method: 'POST', auth: 'host', body: { results } })
}

/** Başka telefondan dönüş isteğini onaylar ya da reddeder. */
export function hostDecideRejoin(id: string, approve: boolean): Promise<unknown> {
  return apiRequest<unknown>(`/host/game/rejoins/${enc(id)}`, { method: 'POST', auth: 'host', body: { approve } })
}

export function getStageTeams(stageId: string, signal?: AbortSignal): Promise<StageTeam[]> {
  return apiRequest<StageTeam[]>(`/host/game/stages/${enc(stageId)}/teams`, signal ? { auth: 'host', signal } : { auth: 'host' })
}

export function getTeamDevices(teamId: string, signal?: AbortSignal): Promise<TeamDevice[]> {
  return apiRequest<TeamDevice[]>(`/host/game/teams/${enc(teamId)}/devices`, signal ? { auth: 'host', signal } : { auth: 'host' })
}

/** Cihazın belirtecini iptal eder; telefon katılım ekranına döner, kodla yeniden girebilir. */
export function revokeTeamDevice(teamId: string, deviceId: string): Promise<unknown> {
  return apiRequest<unknown>(`/host/game/teams/${enc(teamId)}/devices/${enc(deviceId)}`, { method: 'DELETE', auth: 'host' })
}

/** Etap gruplarını yazar: `pending` etapta tam değiştirme, açık oturumda yalnız ekleme (PC §8.4). */
export function putStageTeams(stageId: string, teamIds: string[]): Promise<StageTeam[]> {
  return apiRequest<StageTeam[]>(`/host/game/stages/${enc(stageId)}/teams`, { method: 'PUT', auth: 'host', body: { team_ids: teamIds } })
}

/** Grubu etaptan çeker; neden 1–200 karakter (PC §8.4). */
export function withdrawStageTeam(stageId: string, teamId: string, reason: string): Promise<unknown> {
  return apiRequest<unknown>(`/host/game/stages/${enc(stageId)}/teams/${enc(teamId)}/withdraw`, {
    method: 'POST',
    auth: 'host',
    body: { reason },
  })
}

/** Host sorgu anahtarları (CODING_RULES 7.3). */
export const hostKeys = {
  game: () => ['host', 'game'] as const,
  stageTeams: (stageId: string) => ['host', 'stage-teams', stageId] as const,
  devices: (teamId: string) => ['host', 'team-devices', teamId] as const,
  sessions: () => ['host', 'sessions'] as const,
  displays: () => ['host', 'display-sessions'] as const,
  scoreEvents: (sessionId: string, version: number) => ['host', 'score-events', sessionId, version] as const,
}
