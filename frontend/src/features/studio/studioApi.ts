import type { QueryClient } from '@tanstack/react-query'

import { apiDownload, apiRequest, apiUpload, saveBlob } from '@/api/client'
import { clearSession, isRemembered, setRemembered, setSession } from '@/api/session'
import type {
  AccountRequest,
  AccountRequestInput,
  AccountGames,
  AccountPatch,
  AdminAccount,
  AdminLoginResponse,
  AdminTokenResponse,
  AdminUser,
  FeedbackMessage,
  Game,
  GameListItem,
  GameResults,
  Capability,
  GameSummaryResponse,
  HostSessionCreated,
  HostSessionInfo,
  ImportReport,
  RestoreReport,
  MediaAsset,
  MediaKind,
  LiveGame,
  MediaPage,
  PasswordLink,
  NotificationPage,
  PlatformEvent,
  OpenGameInput,
  OpenGameResult,
  OverrideInput,
  Question,
  QuizSlide,
  RememberedDevice,
  SlideInput,
  QuestionInput,
  QuestionValues,
  Quiz,
  QuizListItem,
  QuizInput,
  QuizPage,
  QuizSharing,
  SharingInput,
  QuizPatchInput,
  ReadinessReport,
  SessionSummary,
  SiteSettings,
  SiteStatus,
  StudioTheme,
  ThemeInput,
} from '@/api/types'

export const studioKeys = {
  me: () => ['studio', 'me'] as const,
  playSession: () => ['studio', 'play-session'] as const,
  unread: () => ['studio', 'notifications', 'unread'] as const,
  notifications: () => ['studio', 'notifications', 'list'] as const,
  explore: () => ['studio', 'explore'] as const,
  quizzes: () => ['studio', 'quizzes'] as const,
  quizLists: () => ['studio', 'quizzes', 'list'] as const,
  quizList: (q: string) => ['studio', 'quizzes', 'list', q] as const,
  allQuizzes: () => ['studio', 'quizzes', 'all'] as const,
  quiz: (id: string) => ['studio', 'quizzes', 'detail', id] as const,
  readiness: (id: string) => ['studio', 'quizzes', 'readiness', id] as const,
  games: (quizId: string) => ['studio', 'games', quizId] as const,
  game: (id: string) => ['studio', 'game', id] as const,
  accountGames: () => ['studio', 'games', 'account'] as const,
  sessions: (gameId: string) => ['studio', 'sessions', gameId] as const,
  hostSessions: (gameId: string) => ['studio', 'host-sessions', gameId] as const,
  results: (gameId: string) => ['studio', 'results', gameId] as const,
  summary: (gameId: string) => ['studio', 'summary', gameId] as const,
  scoringRules: () => ['studio', 'scoring-rules'] as const,
  questions: (quizId: string) => ['studio', 'questions', quizId] as const,
  slides: (quizId: string) => ['studio', 'slides', quizId] as const,
  devices: () => ['studio', 'devices'] as const,
  media: () => ['studio', 'media'] as const,
  mediaList: (kind: MediaKind | '') => ['studio', 'media', 'list', kind] as const,
  themes: () => ['studio', 'themes'] as const,
  admin: () => ['studio', 'admin'] as const,
  adminAccounts: () => ['studio', 'admin', 'accounts'] as const,
  adminRequests: () => ['studio', 'admin', 'requests'] as const,
  adminFeedback: () => ['studio', 'admin', 'feedback'] as const,
  adminEvents: () => ['studio', 'admin', 'events'] as const,
  adminGames: () => ['studio', 'admin', 'games'] as const,
  adminStatus: () => ['studio', 'admin', 'status'] as const,
  adminSettings: () => ['studio', 'admin', 'settings'] as const,
}

// ---- Kimlik (PC §8.2) ----

/** E-posta + şifre ile girer; JWT yalnız oturum deposuna yazılır, hiçbir yere loglanmaz. `remember` cihazı hatırlatır. */
export async function adminLogin(email: string, password: string, remember: boolean): Promise<AdminUser> {
  const res = await apiRequest<AdminLoginResponse>('/auth/login', { method: 'POST', body: { email, password, ...(remember ? { remember } : {}) } })
  setRemembered(remember) // sunucu önceki hatırlamayı her girişte siler
  setSession('admin', res.token)
  return res.user
}

/** Çıkış: sekme hemen kapanır; hatırlanan cihazsa sunucudaki kaydı ve çerezi de silinir. */
export function adminLogout(): void {
  if (isRemembered()) {
    setRemembered(false)
    apiRequest('/auth/logout', { method: 'POST', keepalive: true }).catch(() => undefined)
  }
  clearSession('admin')
}

