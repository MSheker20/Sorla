import { apiRequest } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type {
  AdminLoginResponse,
  AdminTokenResponse,
  AdminUser,
  Competition,
  CompetitionInput,
  CompetitionPage,
  CompetitionPatchInput,
  CompetitionStatus,
  ReadinessReport,
} from '@/api/types'

/** Stüdyo sorgu anahtarları (CODING_RULES 7.3). */
export const studioKeys = {
  me: () => ['studio', 'me'] as const,
  competitions: () => ['studio', 'competitions'] as const,
  competitionLists: () => ['studio', 'competitions', 'list'] as const,
  competitionList: (status: string) => ['studio', 'competitions', 'list', status] as const,
  competition: (id: string) => ['studio', 'competitions', 'detail', id] as const,
  readiness: (id: string) => ['studio', 'competitions', 'readiness', id] as const,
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
