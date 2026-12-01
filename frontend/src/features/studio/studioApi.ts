import type { QueryClient } from '@tanstack/react-query'

import { apiDownload, apiRequest, apiUpload, saveBlob } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type {
  AdminLoginResponse,
  AdminTokenResponse,
  AdminUser,
  Competition,
  CompetitionInput,
  CompetitionPage,
  CompetitionPatchInput,
  CompetitionResults,
  CompetitionStatus,
  DisplayKeyCreated,
  DisplayKeyInfo,
  HostSessionInfo,
  ImportReport,
  MediaAsset,
  MediaKind,
  MediaPage,
  Question,
  QuestionInput,
  ReadinessReport,
  SessionSummary,
  Stage,
  StageInput,
  StagePatchInput,
  StageTeam,
  StageTeamWithdrawn,
  StudioTheme,
  Team,
  TeamDevice,
  TeamInput,
  TeamPatchInput,
  ThemeInput,
} from '@/api/types'

/** Stüdyo sorgu anahtarları (CODING_RULES 7.3). */
export const studioKeys = {
  me: () => ['studio', 'me'] as const,
  competitions: () => ['studio', 'competitions'] as const,
  competitionLists: () => ['studio', 'competitions', 'list'] as const,
  competitionList: (status: string) => ['studio', 'competitions', 'list', status] as const,
  competition: (id: string) => ['studio', 'competitions', 'detail', id] as const,
  readiness: (id: string) => ['studio', 'competitions', 'readiness', id] as const,
  stages: (competitionId: string) => ['studio', 'stages', competitionId] as const,
  scoringRules: () => ['studio', 'scoring-rules'] as const,
  teams: (competitionId: string) => ['studio', 'teams', competitionId] as const,
  stageTeams: (stageId: string) => ['studio', 'stage-teams', stageId] as const,
  questions: (stageId: string) => ['studio', 'questions', stageId] as const,
  results: (competitionId: string) => ['studio', 'results', competitionId] as const,
  admins: () => ['studio', 'admins'] as const,
  sessions: (competitionId: string) => ['studio', 'sessions', competitionId] as const,
  displayKeys: (competitionId: string) => ['studio', 'display-keys', competitionId] as const,
  hostSessions: (competitionId: string) => ['studio', 'host-sessions', competitionId] as const,
  devices: (teamId: string) => ['studio', 'devices', teamId] as const,
  media: () => ['studio', 'media'] as const,
  mediaList: (kind: MediaKind | '') => ['studio', 'media', 'list', kind] as const,
  themes: () => ['studio', 'themes'] as const,
}

// ---- Kimlik (PC §8.2) ----

/** E-posta + şifre ile girer; JWT yalnız oturum deposuna yazılır, hiçbir yere loglanmaz. */
export async function adminLogin(email: string, password: string): Promise<AdminUser> {
  const res = await apiRequest<AdminLoginResponse>('/auth/login', { method: 'POST', body: { email, password } })
  setSession('admin', res.token)
  return res.user
}

export function adminLogout(): void {
  clearSession('admin')
}

export function getMe(signal?: AbortSignal): Promise<AdminUser> {
  const opts: Parameters<typeof apiRequest>[1] = { auth: 'admin' }
  if (signal) opts.signal = signal
  return apiRequest<AdminUser>('/me', opts)
}

/** Şifre değişince sunucu `tv`'yi artırır: eski token ölür, dönen yenisi saklanır. */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const res = await apiRequest<AdminTokenResponse>('/me/password', {
    method: 'PUT',
    auth: 'admin',
    body: { current_password: currentPassword, new_password: newPassword },
  })
  setSession('admin', res.token)
}

/** Tüm oturumları iptal eder; bu cihaz dönen yeni token ile açık kalır. */
export async function revokeAllSessions(): Promise<void> {
  const res = await apiRequest<AdminTokenResponse>('/me/sessions/revoke-all', { method: 'POST', auth: 'admin' })
  setSession('admin', res.token)
}

