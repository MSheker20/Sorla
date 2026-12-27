import { clearSession, getToken, isRemembered, setRemembered, setSession, type AnyRole } from './session'
import type {
  ApiEnvelope,
  DisplayClaimResponse,
  DisplayState,
  HostActionResponse,
  HostAnswerResponse,
  HostState,
  PlayAnswerResponse,
  PlayJoinResponse,
  PlayPinResponse,
  PlayState,
  ScoreEvent,
} from './types'

export const API_BASE = '/api/v1'

/** Sunucu hata kodu (`errors.<kod>` çeviri anahtarı) + HTTP durumu. status 0 = ağ hatası. */
export class ApiError extends Error {
  readonly code: string
  readonly status: number
  /** 423/429 yanıtlarındaki Retry-After (sn). */
  readonly retryAfterSec: number | null
  /** Hata yanıtındaki ek alanlar (`data` nesnesi ve zarfın bilinmeyen üst düzey alanları; ör. already_answered `option_id`). */
  readonly details: Readonly<Record<string, unknown>> | null

  constructor(
    code: string,
    status: number,
    retryAfterSec: number | null = null,
    details: Readonly<Record<string, unknown>> | null = null,
  ) {
    super(code)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.retryAfterSec = retryAfterSec
    this.details = details
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  query?: Record<string, string | number | undefined>
  /** Hangi rolün tokenı gönderilir; yoksa kimliksiz istek. */
  auth?: AnyRole
  /** Oturum deposunda olmayan belirteç (demonun sahte grupları); `auth` ile birlikte verilmez. */
  token?: string
  /** Sayfa kapanırken de gönderilir. */
  keepalive?: boolean
  signal?: AbortSignal
}

function buildUrl(path: string, query: RequestOptions['query']): string {
  if (!query) return `${API_BASE}${path}`
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value))
  }
  const qs = params.toString()
  return qs === '' ? `${API_BASE}${path}` : `${API_BASE}${path}?${qs}`
}

function parseRetryAfter(res: Response): number | null {
  const raw = res.headers.get('Retry-After')
  if (raw === null) return null
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function fallbackCode(status: number): string {
  if (status === 429) return 'rate_limited'
  if (status === 413) return 'body_too_large' // nginx gövde sınırı: yanıt HTML'dir
  if (status >= 500) return 'internal_error'
  return 'unknown'
}

/** Hata zarfından ek alanlar: önce üst düzey (success/error/data hariç), sonra `data` nesnesi (öncelikli). */
function errorDetails(body: Record<string, unknown>): Record<string, unknown> | null {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(body)) {
    if (k !== 'success' && k !== 'error' && k !== 'data') out[k] = v
  }
  const data = body.data
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) Object.assign(out, data)
  return Object.keys(out).length > 0 ? out : null
}

/**
 * Zarfı çözer. Başarıda `data`, hatada ApiError(code, status) fırlatır.
 * Gövdesi JSON olmayan ya da zarfsız yanıt `unknown`/`internal_error` olur.
 */
export async function decodeEnvelope<T>(res: Response): Promise<T> {
  const retryAfter = parseRetryAfter(res)
  let text: string
  try {
    text = await res.text()
  } catch {
    throw new ApiError('network_error', 0)
  }
  let json: unknown = undefined
  if (text !== '') {
    try {
      json = JSON.parse(text)
    } catch {
      json = undefined
    }
  }
  if (typeof json === 'object' && json !== null && 'success' in json) {
    const env = json as ApiEnvelope<T>
    if (env.success) {
      if (!res.ok) throw new ApiError(fallbackCode(res.status), res.status, retryAfter)
      return env.data
    }
    const code = typeof env.error === 'string' && env.error !== '' ? env.error : fallbackCode(res.status)
    throw new ApiError(code, res.status, retryAfter, errorDetails(json))
  }
  throw new ApiError(fallbackCode(res.status), res.status, retryAfter)
}