export function listDevices(signal?: AbortSignal): Promise<RememberedDevice[]> {
  return apiRequest<RememberedDevice[]>('/me/sessions', { auth: 'admin', ...(signal ? { signal } : {}) })
}

export async function revokeDevice(id: string): Promise<void> {
  await apiRequest<Record<string, never>>('/me/sessions/revoke', { method: 'POST', auth: 'admin', body: { id } })
}

export function getMe(signal?: AbortSignal): Promise<AdminUser> {
  const opts: Parameters<typeof apiRequest>[1] = { auth: 'admin' }
  if (signal) opts.signal = signal
  return apiRequest<AdminUser>('/me', opts)
}

export function listNotifications(opts: { cursor?: string | null; limit: number }): Promise<NotificationPage> {
  const query: Record<string, string | number> = { limit: opts.limit }
  if (opts.cursor != null) query.cursor = opts.cursor
  return apiRequest<NotificationPage>('/me/notifications', { auth: 'admin', query })
}

export async function readNotifications(upToId: number): Promise<void> {
  await apiRequest('/me/notifications/read', { method: 'POST', auth: 'admin', body: { up_to_id: upToId } })
}

export async function renameMe(name: string): Promise<void> {
  await apiRequest<Record<string, never>>('/me/name', { method: 'PUT', auth: 'admin', body: { name } })
}

/** Bağlantıdaki tek kullanımlık kodla şifre belirler (PC §8.2). Kimliksizdir; oturum açmaz ve kapatmaz. */
/** Oturumsuz hesap isteği. Hesabı olan ya da yinelenen adreste de başarı döner (PC §8.2). */
export async function requestAccount(input: AccountRequestInput): Promise<void> {
  await apiRequest<Record<string, never>>('/auth/account-request', { method: 'POST', body: input })
}

export async function redeemPasswordLink(token: string, password: string): Promise<void> {
  await apiRequest<Record<string, never>>('/auth/password-link', { method: 'POST', body: { token, password } })
}

// ---- Yönetim paneli (PC §8.2a); yalnız site sahibi ----

export function listAccounts(signal: AbortSignal): Promise<AdminAccount[]> {
  return apiRequest<AdminAccount[]>('/admin/accounts', { auth: 'admin', signal })
}

export function listPlatformEvents(signal: AbortSignal): Promise<PlatformEvent[]> {
  return apiRequest<PlatformEvent[]>('/admin/events', { auth: 'admin', signal })
}

export function listLiveGames(signal: AbortSignal): Promise<LiveGame[]> {
  return apiRequest<LiveGame[]>('/admin/games', { auth: 'admin', signal })
}

export function getSiteStatus(signal: AbortSignal): Promise<SiteStatus> {
  return apiRequest<SiteStatus>('/admin/status', { auth: 'admin', signal })
}

export function getSiteSettings(signal: AbortSignal): Promise<SiteSettings> {
  return apiRequest<SiteSettings>('/admin/settings', { auth: 'admin', signal })
}

export async function updateSiteSettings(body: SiteSettings): Promise<void> {
  await apiRequest<Record<string, never>>('/admin/settings', { method: 'PUT', auth: 'admin', body })
}

export function createAccount(input: { email: string; name: string }, currentPassword: string): Promise<PasswordLink> {
  return apiRequest<PasswordLink>('/admin/accounts', { method: 'POST', auth: 'admin', body: { ...input, current_password: currentPassword } })
}

export function listAccountRequests(signal: AbortSignal): Promise<AccountRequest[]> {
  return apiRequest<AccountRequest[]>('/admin/account-requests', { auth: 'admin', signal })
}

/** Yanıt `createAccount` ile aynıdır: tek kullanımlık şifre bağlantısı. */
export function approveAccountRequest(id: string, password: string): Promise<PasswordLink> {
  return apiRequest<PasswordLink>(`/admin/account-requests/${encodeURIComponent(id)}/approve`, { method: 'POST', auth: 'admin', body: { current_password: password } })
}

export async function rejectAccountRequest(id: string): Promise<void> {
  await apiRequest<Record<string, never>>(`/admin/account-requests/${encodeURIComponent(id)}/reject`, { method: 'POST', auth: 'admin' })
}

export function listFeedback(signal: AbortSignal): Promise<FeedbackMessage[]> {
  return apiRequest<FeedbackMessage[]>('/admin/feedback', { auth: 'admin', signal })
}