// ---- Yarışma (PC §8.3) ----

export function listCompetitions(opts: { status?: string; cursor?: string | null; limit?: number }): Promise<CompetitionPage> {
  const query: Record<string, string | number | undefined> = { limit: opts.limit ?? 20 }
  if (opts.status !== undefined && opts.status !== '') query.status = opts.status
  if (opts.cursor !== undefined && opts.cursor !== null) query.cursor = opts.cursor
  return apiRequest<CompetitionPage>('/competitions', { auth: 'admin', query })
}

export function getCompetition(id: string): Promise<Competition> {
  return apiRequest<Competition>(`/competitions/${encodeURIComponent(id)}`, { auth: 'admin' })
}

export function createCompetition(input: CompetitionInput): Promise<Competition> {
  return apiRequest<Competition>('/competitions', { method: 'POST', auth: 'admin', body: input })
}

export function patchCompetition(id: string, patch: CompetitionPatchInput): Promise<Competition> {
  return apiRequest<Competition>(`/competitions/${encodeURIComponent(id)}`, { method: 'PATCH', auth: 'admin', body: patch })
}

export function deleteCompetition(id: string, confirmTitle: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/competitions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    auth: 'admin',
    body: { confirm_title: confirmTitle },
  })
}

export function getReadiness(id: string): Promise<ReadinessReport> {
  return apiRequest<ReadinessReport>(`/competitions/${encodeURIComponent(id)}/readiness`, { auth: 'admin' })
}

export type LifecycleAction = 'ready' | 'draft' | 'finish' | 'archive' | 'unarchive'

export function runLifecycle(id: string, action: LifecycleAction): Promise<Competition> {
  return apiRequest<Competition>(`/competitions/${encodeURIComponent(id)}/${action}`, { method: 'POST', auth: 'admin' })
}

export function cloneCompetition(id: string): Promise<Competition> {
  return apiRequest<Competition>(`/competitions/${encodeURIComponent(id)}/clone`, { method: 'POST', auth: 'admin' })
}

export function abortSession(id: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/competitions/${encodeURIComponent(id)}/sessions/current/abort`, {
    method: 'POST',
    auth: 'admin',
    body: { confirm: 'ABORT' },
  })
}

/** PIN yalnız gönderilir; yanıtta `{host_pin_set: true}` dışında PIN dönmez ve saklanmaz. */
export function setHostPin(id: string, pin: string): Promise<{ host_pin_set: boolean }> {
  return apiRequest<{ host_pin_set: boolean }>(`/competitions/${encodeURIComponent(id)}/host-pin`, {
    method: 'PUT',
    auth: 'admin',
    body: { pin },
  })
}

export function clearHostPin(id: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/competitions/${encodeURIComponent(id)}/host-pin`, {
    method: 'DELETE',
    auth: 'admin',
  })
}

// ---- Durum → geçerli yaşam döngüsü eylemleri (PC §3.3 tablosu) ----

/** Verilen durumda sunucunun kabul edeceği eylemler. `live`'da finish kabul edilir (açık oturum yoksa). */
export function lifecycleActionsFor(status: CompetitionStatus): LifecycleAction[] {
  switch (status) {
    case 'draft':
      return ['ready']
    case 'ready':
      return ['draft']
    case 'live':
      return ['finish']
    case 'finished':
      return ['archive']
    case 'archived':
      return ['unarchive']
    default: {
      const never: never = status
      return never
    }
  }
}

// ---- Etap (PC §8.4) ----

const enc = encodeURIComponent

export function listStages(competitionId: string): Promise<Stage[]> {
  return apiRequest<Stage[]>(`/competitions/${enc(competitionId)}/stages`, { auth: 'admin' })
}

export function createStage(competitionId: string, input: StageInput): Promise<Stage> {
  return apiRequest<Stage>(`/competitions/${enc(competitionId)}/stages`, { method: 'POST', auth: 'admin', body: input })
}