/** Belirtecin hesabı (`sub`); okunamazsa null. Yalnız karşılaştırılır, yetki kararı sunucudadır. */
function subjectOf(token: string): string | null {
  try {
    const claims: unknown = JSON.parse(atob((token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/')))
    return typeof claims === 'object' && claims !== null && 'sub' in claims && typeof claims.sub === 'string' ? claims.sub : null
  } catch {
    return null
  }
}

let resuming: Promise<boolean> | null = null

async function requestAdminToken(): Promise<boolean> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', headers: { Accept: 'application/json' }, cache: 'no-store' })
  } catch {
    throw new ApiError('network_error', 0)
  }
  let token: string
  try {
    token = (await decodeEnvelope<{ token: string }>(res)).token
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) throw err
    setRemembered(false)
    return false
  }
  if (!isRemembered()) return false // bu arada çıkış yapıldı
  // Tarayıcı artık başka hesabı hatırlıyorsa bu sekme sessizce o hesaba geçmez.
  const old = getToken('admin')
  if (old !== null && subjectOf(old) !== subjectOf(token)) return false
  setSession('admin', token)
  return true
}

/**
 * Hatırlanan cihazda yeni stüdyo belirteci alır. `false`: sunucu reddetti, giriş gerekir. Ağ ve sunucu hatası
 * fırlatılır; oturum silinmez. Aynı sekmedeki eşzamanlı çağrılar tek isteği bekler.
 */
export function resumeAdmin(): Promise<boolean> {
  resuming ??= requestAdminToken().finally(() => {
    resuming = null
  })
  return resuming
}

/**
 * Yetkili istek. Hatırlanan cihazda belirteç yoksa ya da süresi dolmuşsa önce yenilenir ve istek bir kez tekrarlanır
 * (401 alan istek sunucuda işlenmemiştir). `tokenSent`: 401 oturumu kapatmalı mı.
 */
async function send(url: string, init: RequestInit, headers: Record<string, string>, auth: AnyRole | undefined): Promise<{ res: Response; tokenSent: boolean }> {
  const attempt = async (): Promise<{ res: Response; token: string | null }> => {
    const token = auth === undefined ? null : getToken(auth)
    const sent = token === null ? headers : { ...headers, Authorization: `Bearer ${token}` }
    try {
      return { res: await fetch(url, { ...init, headers: sent, cache: 'no-store' }), token }
    } catch (err) {
      if (init.signal?.aborted === true) throw err
      throw new ApiError('network_error', 0)
    }
  }
  const resumable = auth === 'admin' && isRemembered()
  if (resumable && getToken('admin') === null) await resumeAdmin()
  let { res, token } = await attempt()
  if (res.status === 401 && resumable && token !== null) {
    // Başka istek belirteci bu arada yenilemiş olabilir.
    const current = getToken('admin')
    if ((current !== null && current !== token) || (await resumeAdmin())) ({ res, token } = await attempt())
  }
  return { res, tokenSent: token !== null }
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (opts.token !== undefined) headers.Authorization = `Bearer ${opts.token}`
  const init: RequestInit = { method: opts.method ?? 'GET' }
  if (opts.keepalive === true) init.keepalive = true
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(opts.body)
  }
  if (opts.signal) init.signal = opts.signal

  const { res, tokenSent } = await send(buildUrl(path, opts.query), init, headers, opts.auth)
  try {
    return await decodeEnvelope<T>(res)
  } catch (err) {
    // 401: token geçersiz; oturum kapanır (CODING_RULES 7.3).
    if (err instanceof ApiError && err.status === 401 && tokenSent && opts.auth) clearSession(opts.auth)
    throw err
  }
}

export interface UploadOptions {
  auth: AnyRole
  query?: Record<string, string | number | undefined>
  signal?: AbortSignal
}