export async function resolveFeedback(id: string): Promise<void> {
  await apiRequest<Record<string, never>>(`/admin/feedback/${encodeURIComponent(id)}/resolve`, { method: 'POST', auth: 'admin' })
}

export async function deleteFeedback(id: string): Promise<void> {
  await apiRequest<Record<string, never>>(`/admin/feedback/${encodeURIComponent(id)}`, { method: 'DELETE', auth: 'admin' })
}

export function createPasswordLink(id: string, currentPassword: string): Promise<PasswordLink> {
  return apiRequest<PasswordLink>(`/admin/accounts/${encodeURIComponent(id)}/password-link`, { method: 'POST', auth: 'admin', body: { current_password: currentPassword } })
}

export async function updateAccount(id: string, patch: AccountPatch): Promise<void> {
  await apiRequest<Record<string, never>>(`/admin/accounts/${encodeURIComponent(id)}`, { method: 'PATCH', auth: 'admin', body: patch })
}

/** Aynı türdeki (süreli ya da kalıcı) eski istisnanın yerine geçer. */
export async function setOverride(id: string, capability: Capability, input: OverrideInput): Promise<void> {
  await apiRequest<Record<string, never>>(`/admin/accounts/${encodeURIComponent(id)}/overrides/${capability}`, { method: 'PUT', auth: 'admin', body: input })
}

export async function removeOverride(id: string, capability: Capability, kind: 'permanent' | 'temporary'): Promise<void> {
  await apiRequest<Record<string, never>>(`/admin/accounts/${encodeURIComponent(id)}/overrides/${capability}`, { method: 'DELETE', auth: 'admin', query: { kind } })
}