export function patchStage(id: string, patch: StagePatchInput): Promise<Stage> {
  return apiRequest<Stage>(`/stages/${enc(id)}`, { method: 'PATCH', auth: 'admin', body: patch })
}

export function deleteStage(id: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/stages/${enc(id)}`, { method: 'DELETE', auth: 'admin' })
}

export function reorderStages(competitionId: string, stageIds: string[]): Promise<Stage[]> {
  return apiRequest<Stage[]>(`/competitions/${enc(competitionId)}/stages/order`, {
    method: 'PUT',
    auth: 'admin',
    body: { stage_ids: stageIds },
  })
}

export function getScoringRules(): Promise<string[]> {
  return apiRequest<string[]>('/scoring-rules', { auth: 'admin' })
}

// ---- Grup (PC §8.4). `join_code` yalnız ekranda gösterilir; loglanmaz. ----

export function listTeams(competitionId: string): Promise<Team[]> {
  return apiRequest<Team[]>(`/competitions/${enc(competitionId)}/teams`, { auth: 'admin' })
}

export function createTeam(competitionId: string, input: TeamInput): Promise<Team> {
  return apiRequest<Team>(`/competitions/${enc(competitionId)}/teams`, { method: 'POST', auth: 'admin', body: input })
}

export function patchTeam(id: string, patch: TeamPatchInput): Promise<Team> {
  return apiRequest<Team>(`/teams/${enc(id)}`, { method: 'PATCH', auth: 'admin', body: patch })
}

export function deleteTeam(id: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/teams/${enc(id)}`, { method: 'DELETE', auth: 'admin' })
}

export function rotateTeamCode(id: string): Promise<{ join_code: string }> {
  return apiRequest<{ join_code: string }>(`/teams/${enc(id)}/rotate-code`, { method: 'POST', auth: 'admin' })
}

export function listStageTeams(stageId: string): Promise<StageTeam[]> {
  return apiRequest<StageTeam[]>(`/stages/${enc(stageId)}/teams`, { auth: 'admin' })
}

export function setStageTeams(stageId: string, teamIds: string[]): Promise<StageTeam[]> {
  return apiRequest<StageTeam[]>(`/stages/${enc(stageId)}/teams`, { method: 'PUT', auth: 'admin', body: { team_ids: teamIds } })
}

export function withdrawTeam(stageId: string, teamId: string, reason: string): Promise<StageTeamWithdrawn> {
  return apiRequest<StageTeamWithdrawn>(`/stages/${enc(stageId)}/teams/${enc(teamId)}/withdraw`, {
    method: 'POST',
    auth: 'admin',
    body: { reason },
  })
}

// ---- Soru (PC §8.5) ----

export function listQuestions(stageId: string): Promise<Question[]> {
  return apiRequest<Question[]>(`/stages/${enc(stageId)}/questions`, { auth: 'admin' })
}

export function createQuestion(stageId: string, input: QuestionInput): Promise<Question> {
  return apiRequest<Question>(`/stages/${enc(stageId)}/questions`, { method: 'POST', auth: 'admin', body: input })
}

export function updateQuestion(id: string, input: QuestionInput): Promise<Question> {
  return apiRequest<Question>(`/questions/${enc(id)}`, { method: 'PUT', auth: 'admin', body: input })
}