/**
 * multipart/form-data gönderir (Content-Type'ı tarayıcı sınır değeriyle kendisi yazar). Yanıt
 * zarfı apiRequest ile aynı çözülür; 422 gibi hata gövdelerindeki ek alanlar `ApiError.details`'e düşer.
 */
export async function apiUpload<T>(path: string, form: FormData, opts: UploadOptions): Promise<T> {
  const init: RequestInit = { method: 'POST', body: form }
  if (opts.signal) init.signal = opts.signal
  const { res, tokenSent } = await send(buildUrl(path, opts.query), init, { Accept: 'application/json' }, opts.auth)
  try {
    return await decodeEnvelope<T>(res)
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && tokenSent) clearSession(opts.auth)
    throw err
  }
}

export interface DownloadResult {
  blob: Blob
  /** Content-Disposition'dan alınan güvenli dosya adı; yoksa/güvensizse null. */
  filename: string | null
}

const SAFE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

/** `attachment; filename="x.csv"` başlığından yalnız güvenli (`[A-Za-z0-9._-]`) adı döner. */
export function filenameFromDisposition(header: string | null): string | null {
  if (header === null) return null
  const m = /filename="([^"]*)"/i.exec(header) ?? /filename=([^;\s]+)/i.exec(header)
  const name = m?.[1]
  return name !== undefined && SAFE_FILENAME.test(name) && !name.includes('..') ? name : null
}

/** Kimlikli GET ile dosya indirir (başlık gerektiği için `<a href>` yetmez). Hata yanıtı zarftan çözülür. */
export async function apiDownload(path: string, opts: { auth: AnyRole; signal?: AbortSignal }): Promise<DownloadResult> {
  const init: RequestInit = { method: 'GET' }
  if (opts.signal) init.signal = opts.signal
  const { res, tokenSent } = await send(buildUrl(path, undefined), init, { Accept: '*/*' }, opts.auth)
  if (!res.ok) {
    try {
      await decodeEnvelope<unknown>(res)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && tokenSent) clearSession(opts.auth)
      throw err
    }
    throw new ApiError(fallbackCode(res.status), res.status)
  }
  let blob: Blob
  try {
    blob = await res.blob()
  } catch {
    throw new ApiError('network_error', 0)
  }
  return { blob, filename: filenameFromDisposition(res.headers.get('Content-Disposition')) }
}

/** Blob'u geçici nesne adresiyle kaydettirir; adres iş bitince bırakılır. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.rel = 'noopener'
    a.style.display = 'none'
    document.body.append(a)
    a.click()
    a.remove()
  } finally {
    // Tarayıcı indirmeyi başlatana dek adresin yaşaması için bir sonraki turda bırakılır.
    setTimeout(() => {
      URL.revokeObjectURL(url)
    }, 0)
  }
}

/** Yazma isteklerinin idempotency kimliği. */
export function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// ---- Play (PC §8.10) ----

export type PlayJoinInput = { code: string; label?: string } | { pin: string; teamName: string; label?: string }

/** Hazır grup kodu (`code`) ya da açık giriş (`pin` + `teamName`) ile katılır; token ve oyun kimliği oturuma yazılır. */
export async function playJoin(input: PlayJoinInput, signal?: AbortSignal): Promise<PlayJoinResponse> {
  const body: Record<string, string> =
    'code' in input ? { code: input.code } : { pin: input.pin, team_name: input.teamName }
  if (input.label !== undefined && input.label !== '') body.label = input.label
  const opts: RequestOptions = { method: 'POST', body }
  if (signal) opts.signal = signal
  const res = await apiRequest<PlayJoinResponse>('/play/join', opts)
  setSession('play', res.player_token, res.game.id, 'pin' in input ? input.pin : undefined)
  return res
}

/** Başka telefondan gruba dönüş ister; dönen belirteçle `playClaimRejoin` sorulur. */
export async function playRejoin(pin: string, teamName: string): Promise<string> {
  return (await apiRequest<{ rejoin_token: string }>('/play/rejoin', { method: 'POST', body: { pin, team_name: teamName } })).rejoin_token
}

