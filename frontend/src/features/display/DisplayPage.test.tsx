import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearSession, getToken, setSession } from '@/api/session'
import { FALLBACK_POLL_MS } from '@/hooks/useLiveState'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import DisplayPage from '@/routes/DisplayPage'

import { state, team } from './fixtures'

const REVOKE_STREAM = 'event: revoked\ndata: {"reason":"revoked"}\n\n'

interface Mock {
  claimStatus?: number
  stateStatus: number
  events: 'open' | 'revoked'
  calls: string[]
}

function envelope(status: number, data: unknown): Response {
  const body = status === 200 ? { success: true, data } : { success: false, error: data }
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function installFetch(mock: Mock): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const auth = new Headers(init?.headers).get('Authorization')
      mock.calls.push(`${url}|${auth ?? ''}`)
      if (url.endsWith('/display/claim')) {
        if (mock.claimStatus !== undefined && mock.claimStatus !== 201) return Promise.resolve(envelope(mock.claimStatus, 'invalid_ticket'))
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { display_token: 'sdk_new', game_id: 'g1' } }), { status: 201 }),
        )
      }
      if (url.endsWith('/display/events')) {
        if (mock.events === 'revoked') return Promise.resolve(new Response(REVOKE_STREAM, { status: 200 }))
        return Promise.resolve(new Response(new ReadableStream(), { status: 200 }))
      }
      if (mock.stateStatus === 200) {
        return Promise.resolve(
          envelope(200, state({ status: 'lobby', teams: [team(1, { connected: true }), team(2)] })),
        )
      }
      return Promise.resolve(envelope(mock.stateStatus, mock.stateStatus === 401 ? 'unauthorized' : 'internal_error'))
    }),
  )
}

function renderPage() {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={client}>
        <DisplayPage />
      </QueryClientProvider>
    </I18nextProvider>,
  )
}

describe('DisplayPage bağlantısı', () => {
  let mock: Mock

  beforeEach(() => {
    mock = { stateStatus: 200, events: 'open', calls: [] }
    clearSession('display')
    clearSession('host')
    clearSession('admin')
    window.history.replaceState(null, '', '/display')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    clearSession('display')
    window.history.replaceState(null, '', '/')
  })

  it('anahtar ve kayıtlı oturum yoksa "oturum bulunamadı" ekranını gösterir', async () => {
    installFetch(mock)
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Bu ekran için oturum bulunamadı' })).toBeInTheDocument()
    expect(mock.calls).toEqual([])
  })

  it('geçersiz biletle (invalid_ticket) oturum bulunamadı gösterir, bileti adresten siler ve token yazmaz', async () => {
    mock.claimStatus = 401
    installFetch(mock)
    window.history.replaceState(null, '', '/display#t=bad-ticket')
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Bu ekran için oturum bulunamadı' })).toBeInTheDocument()
    expect(screen.getByText(/Ekranı aç/)).toBeInTheDocument()
    expect(getToken('display')).toBeNull()
    expect(window.location.hash).toBe('')
  })

  it('geçerli biletle claim eder, bileti adresten siler, host/admin kaydını temizler ve lobiyi çizer', async () => {
    installFetch(mock)
    setSession('host', 'shk_leak', 'g0')
    setSession('admin', 'adm_leak')
    window.history.replaceState(null, '', '/display#t=good-ticket')
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Katılmak için' })).toBeInTheDocument()
    expect(screen.getByText('1 / 2 grup bağlandı')).toBeInTheDocument()
    expect(window.location.hash).toBe('')
    expect(mock.calls[0]).toContain('/display/claim')
    expect(mock.calls.some((c) => c.includes('Bearer sdk_new'))).toBe(true)
    expect(getToken('display')).toBe('sdk_new')
    expect(sessionStorage.getItem('sorla.session.host')).toBeNull()
    expect(sessionStorage.getItem('sorla.session.admin')).toBeNull()
  })

  it('canlı akışta revoked gelirse oturum bulunamadı ekranına düşer', async () => {
    mock.events = 'revoked'
    installFetch(mock)
    setSession('display', 'old-key')
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Bu ekran için oturum bulunamadı' })).toBeInTheDocument()
    expect(getToken('display')).toBeNull()
  })

  it('sunucu hatasında teknik ayrıntı göstermeden sorun ekranı çıkar', async () => {
    mock.stateStatus = 500
    installFetch(mock)
    window.history.replaceState(null, '', '/display#t=t1')
    renderPage()
    // Hata ekranı, iki kısa yineleme de (en çok ~1,1 sn) düşünce çıkar.
    expect(await screen.findByRole('heading', { level: 1, name: 'Bir sorun oluştu' }, { timeout: 3_000 })).toBeInTheDocument()
    expect(screen.queryByText(/internal_error/)).not.toBeInTheDocument()
    // Geçici hatada token saklanır: F5 sonrası adres çubuğunda bilet olmasa da ekran bağlanabilir.
    expect(getToken('display')).toBe('sdk_new')
  })

  it('akış açıkken durum çekimi hata alırsa yedek yoklamayla kendini toparlar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mock.stateStatus = 500
      installFetch(mock)
      setSession('display', 'old-key')
      renderPage()
      expect(await screen.findByRole('heading', { level: 1, name: 'Bir sorun oluştu' }, { timeout: 3_000 })).toBeInTheDocument()
      mock.stateStatus = 200
      await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS)
      expect(await screen.findByRole('heading', { level: 1, name: 'Katılmak için' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('ses açılamasa da Başlat katmanı tıklamayla kapanır', async () => {
    installFetch(mock)
    setSession('display', 'old-key')
    renderPage()
    const button = await screen.findByRole('button', { name: 'Başlat' })
    button.click()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })
  it('aynı sekmeye yeni #t= yapıştırılınca sayfayı yeniler', async () => {
    installFetch({ stateStatus: 200, events: 'open', calls: [] })
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Bu ekran için oturum bulunamadı' })).toBeInTheDocument()
    const reload = vi.fn()
    const real = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { hash: '#t=sdt_new', reload } })
    try {
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      expect(reload).toHaveBeenCalledOnce()
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: real })
    }
  })
})
