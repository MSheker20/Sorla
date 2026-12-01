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

import { COMP_ID, makeState, makeTeam } from './hostFixtures'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return {
    ...actual,
    getHostPublic: vi.fn(),
    hostLogin: vi.fn(),
    hostLogout: vi.fn(),
    getHostState: vi.fn(),
    getHostCompetition: vi.fn(),
    getHostScoreEvents: vi.fn(),
    hostAction: vi.fn(),
    hostSubmitAnswer: vi.fn(),
  }
})
vi.mock('@/lib/sse', () => ({
  startSse: (opts: { onOpen?: () => void }) => {
    opts.onOpen?.()
    return () => undefined
  },
}))

const api = vi.mocked(client)

function renderHost() {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/host/${COMP_ID}`]}>
          <Routes>
            <Route path="host/:competitionId" element={<HostPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return qc
}

function signIn(state: HostState): void {
  setSession('host', 'shk_test', COMP_ID)
  api.getHostState.mockResolvedValue(state)
}

beforeEach(() => {
  vi.clearAllMocks()
  clearSession('host')
  api.getHostPublic.mockResolvedValue({ title: 'Okullar Yarışması', theme: null, host_pin_set: true })
  api.getHostScoreEvents.mockResolvedValue([])
  api.getHostCompetition.mockResolvedValue({ competition: { id: COMP_ID }, stages: [], teams: [] })
})
afterEach(() => {
  clearSession('host')
  vi.useRealTimers()
})

describe('PIN girişi', () => {
  it('oturum yoksa PIN formu çıkar; 6 haneden azında Giriş kapalıdır', async () => {
    const user = userEvent.setup()
    renderHost()
    const submit = await screen.findByRole('button', { name: 'Giriş' })
    expect(submit).toBeDisabled()
    await user.type(screen.getByLabelText('Sunucu PIN\'i'), '12ab34')
    expect(screen.getByLabelText('Sunucu PIN\'i')).toHaveValue('1234')
    expect(submit).toBeDisabled()
    await user.type(screen.getByLabelText('Sunucu PIN\'i'), '56')
    expect(submit).toBeEnabled()
  })

  it('hatalı PIN hata kodunu çevirir ve alanı temizler', async () => {
    const user = userEvent.setup()
    api.hostLogin.mockRejectedValue(new client.ApiError('invalid_pin', 401))
    renderHost()
    await user.type(await screen.findByLabelText('Sunucu PIN\'i'), '482913')
    await user.click(screen.getByRole('button', { name: 'Giriş' }))
    expect(await screen.findByText('PIN hatalı.')).toBeInTheDocument()
    expect(screen.getByLabelText('Sunucu PIN\'i')).toHaveValue('')
  })

  it('423 pin_locked kalan süreyi gösterir ve formu kilitler', async () => {
    const user = userEvent.setup()
    api.hostLogin.mockRejectedValue(new client.ApiError('pin_locked', 423, 872))
    renderHost()
    await user.type(await screen.findByLabelText('Sunucu PIN\'i'), '482913')
    await user.click(screen.getByRole('button', { name: 'Giriş' }))
    expect(await screen.findByText(/Kalan süre 14:32/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Sunucu PIN\'i'), '482913')
    expect(screen.getByRole('button', { name: 'Giriş' })).toBeDisabled()
  })

  it('başarılı girişte panele geçer ve token oturumdadır', async () => {
    const user = userEvent.setup()
    api.hostLogin.mockImplementation((id) => {
      setSession('host', 'shk_new', id)
      return Promise.resolve({ host_token: 'shk_new', expires_at: '2027-01-01T00:00:00Z' })
    })
    api.getHostState.mockResolvedValue(makeState('lobby'))
    renderHost()
    await user.type(await screen.findByLabelText('Sunucu PIN\'i'), '482913')
    await user.click(screen.getByRole('button', { name: 'Giriş' }))
    expect(await screen.findByRole('button', { name: 'Soruyu göster' })).toBeInTheDocument()
    expect(getToken('host')).toBe('shk_new')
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
    expect(await screen.findByRole('alert')).toHaveTextContent('başka bir cihazdan değişti')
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
