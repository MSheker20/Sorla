import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { apiRequest, ApiError, decodeEnvelope, playJoin } from './client'
import { clearSession, consumeHashParam, getSession, getToken, setSession } from './session'

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
}

beforeEach(() => {
  sessionStorage.clear()
  clearSession('play')
  clearSession('host')
  clearSession('display')
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('decodeEnvelope', () => {
  it('başarılı zarfta data döner', async () => {
    await expect(decodeEnvelope<{ a: number }>(jsonResponse({ success: true, data: { a: 1 } }))).resolves.toEqual({ a: 1 })
  })

  it('hata zarfında ApiError(code, status) fırlatır', async () => {
    const res = jsonResponse({ success: false, error: 'invalid_code' }, { status: 404 })
    const err = await decodeEnvelope(res).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ code: 'invalid_code', status: 404 })
  })

  it('Retry-After başlığını taşır', async () => {
    const res = jsonResponse({ success: false, error: 'pin_locked' }, { status: 423, headers: { 'Retry-After': '90' } })
    await expect(decodeEnvelope(res)).rejects.toMatchObject({ code: 'pin_locked', status: 423, retryAfterSec: 90 })
  })

  it('JSON olmayan 502 yanıtı internal_error olur', async () => {
    await expect(decodeEnvelope(new Response('<html>', { status: 502 }))).rejects.toMatchObject({
      code: 'internal_error',
      status: 502,
    })
  })

  it('nginx HTML 413 yanıtı body_too_large olur', async () => {
    const res = new Response('<html>413 Request Entity Too Large</html>', { status: 413 })
    await expect(decodeEnvelope(res)).rejects.toMatchObject({ code: 'body_too_large', status: 413 })
  })

  it('zarfsız 200 yanıtı unknown olur', async () => {
    await expect(decodeEnvelope(jsonResponse({ foo: 1 }))).rejects.toMatchObject({ code: 'unknown' })
  })
})

describe('apiRequest', () => {
  it('rol tokenını Authorization başlığında gönderir', async () => {
    setSession('play', 'spk_abc', 'c1')
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: {} }))
    vi.stubGlobal('fetch', fetchMock)
    await apiRequest('/play/state', { auth: 'play', query: { lang: 'tr', x: undefined } })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/v1/play/state?lang=tr')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer spk_abc')
  })

  it('ağ hatasını network_error (status 0) yapar', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fail')))
    await expect(apiRequest('/x')).rejects.toMatchObject({ code: 'network_error', status: 0 })
  })

  it('401 gelince o rolün oturumunu siler', async () => {
    setSession('host', 'shk_x', 'c1')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ success: false, error: 'unauthorized' }, { status: 401 })))
    await expect(apiRequest('/host/competition', { auth: 'host' })).rejects.toMatchObject({ code: 'unauthorized' })
    expect(getToken('host')).toBeNull()
  })

  it('playJoin tokenı localStorage içine yazar (sekme kapanınca oturum sürer)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          { success: true, data: { player_token: 'spk_t', team: { id: 't' }, game: { id: 'c9', title: 'x' } } },
          { status: 201 },
        ),
      ),
    )
    await playJoin({ code: 'ab12-cd34' })
    expect(getToken('play')).toBe('spk_t')
    expect(getSession('play')?.gameId).toBe('c9')
    expect(localStorage.getItem('sorla.session.play')).toContain('spk_t')
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith('sorla.session'))).toEqual([])
  })
})

describe('ApiError.details', () => {
  it('hata gövdesindeki data nesnesini ve üst düzey ek alanları taşır', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ success: false, error: 'already_answered', data: { option_id: 'o2' } }, { status: 409 })),
    )
    await expect(apiRequest('/x')).rejects.toMatchObject({ code: 'already_answered', details: { option_id: 'o2' } })
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ success: false, error: 'already_answered', option_id: 'o3' }, { status: 409 })),
    )
    await expect(apiRequest('/x')).rejects.toMatchObject({ details: { option_id: 'o3' } })
  })

  it('ek alan yoksa details null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ success: false, error: 'not_found' }, { status: 404 })))
    await expect(apiRequest('/x')).rejects.toMatchObject({ details: null })
  })
})

describe('consumeHashParam', () => {
  it('değeri okur ve adres çubuğundan siler', () => {
    window.history.replaceState(null, '', '/display#k=sdk_secret')
    expect(consumeHashParam('k')).toBe('sdk_secret')
    expect(window.location.hash).toBe('')
    expect(consumeHashParam('k')).toBeNull()
  })
})