export function deleteQuestion(id: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/questions/${enc(id)}`, { method: 'DELETE', auth: 'admin' })
}

export function reorderQuestions(stageId: string, questionIds: string[]): Promise<Question[]> {
  return apiRequest<Question[]>(`/stages/${enc(stageId)}/questions/order`, {
    method: 'PUT',
    auth: 'admin',
    body: { question_ids: questionIds },
  })
}

/** `targetStageId` verilirse kopya o etabın sonuna eklenir (aynı yarışma); yoksa kendi etabına. */
export function duplicateQuestion(id: string, targetStageId?: string): Promise<Question> {
  return apiRequest<Question>(`/questions/${enc(id)}/duplicate`, {
    method: 'POST',
    auth: 'admin',
    body: targetStageId !== undefined ? { target_stage_id: targetStageId } : {},
  })
}

/**
 * İçerik değişince (etap/grup/soru) ilgili sorguları tazeler: hazırlık raporu ve yarışma (içerik
 * değişince `ready` taslağa düşebilir) ile listelerdeki sayılar da etkilenir.
 */
export async function invalidateContent(qc: QueryClient, competitionId: string, keys: readonly (readonly unknown[])[]): Promise<void> {
  await Promise.all([
    ...keys.map((queryKey) => qc.invalidateQueries({ queryKey })),
    qc.invalidateQueries({ queryKey: studioKeys.competition(competitionId) }),
    qc.invalidateQueries({ queryKey: studioKeys.readiness(competitionId) }),
    qc.invalidateQueries({ queryKey: studioKeys.competitionLists() }),
  ])
}

// ---- Soru CSV içe aktarma (PC §8.5) ----

/** Dosya yalnız bu çağrıda okunur/gönderilir; içeriği hiçbir yere yazılmaz. 422 `import_invalid` ApiError.details taşır. */
export function importQuestions(stageId: string, file: File, mode: 'preview' | 'commit'): Promise<ImportReport> {
  const form = new FormData()
  form.append('file', file, file.name)
  return apiUpload<ImportReport>(`/stages/${enc(stageId)}/questions/import`, form, { auth: 'admin', query: { mode } })
}

// ---- Sonuçlar ve indirmeler (PC §8.12) ----

export function getResults(competitionId: string): Promise<CompetitionResults> {
  return apiRequest<CompetitionResults>(`/competitions/${enc(competitionId)}/results`, { auth: 'admin' })
}

/** Kimlikli indirme: fetch → blob → geçici adres. Dosya adı sunucu başlığından, yoksa `fallback`. */
export async function downloadFile(path: string, fallback: string): Promise<void> {
  const { blob, filename } = await apiDownload(path, { auth: 'admin' })
  saveBlob(blob, filename ?? fallback)
}

export const downloadImportTemplate = (): Promise<void> => downloadFile('/questions/import-template.csv', 'sorla-question-template.csv')
export const downloadResultsCsv = (competitionId: string): Promise<void> =>
  downloadFile(`/competitions/${enc(competitionId)}/results.csv`, 'sorla-results.csv')
export const downloadExportJson = (competitionId: string): Promise<void> =>
  downloadFile(`/competitions/${enc(competitionId)}/export.json`, 'sorla-export.json')
export const downloadAnswersCsv = (sessionId: string): Promise<void> => downloadFile(`/sessions/${enc(sessionId)}/answers.csv`, 'sorla-answers.csv')
export const downloadScoreEventsCsv = (sessionId: string): Promise<void> =>
  downloadFile(`/sessions/${enc(sessionId)}/score-events.csv`, 'sorla-score-events.csv')

// ---- Yönetici hesapları (PC §8.2) ----

export function listAdminUsers(): Promise<AdminUser[]> {
  return apiRequest<AdminUser[]>('/admin/users', { auth: 'admin' })
}

/** Parola yalnız bu istekte gönderilir; saklanmaz, loglanmaz. */
export function createAdminUser(input: { name: string; email: string; password: string }): Promise<AdminUser> {
  return apiRequest<AdminUser>('/admin/users', { method: 'POST', auth: 'admin', body: input })
}

export function deleteAdminUser(id: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/admin/users/${enc(id)}`, { method: 'DELETE', auth: 'admin' })
}

// ---- Oturumlar, erişim, cihazlar (PC §8.3, §8.4, §8.8) ----

export function listSessions(competitionId: string): Promise<SessionSummary[]> {
  return apiRequest<SessionSummary[]>(`/competitions/${enc(competitionId)}/sessions`, { auth: 'admin' })
}

