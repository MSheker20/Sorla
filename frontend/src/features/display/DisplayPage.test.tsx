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

  it('geçersiz anahtarda (401) oturum bulunamadı gösterir ve anahtarı saklamaz', async () => {
    mock.stateStatus = 401
    installFetch(mock)
    window.history.replaceState(null, '', '/display#k=bad-key')
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Bu ekran için oturum bulunamadı' })).toBeInTheDocument()
    expect(getToken('display')).toBeNull()
    expect(window.location.hash).toBe('')
  })

  it('geçerli anahtarla bağlanır, anahtarı adresten siler ve lobiyi çizer', async () => {
    installFetch(mock)
    window.history.replaceState(null, '', '/display#k=good-key')
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Katılmak için' })).toBeInTheDocument()
    expect(screen.getByText('1 / 2 grup bağlandı')).toBeInTheDocument()
    expect(window.location.hash).toBe('')
    expect(mock.calls[0]).toContain('Bearer good-key')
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
    window.history.replaceState(null, '', '/display#k=k1')
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Bir sorun oluştu' })).toBeInTheDocument()
    expect(screen.queryByText(/internal_error/)).not.toBeInTheDocument()
    // Geçici hatada anahtar saklanır: F5 sonrası adres çubuğunda olmasa da ekran bağlanabilir.
    expect(getToken('display')).toBe('k1')
  })

  it('akış açıkken durum çekimi hata alırsa yedek yoklamayla kendini toparlar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mock.stateStatus = 500
      installFetch(mock)
      setSession('display', 'old-key')
      renderPage()
      expect(await screen.findByRole('heading', { level: 1, name: 'Bir sorun oluştu' })).toBeInTheDocument()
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
})
