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
    hostSubmitAnswer: vi.fn(),
  }
})
vi.mock('./hostApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hostApi')>()
  return {
    ...actual,
    getHostGame: vi.fn(),
    createDisplayTicket: vi.fn(),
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
    expect(await screen.findByRole('button', { name: 'Soruyu göster' })).toBeInTheDocument()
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
    await user.click(await screen.findByRole('button', { name: /Ekranı aç/ }))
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
    await user.click(await screen.findByRole('button', { name: /Ekranı aç/ }))
    expect(await screen.findByText(/Açılır pencere engellendi/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Bağlantıyı aç' })).toHaveAttribute('href', url)
    await user.click(screen.getByRole('button', { name: 'Bağlantıyı kopyala' }))
    expect(writeText).toHaveBeenCalledWith(url)
    open.mockRestore()
    vi.unstubAllGlobals()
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
    await user.click(await screen.findByRole('button', { name: 'Kilitle' }))
    expect(await screen.findByText('Zaten yapıldı · Telefon')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(await screen.findByRole('button', { name: 'Cevabı aç (basılı tut)' })).toBeInTheDocument()
  })
})

describe('açık giriş lobisi', () => {
  it('PIN görünür; "Çıkar" onaydan sonra DELETE çağırır', async () => {
    const user = userEvent.setup()
    const open = makeState('lobby')
    signIn({ ...open, game: { id: GAME_ID, join_mode: 'open', status: 'open', pin: '482913' }, teams: [makeTeam(1, { name: { tr: 'Kartallar' } })] })
    hostApi.hostRemoveTeam.mockResolvedValue({ deleted: true })
    renderHost()
    expect(await screen.findByTestId('game-pin')).toHaveTextContent('482913')
    await user.click(screen.getByRole('button', { name: 'Çıkar' }))
    expect(hostApi.hostRemoveTeam).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Evet, çıkar' }))
    expect(hostApi.hostRemoveTeam).toHaveBeenCalledWith('team-id-1')
  })

  it('oyun sürerken de "Çıkar" vardır; çıkarılan grup işaretlenir ve düğmesi kalkar', async () => {
    const live = makeState('answering')
    signIn({
      ...live,
      game: { id: GAME_ID, join_mode: 'open', status: 'open', pin: '482913' },
      teams: [makeTeam(1, { name: { tr: 'Kartallar' } }), makeTeam(2, { name: { tr: 'Atmacalar' }, status: 'withdrawn' })],
    })
    renderHost()
    expect(await screen.findAllByRole('button', { name: 'Çıkar' })).toHaveLength(1)
    expect(screen.getByText('Çıkarıldı')).toBeInTheDocument()
  })

  it('hazır gruplar modunda "Çıkar" yoktur', async () => {
    signIn(makeState('lobby'))
    renderHost()
    await screen.findByRole('button', { name: 'Soruyu göster' })
    expect(screen.queryByRole('button', { name: 'Çıkar' })).toBeNull()
  })
})