/** Host onayladıysa oturumu yazar ve `true` döner; hâlâ bekliyorsa `false`. Ret ve süre dolması `rejoin_denied`. */
export async function playClaimRejoin(token: string, pin: string, signal: AbortSignal): Promise<boolean> {
  const res = await apiRequest<PlayJoinResponse | { pending: true }>('/play/rejoin/claim', { method: 'POST', body: { rejoin_token: token }, signal })
  if ('pending' in res) return false
  setSession('play', res.player_token, res.game.id, pin)
  return true
}

/** Telefonun açık olduğunu bildirir; kesilince host "bağlantı yok" görür (PC §3.18). */
export function playPing(): Promise<unknown> {
  return apiRequest<unknown>('/play/ping', { method: 'POST', auth: 'play' })
}

/** Açık giriş PIN'ini doğrular (ad sormadan önce); yanıt oyun başlığı ve temasıdır. */
export function playPin(pin: string, signal?: AbortSignal): Promise<PlayPinResponse> {
  const opts: RequestOptions = { method: 'POST', body: { pin } }
  if (signal) opts.signal = signal
  return apiRequest<PlayPinResponse>('/play/pin', opts)
}

export function getPlayState(lang?: string, signal?: AbortSignal): Promise<PlayState> {
  const opts: RequestOptions = { auth: 'play', query: { lang } }
  if (signal) opts.signal = signal
  return apiRequest<PlayState>('/play/state', opts)
}

/** Cevap: şık kimliği ya da (değer tahmininde) sayı. */
export type AnswerChoice = string | number

export function choiceBody(choice: AnswerChoice): { option_id: string } | { value: number } {
  return typeof choice === 'number' ? { value: choice } : { option_id: choice }
}

export function postPlayAnswer(sqId: string, choice: AnswerChoice, requestId: string = newRequestId()): Promise<PlayAnswerResponse> {
  return apiRequest<PlayAnswerResponse>('/play/answers', {
    method: 'POST',
    auth: 'play',
    body: { sq_id: sqId, ...choiceBody(choice), request_id: requestId },
  })
}

/** "O mu bu mu" oyu (PC §8.10): eşleşme başına bir kez, kesin. */
export async function postPlayVote(matchId: string, entryId: string, requestId: string): Promise<PlayAnswerResponse> {
  const v = await apiRequest<{ entry_id: string; accepted_at: string }>('/play/vote', {
    method: 'POST',
    auth: 'play',
    body: { match_id: matchId, entry_id: entryId, request_id: requestId },
  })
  return { option_id: v.entry_id, accepted_at: v.accepted_at }
}

/** Cihazı iptal eder ve yerel oturumu siler. Sunucuya ulaşılamazsa oturum durur: grup sıralamada sahipsiz kalmasın. */
export async function playLeave(): Promise<void> {
  await apiRequest<Record<string, never>>('/play/session', { method: 'DELETE', auth: 'play' })
  clearSession('play')
}

// ---- Display (PC §8.11) ----

/**
 * Tek kullanımlık display biletini (`#t=`) display token'ına çevirir ve oturuma yazar (PC §8.11, §9.3).
 * Token yalnız 401'de silinir (apiRequest): geçici hatada silinirse F5 sonrası kalıcı "oturum yok"a düşerdi.
 */
export async function displayClaim(ticket: string, signal?: AbortSignal): Promise<DisplayClaimResponse> {
  const opts: RequestOptions = { method: 'POST', body: { ticket } }
  if (signal) opts.signal = signal
  const res = await apiRequest<DisplayClaimResponse>('/display/claim', opts)
  setSession('display', res.display_token, res.game_id)
  return res
}

export function getDisplayState(signal?: AbortSignal): Promise<DisplayState> {
  const opts: RequestOptions = { auth: 'display' }
  if (signal) opts.signal = signal
  return apiRequest<DisplayState>('/display/state', opts)
}

