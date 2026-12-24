import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { HostState, StageTeam } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import HostPage from '@/routes/HostPage'

import * as hostApiModule from './hostApi'
import { GAME_ID, makeGameOverview, makeState } from './hostFixtures'
import { nextStageTeamIds, stageEditMode } from './hostLogic'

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
    getStageTeams: vi.fn(),
    putStageTeams: vi.fn(),
    withdrawStageTeam: vi.fn(),
    getTeamDevices: vi.fn(),
    revokeTeamDevice: vi.fn(),
    hostRemoveTeams: vi.fn(),
    hostSetJoinClosed: vi.fn(),
    hostDecideRejoin: vi.fn(),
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

function renderHost(): void {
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
}

/** Menü "Düzelt ve ayarlar" çekmecesindedir (M). */
async function openPanel(): Promise<void> {
  await screen.findByTestId('primary-action')
  fireEvent.keyDown(document.body, { key: 'm' })
}
async function openActions(): Promise<HTMLElement> {
  await openPanel()
  return screen.findByRole('button', { name: 'Grup işlemleri' })
}

function signIn(state: HostState): void {
  setSession('host', 'shk_test', GAME_ID)
  api.getHostState.mockResolvedValue(state)
}

const gameTeams = ['g1', 'g2', 'g3'].map((id, i) => ({ id, number: i + 1, name: `Takım ${id}`, color: 'c', shape: 's', fill: 'f' }))
const row = (teamId: string, position: number, over: Partial<StageTeam> = {}): StageTeam => ({
  id: `st-${teamId}`,
  stage_id: 'stage-1',
  team_id: teamId,
  position,
  status: 'active',
  entry: 'manual',
  final_rank: null,
  team: { id: teamId, name: { tr: `Takım ${teamId}`, en: `Team ${teamId}` }, color: 'c', shape: 's', fill: 'f' },
  ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  clearSession('host')
  api.getHostScoreEvents.mockResolvedValue([])
  hostApi.getHostGame.mockResolvedValue(
    makeGameOverview({
      stages: [
        { id: 'stage-1', title: 'Eleme', status: 'live', advance_count: 2, carry_points: false, question_count: 3 },
        { id: 'stage-2', title: 'Final', status: 'pending', advance_count: null, carry_points: false, question_count: 3 },
      ],
      teams: gameTeams,
    }),
  )
  hostApi.getStageTeams.mockImplementation((id) =>
    Promise.resolve(id === 'stage-1' ? [row('g1', 0), row('g2', 1)] : [row('g1', 0, { stage_id: 'stage-2' })]),
  )
})
afterEach(() => {
  clearSession('host')
})

describe('hostLogic etap grupları', () => {
  it('düzenleme kipi ve PUT listesi', () => {
    const s = makeState('lobby').session
    expect(stageEditMode({ id: 'x', status: 'pending' }, s)).toBe('replace')
    expect(stageEditMode({ id: 'stage-1', status: 'live' }, s)).toBe('append')
    expect(stageEditMode({ id: 'stage-1', status: 'live' }, makeState('answering').session)).toBe('none')
    const rows = [row('g1', 0, { entry: 'advanced' }), row('g2', 1), row('g3', 2, { status: 'withdrawn' })]
    expect(nextStageTeamIds(rows, ['g1', 'g2', 'g3'], new Set(['g3']), 'replace')).toEqual(['g1'])
    expect(nextStageTeamIds(rows, ['g1', 'g2', 'g3'], new Set(), 'append')).toEqual(['g1', 'g2'])
  })
})