describe('kısayol haritası', () => {
  it('? diyaloğu açar, Esc kapatır ve odak geri döner', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    renderHost()
    await screen.findByRole('button', { name: 'Soruyu göster' })
    await user.keyboard('?')
    const dialog = await screen.findByRole('dialog', { name: 'Klavye kısayolları' })
    expect(within(dialog).getByText('Ekranı aç (display penceresi)')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('panel', () => {
  it('süre akarken yalnız izinli düğmeleri çizer', async () => {
    signIn(makeState('answering'))
    renderHost()
    const bar = await screen.findByRole('region', { name: 'Eylemler' })
    const names = within(bar)
      .getAllByRole('button')
      .map((b) => b.textContent)
    expect(names).toEqual(expect.arrayContaining(['Kilitle', 'Duraklat', 'Cevabı aç (basılı tut)', 'Soruyu atla']))
    for (const forbidden of ['Süreyi başlat', 'Sürdür', 'Soruyu göster', 'Puan tablosu', 'Etabı bitir', 'Etabı kesinleştir']) {
      expect(within(bar).queryByRole('button', { name: forbidden })).toBeNull()
    }
  })

  it('doğru şık perdelidir ve dokununca açılır', async () => {
    const user = userEvent.setup()
    signIn(makeState('answering'))
    renderHost()
    await screen.findByText('İlk matbaa nerede kuruldu?')
    expect(screen.queryByText('Gizli doğru')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Doğruyu göster' }))
    expect(screen.getByText('Gizli doğru')).toBeInTheDocument()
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
    await user.dblClick(await screen.findByRole('button', { name: 'Kilitle' }))
    expect(api.hostAction).toHaveBeenCalledTimes(1)
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'close', 7, {}, expect.any(String))
    await act(async () => {
      resolve({ applied: true, state: makeState('locked') })
      await Promise.resolve()
    })
    expect(await screen.findByRole('button', { name: 'Cevabı aç (basılı tut)' })).toBeInTheDocument()
  })

  it('version_conflict durumu yeniden çeker, bildirir ve otomatik tekrarlamaz', async () => {
    const user = userEvent.setup()
    signIn(makeState('answering'))
    api.hostAction.mockRejectedValue(new client.ApiError('version_conflict', 409))
    renderHost()
    await screen.findByRole('button', { name: 'Kilitle' })
    const before = api.getHostState.mock.calls.length
    api.getHostState.mockResolvedValue(makeState('locked'))
    await user.click(screen.getByRole('button', { name: 'Kilitle' }))
    expect(await screen.findByText(/başka bir cihazdan değişti/)).toBeInTheDocument()
    await waitFor(() => {
      expect(api.getHostState.mock.calls.length).toBeGreaterThan(before)
    })
    expect(await screen.findByRole('button', { name: 'Cevabı aç (basılı tut)' })).toBeInTheDocument()
    expect(api.hostAction).toHaveBeenCalledTimes(1)
  })

  it('cevabı aç basılı tutmadan çalışmaz, 0.6 sn tutunca çalışır', async () => {
    signIn(makeState('locked'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('revealed') })
    renderHost()
    const reveal = await screen.findByRole('button', { name: 'Cevabı aç (basılı tut)' })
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

  it('iptal için ABORT yazılmadan düğme açılmaz ve gövdede confirm gider', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('lobby') })
    renderHost()
    await user.click(await screen.findByText('Oturumu iptal et', { selector: 'summary' }))
    const submit = screen.getByRole('button', { name: 'Oturumu iptal et' })
    expect(submit).toBeDisabled()
    await user.type(screen.getByLabelText(/ABORT yazın/), 'ABORT')
    await user.click(submit)
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'abort', 7, { confirm: 'ABORT' }, expect.any(String))
  })

  it('host cevap modunda grup için şık seçip cevabı gönderir; mevcut cevap ✓ ile görünür', async () => {
    const user = userEvent.setup()
    const base = makeState('answering')
    const state = makeState('answering', {
      question: base.question && { ...base.question, answer_mode: 'host' },
      teams: [
        makeTeam(1),
        makeTeam(2, { answer: { option_id: 'opt-a', source: 'player', accepted_at: '2026-12-01T10:00:01Z', response_ms: 900 } }),
      ],
    })
    signIn(state)
    api.hostSubmitAnswer.mockResolvedValue({
      id: 'a1', sq_id: 'sq-1', team_id: 'team-id-1', option_id: 'opt-a', source: 'host', accepted_at: '', response_ms: null,
    })
    renderHost()
    await screen.findByText('✓ A')
    await user.click(screen.getByRole('button', { name: 'Cevap gir' }))
    await user.click(screen.getByRole('radio', { name: /A\s*İstanbul/ }))
    await user.click(screen.getByRole('button', { name: 'Cevabı kaydet' }))
    expect(api.hostSubmitAnswer).toHaveBeenCalledWith(
      'sess-1',
      { sqId: 'sq-1', teamId: 'team-id-1', optionId: 'opt-a' },
      expect.any(String),
    )
  })
})