// ---- Host (PC §8.8, §8.9); oturum/bilet/cihaz uçları features/host/hostApi.ts'te ----

export async function hostLogout(): Promise<void> {
  try {
    await apiRequest<Record<string, never>>('/host/sessions/current', { method: 'DELETE', auth: 'host' })
  } finally {
    clearSession('host')
  }
}

export function getHostState(signal?: AbortSignal): Promise<HostState> {
  const opts: RequestOptions = { auth: 'host' }
  if (signal) opts.signal = signal
  return apiRequest<HostState>('/host/game/state', opts)
}

export function hostStartSession(stageId: string, requestId: string = newRequestId()): Promise<HostState> {
  return apiRequest<HostState>('/host/game/sessions', {
    method: 'POST',
    auth: 'host',
    body: { stage_id: stageId, request_id: requestId },
  })
}

export function hostAction(
  sessionId: string,
  action: string,
  fromVersion: number,
  params: Record<string, unknown> = {},
  requestId: string = newRequestId(),
): Promise<HostActionResponse> {
  return apiRequest<HostActionResponse>(
    `/host/game/${encodeURIComponent(sessionId)}/actions/${encodeURIComponent(action)}`,
    { method: 'POST', auth: 'host', body: { ...params, from_version: fromVersion, request_id: requestId } },
  )
}

export function hostSubmitAnswer(
  sessionId: string,
  input: { sqId: string; teamId: string; optionId: AnswerChoice },
  requestId: string = newRequestId(),
): Promise<HostAnswerResponse> {
  return apiRequest<HostAnswerResponse>(`/host/game/${encodeURIComponent(sessionId)}/answers`, {
    method: 'POST',
    auth: 'host',
    body: { sq_id: input.sqId, team_id: input.teamId, ...choiceBody(input.optionId), request_id: requestId },
  })
}

/** Grubun cevabını siler (PC §8.9). Gövde DELETE ile gönderilir; `sq_id` zorunlu. */
export function hostDeleteAnswer(
  sessionId: string,
  input: { sqId: string; teamId: string; reason?: string },
): Promise<Record<string, never>> {
  const body: Record<string, unknown> = { sq_id: input.sqId }
  if (input.reason !== undefined && input.reason !== '') body.reason = input.reason
  return apiRequest<Record<string, never>>(
    `/host/game/${encodeURIComponent(sessionId)}/answers/${encodeURIComponent(input.teamId)}`,
    { method: 'DELETE', auth: 'host', body },
  )
}

export function hostScoreAdjust(
  sessionId: string,
  input: { teamId: string; delta: number; reason: string; sqId?: string },
  requestId: string = newRequestId(),
): Promise<ScoreEvent> {
  const body: Record<string, unknown> = {
    team_id: input.teamId,
    delta: input.delta,
    reason: input.reason,
    request_id: requestId,
  }
  if (input.sqId !== undefined) body.sq_id = input.sqId
  return apiRequest<ScoreEvent>(`/host/game/${encodeURIComponent(sessionId)}/score-adjustments`, {
    method: 'POST',
    auth: 'host',
    body,
  })
}

export function hostScoreReverse(
  sessionId: string,
  eventId: string,
  reason: string,
  requestId: string = newRequestId(),
): Promise<ScoreEvent> {
  return apiRequest<ScoreEvent>(
    `/host/game/${encodeURIComponent(sessionId)}/score-events/${encodeURIComponent(eventId)}/reverse`,
    { method: 'POST', auth: 'host', body: { reason, request_id: requestId } },
  )
}

export function getHostScoreEvents(sessionId: string, signal?: AbortSignal): Promise<ScoreEvent[]> {
  const opts: RequestOptions = { auth: 'host' }
  if (signal) opts.signal = signal
  return apiRequest<ScoreEvent[]>(`/host/game/${encodeURIComponent(sessionId)}/score-events`, opts)
}