export async function setAccountDisabled(id: string, disabled: boolean, currentPassword: string): Promise<void> {
  await apiRequest<Record<string, never>>(`/admin/accounts/${encodeURIComponent(id)}/${disabled ? 'disable' : 'enable'}`, {
    method: 'POST',
    auth: 'admin',
    body: { current_password: currentPassword },
  })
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
export async function revokeAllSessions(currentPassword: string): Promise<void> {
  const res = await apiRequest<AdminTokenResponse>('/me/sessions/revoke-all', {
    method: 'POST',
    auth: 'admin',
    body: { current_password: currentPassword },
  })
  setSession('admin', res.token)
}

const enc = encodeURIComponent
type Empty = Record<string, never>

// ---- Quiz (PC §8.3) ----

export const QUIZ_PAGE_SIZE = 24

export function listQuizzes(opts: { q?: string; cursor?: string | null; limit?: number }): Promise<QuizPage> {
  const query: Record<string, string | number | undefined> = { limit: opts.limit ?? QUIZ_PAGE_SIZE }
  if (opts.q !== undefined && opts.q.trim() !== '') query.q = opts.q.trim()
  if (opts.cursor !== undefined && opts.cursor !== null) query.cursor = opts.cursor
  return apiRequest<QuizPage>('/quizzes', { auth: 'admin', query })
}

/** Hesabın tüm quiz'leri (seçim listeleri için); sayfa sayfa toplanır. */
export async function listAllQuizzes(): Promise<QuizListItem[]> {
  const out: QuizListItem[] = []
  let cursor: string | null = null
  do {
    const page = await listQuizzes({ cursor, limit: 100 })
    out.push(...page.items)
    cursor = page.next_cursor
  } while (cursor !== null)
  return out
}

export function getQuiz(id: string): Promise<Quiz> {
  return apiRequest<Quiz>(`/quizzes/${enc(id)}`, { auth: 'admin' })
}

export function createQuiz(input: QuizInput): Promise<Quiz> {
  return apiRequest<Quiz>('/quizzes', { method: 'POST', auth: 'admin', body: input })
}

export function patchQuiz(id: string, patch: QuizPatchInput): Promise<Quiz> {
  return apiRequest<Quiz>(`/quizzes/${enc(id)}`, { method: 'PATCH', auth: 'admin', body: patch })
}

export function deleteQuiz(id: string, confirmTitle: string): Promise<Empty> {
  return apiRequest<Empty>(`/quizzes/${enc(id)}`, { method: 'DELETE', auth: 'admin', body: { confirm_title: confirmTitle } })
}

export function setSharing(id: string, input: SharingInput): Promise<QuizSharing> {
  return apiRequest<QuizSharing>(`/quizzes/${enc(id)}/sharing`, { method: 'PUT', auth: 'admin', body: input })
}

export function getReadiness(id: string): Promise<ReadinessReport> {
  return apiRequest<ReadinessReport>(`/quizzes/${enc(id)}/readiness`, { auth: 'admin' })
}

// ---- Oyun (PC §8.3) ----

export function listGames(quizId: string): Promise<GameListItem[]> {
  return apiRequest<GameListItem[]>(`/quizzes/${enc(quizId)}/games`, { auth: 'admin' })
}

/** Anasayfa: hesabın açık oyunları ve son biten oyunları. */
export function listAccountGames(): Promise<AccountGames> {
  return apiRequest<AccountGames>('/games', { auth: 'admin' })
}

/** Oyun bitince ya da silinince: geçmiş, anasayfa ve kartlardaki "Açık oyun" yenilenir. */
export async function invalidateGames(qc: QueryClient): Promise<void> {
  await Promise.all(['games', 'quizzes', 'competitions'].map((k) => qc.invalidateQueries({ queryKey: ['studio', k] })))
}

/** `host_token` yalnız ilk yanıtta döner; çağıran onu host oturumuna yazar, başka yere yazmaz. */
export function openGame(quizId: string, input: OpenGameInput): Promise<OpenGameResult> {
  return apiRequest<OpenGameResult>(`/quizzes/${enc(quizId)}/games`, { method: 'POST', auth: 'admin', body: input })
}

/**
 * Host token'ı host oturumuna yazar (PC §9.3) ve host rotasını döndürür. `token` yoksa (tekrar
 * isteği ya da "Devam") admin isteğiyle yeni host oturumu açılır. Token yalnız oturum deposuna girer.
 */
export async function handOffToHost(gameId: string, token: string | null): Promise<string> {
  const host = token ?? (await createHostSession(gameId)).host_token
  setSession('host', host, gameId)
  return `/host/${enc(gameId)}`
}

export function createHostSession(gameId: string, label?: string): Promise<HostSessionCreated> {
  return apiRequest<HostSessionCreated>(`/games/${enc(gameId)}/host-sessions`, {
    method: 'POST',
    auth: 'admin',
    body: label !== undefined && label !== '' ? { label } : {},
  })
}

export function listHostSessions(gameId: string): Promise<HostSessionInfo[]> {
  return apiRequest<HostSessionInfo[]>(`/games/${enc(gameId)}/host-sessions`, { auth: 'admin' })
}

export function revokeHostSession(gameId: string, hostSessionId: string): Promise<Empty> {
  return apiRequest<Empty>(`/games/${enc(gameId)}/host-sessions/${enc(hostSessionId)}`, { method: 'DELETE', auth: 'admin' })
}

/** Oyunu bitirir; açık oturum varsa o da kapanır, açılmış soru varsa sonuçlar saklanır (`abort_session`). */
export function finishGame(gameId: string): Promise<Game> {
  return apiRequest<Game>(`/games/${enc(gameId)}/finish`, { method: 'POST', auth: 'admin', body: { abort_session: true } })
}

export function deleteGame(gameId: string): Promise<Empty> {
  return apiRequest<Empty>(`/games/${enc(gameId)}`, { method: 'DELETE', auth: 'admin', body: { confirm: 'DELETE' } })
}

export function listSessions(gameId: string): Promise<SessionSummary[]> {
  return apiRequest<SessionSummary[]>(`/games/${enc(gameId)}/sessions`, { auth: 'admin' })
}

/** Son etap tamamlanmadıysa null. */
export function getSummary(gameId: string): Promise<GameSummaryResponse> {
  return apiRequest<GameSummaryResponse>(`/games/${enc(gameId)}/summary`, { auth: 'admin' })
}

export function getResults(gameId: string): Promise<GameResults> {
  return apiRequest<GameResults>(`/games/${enc(gameId)}/results`, { auth: 'admin' })
}

// ---- Soru (PC §8.5) ----

export function listSlides(quizId: string): Promise<QuizSlide[]> {
  return apiRequest<QuizSlide[]>(`/quizzes/${enc(quizId)}/slides`, { auth: 'admin' })
}

export function createSlide(quizId: string, input: SlideInput): Promise<QuizSlide> {
  return apiRequest<QuizSlide>(`/quizzes/${enc(quizId)}/slides`, { method: 'POST', auth: 'admin', body: input })
}

export function updateSlide(id: string, input: SlideInput): Promise<QuizSlide> {
  return apiRequest<QuizSlide>(`/slides/${enc(id)}`, { method: 'PUT', auth: 'admin', body: input })
}

export function deleteSlide(id: string): Promise<Empty> {
  return apiRequest<Empty>(`/slides/${enc(id)}`, { method: 'DELETE', auth: 'admin' })
}

export function listQuestions(quizId: string): Promise<Question[]> {
  return apiRequest<Question[]>(`/quizzes/${enc(quizId)}/questions`, { auth: 'admin' })
}

export function createQuestion(quizId: string, input: QuestionInput): Promise<Question> {
  return apiRequest<Question>(`/quizzes/${enc(quizId)}/questions`, { method: 'POST', auth: 'admin', body: input })
}

export function updateQuestion(id: string, input: QuestionInput): Promise<Question> {
  return apiRequest<Question>(`/questions/${enc(id)}`, { method: 'PUT', auth: 'admin', body: input })
}

export function deleteQuestion(id: string): Promise<Empty> {
  return apiRequest<Empty>(`/questions/${enc(id)}`, { method: 'DELETE', auth: 'admin' })
}

export function reorderQuestions(quizId: string, questionIds: string[]): Promise<Question[]> {
  return apiRequest<Question[]>(`/quizzes/${enc(quizId)}/questions/order`, {
    method: 'PUT',
    auth: 'admin',
    body: { question_ids: questionIds },
  })
}

/** Soruların süre/puan/temasını topluca yazar (aralığa uygula, geri al); `theme_id: null` quiz'in temasına döner. */
export function setQuestionValues(quizId: string, items: QuestionValues[]): Promise<Question[]> {
  return apiRequest<Question[]>(`/quizzes/${enc(quizId)}/questions`, { method: 'PATCH', auth: 'admin', body: { items } })
}

/** Az önce silinen soruyu aynı yerine geri koyar. */
export function restoreQuestion(quizId: string, id: string): Promise<Question[]> {
  return apiRequest<Question[]>(`/quizzes/${enc(quizId)}/questions/${enc(id)}/restore`, { method: 'POST', auth: 'admin' })
}

export function duplicateQuestion(id: string): Promise<Question> {
  return apiRequest<Question>(`/questions/${enc(id)}/duplicate`, { method: 'POST', auth: 'admin' })
}

/** İçerik değişince quiz soru sayısı, hazırlık raporu ve liste kartları tazelenir. */
export async function invalidateContent(qc: QueryClient, quizId: string, keys: readonly (readonly unknown[])[]): Promise<void> {
  await Promise.all([
    ...keys.map((queryKey) => qc.invalidateQueries({ queryKey })),
    qc.invalidateQueries({ queryKey: studioKeys.quiz(quizId) }),
    qc.invalidateQueries({ queryKey: studioKeys.readiness(quizId) }),
    qc.invalidateQueries({ queryKey: ['studio', 'quizzes', 'list'] }),
  ])
}

// ---- Soru içe aktarma (PC §8.5) ----

/** Dosya yalnız bu çağrıda okunur/gönderilir; içeriği hiçbir yere yazılmaz. 422 `import_invalid` ApiError.details taşır. */
export function importQuestions(quizId: string, file: File, mode: 'preview' | 'commit'): Promise<ImportReport> {
  const form = new FormData()
  form.append('file', file, file.name)
  return apiUpload<ImportReport>(`/quizzes/${enc(quizId)}/questions/import`, form, { auth: 'admin', query: { mode } })
}

// ---- İndirmeler (PC §8.12) ----

/** Kimlikli indirme: fetch → blob → geçici adres. Dosya adı sunucu başlığından, yoksa `fallback`. */
export async function downloadFile(path: string, fallback: string): Promise<void> {
  const { blob, filename } = await apiDownload(path, { auth: 'admin' })
  saveBlob(blob, filename ?? fallback)
}

export const downloadImportTemplate = (quizId: string, lang: string): Promise<void> =>
  downloadFile(`/quizzes/${enc(quizId)}/import-template.xlsx?lang=${enc(lang)}`, 'sorla-question-template.xlsx')
export const downloadResults = (gameId: string, lang: string): Promise<void> =>
  downloadFile(`/games/${enc(gameId)}/results.xlsx?lang=${enc(lang)}`, 'sorla-results.xlsx')
export const downloadBackup = (quizId: string): Promise<void> => downloadFile(`/quizzes/${enc(quizId)}/backup.zip`, 'sorla-backup.zip')

/** Yedek zip'inden yeni bir quiz açar. */
export function restoreQuiz(file: File): Promise<RestoreReport> {
  const form = new FormData()
  form.append('file', file, file.name)
  return apiUpload<RestoreReport>('/quizzes/restore', form, { auth: 'admin' })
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