describe('Grup işlemleri menüsü', () => {
  it('klavyeyle açılır, oklarla gezilir, Esc odağı düğmeye döndürür', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    renderHost()
    const trigger = await openActions()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    trigger.focus()
    await user.keyboard('{ArrowDown}')
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const items = screen.getAllByRole('menuitem')
    expect(items).toHaveLength(4)
    expect(items[0]).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(items[1]).toHaveFocus()
    await user.keyboard('{End}')
    expect(items[3]).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(items[0]).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('açık giriş modunda menü çizilmez', async () => {
    const state = makeState('lobby')
    signIn({ ...state, game: { ...state.game, join_mode: 'open' } })
    renderHost()
    await openPanel()
    expect(screen.queryByRole('button', { name: 'Grup işlemleri' })).toBeNull()
  })

  it('Enter ile diyalog açılır; kapanınca odak Grup işlemleri düğmesine döner', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    renderHost()
    const trigger = await openActions()
    trigger.focus()
    await user.keyboard('{ArrowDown}{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Etap grupları' })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument()
    })
    expect(trigger).toHaveFocus()
  })
})

describe('etap grupları', () => {
  async function openStageTeams(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
    renderHost()
    const trigger = await openActions()
    await user.click(trigger)
    await user.click(screen.getByRole('menuitem', { name: /Etap grupları/ }))
    return screen.findByRole('dialog', { name: 'Etap grupları' })
  }

  it('açık oturumda yalnız ekleme: mevcutlar kilitli, yeni grup sona eklenir', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    hostApi.putStageTeams.mockResolvedValue([])
    const dialog = await openStageTeams(user)
    const g1 = await within(dialog).findByRole('checkbox', { name: /Takım g1/ })
    await waitFor(() => {
      expect(g1).toBeChecked()
    })
    expect(g1).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: /Takım g3/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    expect(hostApi.putStageTeams).toHaveBeenCalledWith('stage-1', ['g1', 'g2', 'g3'])
  })

  it('pending etapta tam değiştirme: işaret kaldırılan grup gövdeden düşer', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    hostApi.putStageTeams.mockResolvedValue([])
    const dialog = await openStageTeams(user)
    await user.selectOptions(await within(dialog).findByLabelText('Etap'), 'stage-2')
    const g1 = await within(dialog).findByRole('checkbox', { name: /Takım g1/ })
    await waitFor(() => {
      expect(g1).toBeChecked()
    })
    await user.click(g1)
    await user.click(within(dialog).getByRole('checkbox', { name: /Takım g2/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    expect(hostApi.putStageTeams).toHaveBeenCalledWith('stage-2', ['g2'])
  })

  it('sunucu hatası etap_not_editable çevrilmiş gösterilir', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    hostApi.putStageTeams.mockRejectedValue(new client.ApiError('stage_not_editable', 409))
    const dialog = await openStageTeams(user)
    await user.click(await within(dialog).findByRole('checkbox', { name: /Takım g3/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Bu etap artık düzenlenemez.')
  })
})

describe('grup çekme', () => {
  it('neden olmadan çekilemez; neden kırpılıp etap ve grupla gönderilir', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    hostApi.withdrawStageTeam.mockResolvedValue({})
    renderHost()
    await user.click(await openActions())
    await user.click(screen.getByRole('menuitem', { name: /Grubu etaptan çek/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Grubu etaptan çek' })
    const submit = within(dialog).getByRole('button', { name: 'Çek' })
    await within(dialog).findByRole('option', { name: 'Takım g2' })
    expect(submit).toBeDisabled()
    await user.type(within(dialog).getByLabelText(/Neden/), '   ')
    expect(submit).toBeDisabled()
    await user.selectOptions(within(dialog).getByLabelText('Grup'), 'g2')
    await user.type(within(dialog).getByLabelText(/Neden/), ' çok geç geldi ')
    await user.click(submit)
    expect(hostApi.withdrawStageTeam).toHaveBeenCalledWith('stage-1', 'g2', 'çok geç geldi')
  })
})

describe('açık girişte katılım ve toplu çıkarma', () => {
  function openGame(joinClosed: boolean): HostState {
    const state = makeState('lobby')
    return { ...state, game: { ...state.game, join_mode: 'open', pin: '482913', join_closed: joinClosed } }
  }

  it('lobide katılımı kapatır; kapalıyken durum yazar ve açma düğmesi çıkar', async () => {
    const user = userEvent.setup()
    hostApi.hostSetJoinClosed.mockResolvedValue({ closed: true })
    signIn(openGame(false))
    renderHost()
    const close = await screen.findByRole('button', { name: 'Katılımı kapat' })
    api.getHostState.mockResolvedValue(openGame(true))
    await user.click(close)
    expect(hostApi.hostSetJoinClosed).toHaveBeenCalledWith(true)
    expect(await screen.findByRole('button', { name: 'Katılımı aç' })).toBeInTheDocument()
    expect(screen.getByText('Katılım kapalı, yeni grup giremez.')).toBeInTheDocument()
  })

  it('başka telefondan dönüş isteği görünür ve onaylanır; kopan grup "bağlantı yok" yazar', async () => {
    const user = userEvent.setup()
    hostApi.hostDecideRejoin.mockResolvedValue({})
    const base = openGame(false)
    const [first, ...rest] = base.teams
    if (first === undefined) throw new Error('grup yok')
    const state = { ...base, teams: [{ ...first, offline: true }, ...rest], rejoins: [{ id: 'r1', team_id: first.id }] }
    signIn(state)
    renderHost()
    expect(await screen.findByText(/başka telefondan dönmek istiyor/)).toBeInTheDocument()
    expect(screen.getByText('Eski telefonu bağlı değil.')).toBeInTheDocument()
    expect(screen.getByText('bağlantı yok')).toBeInTheDocument()
    api.getHostState.mockResolvedValue({ ...state, rejoins: [] })
    await user.click(screen.getByRole('button', { name: 'Onayla' }))
    expect(hostApi.hostDecideRejoin).toHaveBeenCalledWith('r1', true)
    await waitFor(() => {
      expect(screen.queryByText(/başka telefondan dönmek istiyor/)).not.toBeInTheDocument()
    })
  })

  it('tümünü seçip onayla çıkarır; onaysız istek atılmaz', async () => {
    const user = userEvent.setup()
    hostApi.hostRemoveTeams.mockResolvedValue({ removed: 2 })
    const state = openGame(false)
    signIn(state)
    renderHost()
    await user.click(await screen.findByRole('button', { name: 'Grupları çıkar…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Grupları çıkar' })
    expect(within(dialog).getByRole('button', { name: '0 grubu çıkar' })).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Tümünü seç' }))
    await user.click(within(dialog).getByRole('button', { name: '2 grubu çıkar' }))
    expect(hostApi.hostRemoveTeams).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Evet, çıkar' }))
    expect(hostApi.hostRemoveTeams).toHaveBeenCalledWith(state.teams.map((tm) => tm.id))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })
})

describe('grup cihazları', () => {
  it('seçilen grubun cihazları listelenir; onaylı çıkarma o cihazı iptal eder', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    hostApi.getTeamDevices.mockImplementation((teamId) =>
      Promise.resolve(teamId === 'team-id-1' ? [{ id: '3f2a9c10-0000-4000-8000-000000000001', label: null, last_seen_at: '2026-12-16T10:05:00Z' }] : []),
    )
    hostApi.revokeTeamDevice.mockResolvedValue({})
    renderHost()
    await user.click(await openActions())
    await user.click(screen.getByRole('menuitem', { name: /Grup cihazları/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Grup cihazları' })
    expect(await within(dialog).findByText('Cihaz 3F2A')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Çıkar' }))
    await user.click(within(dialog).getByRole('button', { name: 'Evet, çıkar' }))
    expect(hostApi.revokeTeamDevice).toHaveBeenCalledWith('team-id-1', '3f2a9c10-0000-4000-8000-000000000001')
    await user.selectOptions(within(dialog).getByLabelText('Grup'), 'team-id-2')
    expect(await within(dialog).findByText('Bu grupta bağlı cihaz yok.')).toBeInTheDocument()
  })
})
