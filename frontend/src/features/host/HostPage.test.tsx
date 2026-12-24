import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { clearSession, getToken, setSession } from '@/api/session'
import type { HostState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import HostPage from '@/routes/HostPage'

import { GAME_ID, makeGameOverview, makeState, makeTeam } from './hostFixtures'
import * as hostApiModule from './hostApi'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return {
    ...actual,
    hostLogout: vi.fn(),
    getHostState: vi.fn(),
    getHostScoreEvents: vi.fn(),
    hostAction: vi.fn(),
  }
})
vi.mock('./hostApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hostApi')>()
  return {
    ...actual,
    getHostGame: vi.fn(),
    createDisplayTicket: vi.fn(),
    listDisplaySessions: vi.fn(),
    revokeDisplaySession: vi.fn(),
    hostRemoveTeam: vi.fn(),
    hostContinueFromAdmin: vi.fn(),
  }
})
vi.mock('@/lib/sse', () => ({
  startSse: (opts: { onOpen?: () => void }) => {
    opts.onOpen?.()
    return () => undefined
  },
}))

const api = vi.mocked(client)
const hostApi = vi.mocked(hostApiModule)

function renderHost() {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/host/${GAME_ID}`]}>
          <Routes>
            <Route path="host/:gameId" element={<HostPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return qc
}

function signIn(state: HostState): void {
  setSession('host', 'shk_test', GAME_ID)
  api.getHostState.mockResolvedValue(state)
}

beforeEach(() => {
  vi.clearAllMocks()
  clearSession('host')
  api.getHostScoreEvents.mockResolvedValue([])
  hostApi.getHostGame.mockResolvedValue(makeGameOverview())
  hostApi.listDisplaySessions.mockResolvedValue([])
})
afterEach(() => {
  clearSession('host')
  vi.useRealTimers()
})

describe('yetki', () => {
  it('oturum yoksa giriş alanı olmayan "yetki yok" ekranı çıkar', async () => {
    renderHost()
    expect(await screen.findByRole('heading', { name: 'Bu cihazın kumanda yetkisi yok' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/PIN/)).toBeNull()
  })

  it('başka oyunun host oturumu bu oyun için geçerli sayılmaz', async () => {
    setSession('host', 'shk_other', 'baska-oyun')
    renderHost()
    expect(await screen.findByRole('heading', { name: 'Bu cihazın kumanda yetkisi yok' })).toBeInTheDocument()
  })

  it('admin oturumu varsa "Stüdyodan devam et" yeni host oturumu açar', async () => {
    const user = userEvent.setup()
    setSession('admin', 'adm_t')
    hostApi.hostContinueFromAdmin.mockImplementation((id) => {
      setSession('host', 'shk_new', id)
      return Promise.resolve()
    })
    api.getHostState.mockResolvedValue(makeState('lobby'))
    renderHost()
    await user.click(await screen.findByRole('button', { name: 'Stüdyodan devam et' }))
    expect(hostApi.hostContinueFromAdmin).toHaveBeenCalledWith(GAME_ID)
    expect(await screen.findByRole('button', { name: 'İlk soruyu göster' })).toBeInTheDocument()
    expect(getToken('host')).toBe('shk_new')
    clearSession('admin')
  })
})

describe('Ekranı aç', () => {
  const url = 'https://sorla.example/display#t=tkt'
  const ticket = { ticket: 'tkt', display_url: url, expires_at: new Date(Date.now() + 300_000).toISOString() }

  it('window.open tıklamada eşzamanlı çağrılır; pencere display adresine yönlenir ve oturum kopyası silinir', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    const popup = { closed: false, opener: {}, location: { replace: vi.fn() }, sessionStorage: window.sessionStorage }
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window)
    hostApi.createDisplayTicket.mockResolvedValue(ticket)
    renderHost()
    await user.click(await screen.findByTestId('display-chip'))
    await user.click(await screen.findByRole('button', { name: 'Bu bilgisayarda aç' }))
    expect(open).toHaveBeenCalledWith('about:blank', 'sorla-display')
    await waitFor(() => {
      expect(popup.location.replace).toHaveBeenCalledWith(url)
    })
    expect(popup.opener).toBeNull()
    expect(sessionStorage.getItem('sorla.session.host')).toBeNull()
    open.mockRestore()
  })

  it('pencere engellenirse bağlantı ve "Bağlantıyı kopyala" gösterilir', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText)
    hostApi.createDisplayTicket.mockResolvedValue(ticket)
    renderHost()
    await user.click(await screen.findByTestId('display-chip'))
    await user.click(await screen.findByRole('button', { name: 'Bu bilgisayarda aç' }))
    expect(await screen.findByText(/Tarayıcı pencereyi engelledi/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Bağlantıyı aç' })).toHaveAttribute('href', url)
    await user.click(screen.getByRole('button', { name: 'Bağlantıyı kopyala' }))
    expect(writeText).toHaveBeenCalledWith(url)
    open.mockRestore()
    vi.unstubAllGlobals()
  })

  it('başka cihaz için bağlantı ve QR üretir; yeni ekran bağlanınca pencere kapanır ve haber verir', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    const open = vi.spyOn(window, 'open')
    const display = { id: 'd1', label: 'Salon', connected: true, created_at: '', last_seen_at: null }
    hostApi.listDisplaySessions.mockResolvedValue([display])
    hostApi.createDisplayTicket.mockResolvedValue(ticket)
    renderHost()
    await user.click(await screen.findByTestId('display-chip'))
    expect(await screen.findByRole('button', { name: 'Ekranı kapat: Salon' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Başka cihaz için bağlantı oluştur' }))
    expect(await screen.findByLabelText('Yansıtma ekranı bağlantısı')).toHaveValue(url)
    expect(screen.getByRole('img', { name: /QR/ })).toBeInTheDocument()
    expect(open).not.toHaveBeenCalled()
    // Zaten bağlı olan ekran bağlantıyı "kullanılmış" yapmaz; yenisi yapar.
    expect(screen.getByRole('dialog', { name: 'Yansıtma ekranı' })).toBeInTheDocument()
    hostApi.listDisplaySessions.mockResolvedValue([display, { ...display, id: 'd2' }])
    expect(await screen.findByText('Yansıtma ekranı bağlandı.', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    open.mockRestore()
  })
})

describe('çakışma', () => {
  it('applied:false hata değil "Zaten yapıldı" bilgi notudur ve durum güncellenir', async () => {
    const user = userEvent.setup()
    signIn(makeState('answering'))
    api.hostAction.mockResolvedValue({
      applied: false,
      last_transition: { action: 'close', at: '2026-12-01T10:00:02Z', host_session_label: 'Telefon' },
      state: makeState('locked'),
    })
    renderHost()
    await user.click(await screen.findByRole('button', { name: 'Cevapları kilitle' }))
    expect(await screen.findByText('Zaten yapıldı · Telefon')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(await screen.findByRole('button', { name: 'Cevabı aç' })).toBeInTheDocument()
  })
})

describe('açık giriş lobisi', () => {
  it('PIN görünür; "Grubu çıkar" onaydan sonra DELETE çağırır', async () => {
    const user = userEvent.setup()
    const open = makeState('lobby')
    signIn({ ...open, game: { id: GAME_ID, join_mode: 'open', status: 'open', pin: '482913', join_closed: false }, teams: [makeTeam(1, { name: { tr: 'Kartallar' } })] })
    hostApi.hostRemoveTeam.mockResolvedValue({ deleted: true })
    renderHost()
    expect(await screen.findByTestId('game-pin')).toHaveTextContent('482913')
    await user.click(screen.getByRole('button', { name: 'Kartallar' }))
    await user.click(screen.getByRole('button', { name: 'Grubu çıkar' }))
    expect(hostApi.hostRemoveTeam).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Evet, çıkar' }))
    expect(hostApi.hostRemoveTeam).toHaveBeenCalledWith('team-id-1')
  })

  it('oyun sürerken de "Grubu çıkar" vardır; çıkarılan grup işaretlenir ve düğmesi kalkar', async () => {
    const user = userEvent.setup()
    const live = makeState('answering')
    signIn({
      ...live,
      game: { id: GAME_ID, join_mode: 'open', status: 'open', pin: '482913', join_closed: false },
      teams: [makeTeam(1, { name: { tr: 'Kartallar' } }), makeTeam(2, { name: { tr: 'Atmacalar' }, status: 'withdrawn' })],
    })
    renderHost()
    expect(await screen.findByText('Çıkarıldı')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Kartallar' }))
    expect(screen.getByRole('button', { name: 'Grubu çıkar' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Atmacalar' }))
    expect(screen.queryByRole('button', { name: 'Grubu çıkar' })).toBeNull()
  })

  it('hazır gruplar modunda "Grubu çıkar" yoktur', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    renderHost()
    await screen.findByRole('button', { name: 'İlk soruyu göster' })
    await user.click(screen.getByRole('button', { name: 'Grup 1' }))
    expect(screen.getByRole('button', { name: 'Puan ver ya da düş' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Grubu çıkar' })).toBeNull()
  })
})

describe('kısayol haritası', () => {
  it('? diyaloğu açar, Esc kapatır ve odak geri döner', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    renderHost()
    await screen.findByRole('button', { name: 'İlk soruyu göster' })
    await user.keyboard('?')
    const dialog = await screen.findByRole('dialog', { name: 'Klavye kısayolları' })
    const current = within(dialog).getByRole('region', { name: 'Şu an çalışan kısayollar' })
    expect(current).toHaveTextContent('Boşlukİlk soruyu göster')
    expect(current).not.toHaveTextContent('Duraklat')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('panel', () => {
  it('süre akarken yalnız izinli eylemleri çizer; menüdekiler "Diğer eylemler" altındadır', async () => {
    const user = userEvent.setup()
    signIn(makeState('answering'))
    renderHost()
    const bar = await screen.findByRole('region', { name: 'Kumanda' })
    const names = within(bar)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent)
    expect(names).toEqual(['DuraklatP', '+10 sn+', 'Diğer eylemler', 'Cevapları kilitle'])
    await user.click(within(bar).getByRole('button', { name: 'Diğer eylemler' }))
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['+30 sn', '+60 sn', 'Kilitlemeden cevabı aç'])
  })

  it('doğru şık perdelidir ve dokununca açılır', async () => {
    const user = userEvent.setup()
    signIn(makeState('answering'))
    renderHost()
    await screen.findByText('İlk matbaa nerede kuruldu?')
    expect(screen.queryByText(/^✓ ?Doğru$/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Doğru cevabı göster' }))
    expect(screen.getByText(/^✓ ?Doğru$/)).toBeInTheDocument()
  })

  it('çift tıklamada tek istek gider ve from_version gönderilir', async () => {
    const user = userEvent.setup()
    signIn(makeState('answering'))
    let resolve: (v: { applied: boolean; state: HostState }) => void = () => undefined
    api.hostAction.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    renderHost()
    await user.dblClick(await screen.findByRole('button', { name: 'Cevapları kilitle' }))
    expect(api.hostAction).toHaveBeenCalledTimes(1)
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'close', 7, {}, expect.any(String))
    await act(async () => {
      resolve({ applied: true, state: makeState('locked') })
      await Promise.resolve()
    })
    expect(await screen.findByRole('button', { name: 'Cevabı aç' })).toBeInTheDocument()
  })

  it('version_conflict durumu yeniden çeker, bildirir ve otomatik tekrarlamaz', async () => {
    const user = userEvent.setup()
    signIn(makeState('answering'))
    api.hostAction.mockRejectedValue(new client.ApiError('version_conflict', 409))
    renderHost()
    await screen.findByRole('button', { name: 'Cevapları kilitle' })
    const before = api.getHostState.mock.calls.length
    api.getHostState.mockResolvedValue(makeState('locked'))
    await user.click(screen.getByRole('button', { name: 'Cevapları kilitle' }))
    expect(await screen.findByText(/başka bir cihazdan değişti/)).toBeInTheDocument()
    await waitFor(() => {
      expect(api.getHostState.mock.calls.length).toBeGreaterThan(before)
    })
    expect(await screen.findByRole('button', { name: 'Cevabı aç' })).toBeInTheDocument()
    expect(api.hostAction).toHaveBeenCalledTimes(1)
  })

  it('cevabı aç basılı tutmadan çalışmaz, 0.6 sn tutunca çalışır', async () => {
    signIn(makeState('locked'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('revealed') })
    renderHost()
    const reveal = await screen.findByRole('button', { name: 'Cevabı aç' })
    vi.useFakeTimers()
    fireEvent.pointerDown(reveal)
    act(() => {
      vi.advanceTimersByTime(300)
    })
    fireEvent.pointerUp(reveal)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(api.hostAction).not.toHaveBeenCalled()
    fireEvent.pointerDown(reveal)
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'reveal', 7, {}, expect.any(String))
  })

  it('oyunu bitirme iki seçenek sunar; lobide yalnız sonuçsuz kapatma vardır', async () => {
    const user = userEvent.setup()
    const finish = vi.spyOn(hostApi, 'hostFinishGame').mockResolvedValue({})
    signIn(makeState('answering'))
    renderHost()
    await screen.findByTestId('primary-action')
    await user.keyboard('m')
    await user.click(await screen.findByRole('button', { name: 'Oyunu bitir' }))
    const dialog = screen.getByRole('dialog', { name: 'Oyun nasıl bitsin?' })
    expect(within(dialog).getByRole('button', { name: /Sonuçsuz kapat/ })).toBeInTheDocument()
    expect(finish).not.toHaveBeenCalled()
    api.getHostState.mockResolvedValue(makeState('lobby'))
    await user.click(within(dialog).getByRole('button', { name: /Sonuçları göster/ }))
    expect(finish).toHaveBeenCalledWith(true)
    await screen.findByRole('button', { name: 'İlk soruyu göster' })
    if (screen.queryByRole('button', { name: 'Oyunu bitir' }) === null) await user.keyboard('m')
    await user.click(await screen.findByRole('button', { name: 'Oyunu bitir' }))
    expect(screen.queryByRole('button', { name: /Sonuçları göster/ })).toBeNull()
  })
})
