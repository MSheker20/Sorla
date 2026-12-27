import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { apiRequest, resumeAdmin } from './client'
import { clearSession, getToken, isRemembered, setRemembered, setSession } from './session'

const jwt = (sub: string, n: number): string => `h.${btoa(JSON.stringify({ sub, n }))}.s`
const OLD = jwt('u1', 1)
const FRESH = jwt('u1', 2)

type Reply = { status?: number; data?: unknown } | Error

/** `fetch` sahtesi: yola göre sıradaki yanıtı verir ve giden belirteçleri kaydeder. */
function stubFetch(replies: Record<string, Reply[]>): { path: string; auth: string | undefined }[] {
  const calls: { path: string; auth: string | undefined }[] = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const path = url.replace('/api/v1', '')
    calls.push({ path, auth: (init.headers as Record<string, string>).Authorization })
    const reply = replies[path]?.shift()
    if (reply === undefined) return Promise.reject(new Error(`beklenmeyen istek: ${path}`))
    if (reply instanceof Error) return Promise.reject(reply)
    const status = reply.status ?? 200
    return Promise.resolve(new Response(JSON.stringify(status < 400 ? { success: true, data: reply.data } : { success: false, error: 'unauthorized' }), { status }))
  })
  return calls
}

beforeEach(() => {
  clearSession('admin')
  setRemembered(false)
})
afterEach(() => {
  vi.unstubAllGlobals()
  clearSession('admin')
  setRemembered(false)
})

describe('hatırlanan stüdyo oturumu', () => {
  it('hatırlanmayan sekmede 401 yenileme istemez, oturumu kapatır', async () => {
    setSession('admin', OLD)
    const calls = stubFetch({ '/me': [{ status: 401 }] })
    await expect(apiRequest('/me', { auth: 'admin' })).rejects.toMatchObject({ status: 401 })
    expect(calls).toHaveLength(1)
    expect(getToken('admin')).toBeNull()
  })

  it('süresi dolunca eşzamanlı istekler tek yenilemeyi bekler ve bir kez tekrarlanır', async () => {
    setSession('admin', OLD)
    setRemembered(true)
    const calls = stubFetch({ '/a': [{ status: 401 }, { data: 1 }], '/b': [{ status: 401 }, { data: 2 }], '/auth/refresh': [{ data: { token: FRESH } }] })
    await expect(Promise.all([apiRequest('/a', { auth: 'admin', method: 'PUT', body: {} }), apiRequest('/b', { auth: 'admin' })])).resolves.toEqual([1, 2])
    expect(calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1)
    expect(calls.at(-1)?.auth).toBe(`Bearer ${FRESH}`)
    expect(getToken('admin')).toBe(FRESH)
  })

  it('belirteci olmayan sekme önce yeniler', async () => {
    setRemembered(true)
    const calls = stubFetch({ '/me': [{ data: 'ok' }], '/auth/refresh': [{ data: { token: FRESH } }] })
    await expect(apiRequest('/me', { auth: 'admin' })).resolves.toBe('ok')
    expect(calls.map((c) => c.path)).toEqual(['/auth/refresh', '/me'])
  })

  it('sunucu reddederse oturum ve hatırlama kapanır', async () => {
    setSession('admin', OLD)
    setRemembered(true)
    stubFetch({ '/me': [{ status: 401 }], '/auth/refresh': [{ status: 401 }] })
    await expect(apiRequest('/me', { auth: 'admin' })).rejects.toMatchObject({ status: 401 })
    expect(getToken('admin')).toBeNull()
    expect(isRemembered()).toBe(false)
  })

  it.each([['ağ kesintisi', new Error('offline'), 0], ['sunucu hatası', { status: 503 }, 503]] as const)('%s oturumu silmez', async (_, reply, status) => {
    setSession('admin', OLD)
    setRemembered(true)
    stubFetch({ '/me': [{ status: 401 }], '/auth/refresh': [reply] })
    await expect(apiRequest('/me', { auth: 'admin' })).rejects.toMatchObject({ status })
    expect(getToken('admin')).toBe(OLD)
    expect(isRemembered()).toBe(true)
  })

  it('tarayıcı başka hesabı hatırlıyorsa sekme o hesaba geçmez', async () => {
    setSession('admin', OLD)
    setRemembered(true)
    stubFetch({ '/me': [{ status: 401 }], '/auth/refresh': [{ data: { token: jwt('u2', 1) } }] })
    await expect(apiRequest('/me', { auth: 'admin' })).rejects.toMatchObject({ status: 401 })
    expect(getToken('admin')).toBeNull()
  })

  it('yenileme sürerken çıkış yapılırsa oturum geri gelmez', async () => {
    setRemembered(true)
    stubFetch({ '/auth/refresh': [{ data: { token: FRESH } }] })
    const pending = resumeAdmin()
    setRemembered(false)
    await expect(pending).resolves.toBe(false)
    expect(getToken('admin')).toBeNull()
  })

  it('yarışmacı ve display istekleri hatırlanan oturumu kullanmaz', async () => {
    setRemembered(true)
    const calls = stubFetch({ '/play/state': [{ status: 401 }], '/display/state': [{ status: 401 }] })
    await expect(apiRequest('/play/state', { auth: 'play' })).rejects.toMatchObject({ status: 401 })
    await expect(apiRequest('/display/state', { auth: 'display' })).rejects.toMatchObject({ status: 401 })
    expect(calls).toHaveLength(2)
  })
})
