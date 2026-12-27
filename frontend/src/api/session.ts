// Oturum tokenları sessionStorage'dadır, rol başına tek kayıt; URL'de token tutulmaz. Yalnız yarışmacı (play)
// localStorage'dadır: sekmesi kapanan ya da QR'ı yeniden okutan telefon aynı gruba döner (PC §9.4).

export type SessionRole = 'play' | 'host' | 'display'
/** Yönetici (stüdyo) oturumu: canlı akış yoktur, bu yüzden SSE rol tablosuna girmez. */
export type AdminRole = 'admin'
export type AnyRole = SessionRole | AdminRole

export interface StoredSession {
  token: string
  /** Oyun kimliği (play/host); display'de boş. */
  gameId: string | null
  /** Açık girişte katılınan oyunun PIN'i: aynı QR yeniden okutulunca oturum sürer. */
  pin?: string
}

const KEY_PREFIX = 'sorla.session.'
/** Hatırlanan cihaz işareti: anahtarın kendisi HttpOnly çerezdedir, sayfa onu okuyamaz (PC §9.2). */
const REMEMBERED_KEY = 'sorla.remembered'
const memory = new Map<AnyRole, StoredSession>()
const listeners = new Set<(role: AnyRole) => void>()

function storageKey(role: AnyRole): string {
  return `${KEY_PREFIX}${role}`
}

function storageOf(role: AnyRole): Storage {
  return role === 'play' ? localStorage : sessionStorage
}

function isStored(value: unknown): value is StoredSession {
  if (typeof value !== 'object' || value === null) return false
  const rec = value as Record<string, unknown>
  return typeof rec.token === 'string' && (rec.gameId === null || typeof rec.gameId === 'string')
}

export function getSession(role: AnyRole): StoredSession | null {
  const cached = memory.get(role)
  if (cached) return cached
  try {
    const raw = getStorageRaw(role)
    if (raw === null) return null
    const parsed: unknown = JSON.parse(raw)
    if (isStored(parsed)) {
      memory.set(role, parsed)
      return parsed
    }
  } catch {
    // bozuk kayıt: oturum yok say.
  }
  return null
}

export function getToken(role: AnyRole): string | null {
  return getSession(role)?.token ?? null
}

/** Bu tarayıcı stüdyo oturumunu hatırlıyor mu (çerezle yeni belirteç istenebilir mi)? */
export function isRemembered(): boolean {
  try {
    return localStorage.getItem(REMEMBERED_KEY) !== null
  } catch {
    return false
  }
}

export function setRemembered(remembered: boolean): void {
  try {
    if (remembered) localStorage.setItem(REMEMBERED_KEY, '1')
    else localStorage.removeItem(REMEMBERED_KEY)
  } catch {
    // Depolama kapalı: oturum yalnız bu sekmede sürer.
  }
}

/** Stüdyo isteği yapılabilir mi: sekmede belirteç var ya da tarayıcı hatırlıyor. */
export function hasAdminAccess(): boolean {
  return getToken('admin') !== null || isRemembered()
}

export function setSession(role: AnyRole, token: string, gameId: string | null = null, pin?: string): void {
  const value: StoredSession = { token, gameId, ...(pin === undefined ? {} : { pin }) }
  memory.set(role, value)
  try {
    storageOf(role).setItem(storageKey(role), JSON.stringify(value))
  } catch {
    // Depolama yazılamadı: oturum yalnızca bellekte yaşar.
  }
  notify(role)
}

/** Verilen depodan tüm Sorla oturum kayıtlarını siler (host'un açtığı display penceresinin kopya depoyu temizlemesi için). */
export function purgeSessions(storage: Storage): void {
  const keys: string[] = []
  for (let i = 0; i < storage.length; i += 1) {
    const k = storage.key(i)
    if (k !== null && k.startsWith(KEY_PREFIX)) keys.push(k)
  }
  for (const k of keys) storage.removeItem(k)
}

export function clearSession(role: AnyRole): void {
  const own = memory.get(role)
  const raw = getStorageRaw(role)
  const had = memory.delete(role) || raw !== null
  try {
    // Başka sekme bu arada yeni bir oturum yazmış olabilir (localStorage ortaktır): o kayıt silinmez.
    if (own === undefined || raw === JSON.stringify(own)) storageOf(role).removeItem(storageKey(role))
  } catch {
    // yok say
  }
  if (had) notify(role)
}

function getStorageRaw(role: AnyRole): string | null {
  try {
    return storageOf(role).getItem(storageKey(role))
  } catch {
    return null
  }
}

/** Oturum değişince (giriş, çıkış, 401, revoked) çağrılır. Dönen işlev aboneliği kaldırır. */
export function subscribeSession(listener: (role: AnyRole) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function notify(role: AnyRole): void {
  for (const listener of listeners) listener(role)
}

/**
 * URL parçasındaki (`#c=…`, `#k=…`) değeri okur ve adres çubuğundan siler (token/kod
 * geçmişte ve paylaşımda kalmasın). Yoksa null.
 */
export function consumeHashParam(name: string): string | null {
  const hash = window.location.hash.replace(/^#/, '')
  if (hash === '') return null
  const params = new URLSearchParams(hash)
  const value = params.get(name)
  if (value === null || value === '') return null
  params.delete(name)
  const rest = params.toString()
  const url = `${window.location.pathname}${window.location.search}${rest === '' ? '' : `#${rest}`}`
  window.history.replaceState(window.history.state, '', url)
  return value
}