export function listDisplayKeys(competitionId: string): Promise<DisplayKeyInfo[]> {
  return apiRequest<DisplayKeyInfo[]>(`/competitions/${enc(competitionId)}/display-keys`, { auth: 'admin' })
}

/** Ham anahtar ve adres yalnız bu yanıtta döner; çağıran bellekte tutar, hiçbir yere yazmaz. */
export function createDisplayKey(competitionId: string, label: string): Promise<DisplayKeyCreated> {
  return apiRequest<DisplayKeyCreated>(`/competitions/${enc(competitionId)}/display-keys`, {
    method: 'POST',
    auth: 'admin',
    body: { label },
  })
}

export function revokeDisplayKey(competitionId: string, keyId: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/competitions/${enc(competitionId)}/display-keys/${enc(keyId)}`, {
    method: 'DELETE',
    auth: 'admin',
  })
}

export function listHostSessions(competitionId: string): Promise<HostSessionInfo[]> {
  return apiRequest<HostSessionInfo[]>(`/competitions/${enc(competitionId)}/host-sessions`, { auth: 'admin' })
}

export function revokeHostSession(competitionId: string, hostSessionId: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/competitions/${enc(competitionId)}/host-sessions/${enc(hostSessionId)}`, {
    method: 'DELETE',
    auth: 'admin',
  })
}

export function listTeamDevices(teamId: string): Promise<TeamDevice[]> {
  return apiRequest<TeamDevice[]>(`/teams/${enc(teamId)}/devices`, { auth: 'admin' })
}

export function revokeTeamDevice(teamId: string, deviceId: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/teams/${enc(teamId)}/devices/${enc(deviceId)}`, { method: 'DELETE', auth: 'admin' })
}

// ---- Medya kütüphanesi (PC §8.6) ----

export const MEDIA_PAGE_SIZE = 24

export function listMedia(opts: { kind?: MediaKind | ''; cursor?: string | null; limit?: number }): Promise<MediaPage> {
  const query: Record<string, string | number | undefined> = { limit: opts.limit ?? MEDIA_PAGE_SIZE }
  if (opts.kind !== undefined && opts.kind !== '') query.kind = opts.kind
  if (opts.cursor !== undefined && opts.cursor !== null) query.cursor = opts.cursor
  return apiRequest<MediaPage>('/media', { auth: 'admin', query })
}

/** Dosya yalnız bu çağrıda gönderilir; tür sunucuda bayt imzasından belirlenir. */
export function uploadMedia(file: File, label: string): Promise<MediaAsset> {
  const form = new FormData()
  form.append('file', file, file.name)
  if (label.trim() !== '') form.append('label', label.trim())
  return apiUpload<MediaAsset>('/media', form, { auth: 'admin' })
}

export function patchMediaLabel(id: string, label: string): Promise<MediaAsset> {
  return apiRequest<MediaAsset>(`/media/${enc(id)}`, { method: 'PATCH', auth: 'admin', body: { label: label.trim() === '' ? null : label.trim() } })
}

export function deleteMedia(id: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/media/${enc(id)}`, { method: 'DELETE', auth: 'admin' })
}

// ---- Tema (PC §8.7) ----

export function listThemes(): Promise<StudioTheme[]> {
  return apiRequest<StudioTheme[]>('/themes', { auth: 'admin' })
}

export function createTheme(input: ThemeInput): Promise<StudioTheme> {
  return apiRequest<StudioTheme>('/themes', { method: 'POST', auth: 'admin', body: input })
}

export function patchTheme(id: string, input: ThemeInput): Promise<StudioTheme> {
  return apiRequest<StudioTheme>(`/themes/${enc(id)}`, { method: 'PATCH', auth: 'admin', body: input })
}

export function deleteTheme(id: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`/themes/${enc(id)}`, { method: 'DELETE', auth: 'admin' })
}
