import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { HostState, ScoreEvent, StageTeam } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import HostPage from '@/routes/HostPage'

import * as hostApiModule from './hostApi'
import { GAME_ID, makeGameOverview, makeQuestion, makeState, makeTeam } from './hostFixtures'
import { nextStageTeamIds, stageEditMode } from './hostLogic'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return {
    ...actual,
    hostLogout: vi.fn(),
    getHostState: vi.fn(),
    getHostScoreEvents: vi.fn(),
    hostAction: vi.fn(),
    hostSubmitAnswer: vi.fn(),
    hostDeleteAnswer: vi.fn(),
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
const event = (id: string, seq: number, over: Partial<ScoreEvent> = {}): ScoreEvent => ({
  id, seq, team_id: 'team-id-1', sq_id: null, kind: 'manual', delta: 5, reverses_event_id: null, reason: null, actor_type: 'host', created_at: '', ...over,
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

describe('Eylemler menüsü', () => {
  it('klavyeyle açılır, oklarla gezilir, Esc odağı düğmeye döndürür', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    renderHost()
    const trigger = await screen.findByRole('button', { name: /Eylemler/ })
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
    await screen.findByRole('heading', { name: 'Lobi' })
    expect(screen.queryByRole('button', { name: /Eylemler/ })).toBeNull()
  })

  it('Enter ile diyalog açılır; kapanınca odak Eylemler düğmesine döner', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    renderHost()
    const trigger = await screen.findByRole('button', { name: /Eylemler/ })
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
    const trigger = await screen.findByRole('button', { name: /Eylemler/ })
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
    await user.click(await screen.findByRole('button', { name: /Eylemler/ }))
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

describe('grup cihazları', () => {
  it('seçilen grubun cihazları listelenir; onaylı çıkarma o cihazı iptal eder', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    hostApi.getTeamDevices.mockImplementation((teamId) =>
      Promise.resolve(teamId === 'team-id-1' ? [{ id: '3f2a9c10-0000-4000-8000-000000000001', label: null, last_seen_at: '2026-12-16T10:05:00Z' }] : []),
    )
    hostApi.revokeTeamDevice.mockResolvedValue({})
    renderHost()
    await user.click(await screen.findByRole('button', { name: /Eylemler/ }))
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

describe('host kısayolları', () => {
  const key = (code: string, extra: KeyboardEventInit = {}, target: Element = document.body): void => {
    fireEvent.keyDown(target, { code, key: code.replace(/^Key|^Digit/, ''), ...extra })
  }

  it('D içerik dilini sıradakine geçirir; alan odaktayken çalışmaz', async () => {
    const state = makeState('revealed', { question: makeQuestion({ status: 'revealed' }) })
    signIn(state)
    api.hostAction.mockResolvedValue({ applied: true, state })
    renderHost()
    await screen.findByLabelText('İçerik dili')
    await screen.findByRole('button', { name: 'Puan tablosu' })
    key('KeyD', {}, screen.getByLabelText('İçerik dili'))
    expect(api.hostAction).not.toHaveBeenCalled()
    key('KeyD')
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'set_locale', 7, { locale: 'en' }, expect.any(String))
  })

  it('M manuel puan alanına odaklanır; Z son olayın ters kayıt formunu açar', async () => {
    const state = makeState('revealed', { question: makeQuestion({ status: 'revealed' }) })
    signIn(state)
    api.getHostScoreEvents.mockResolvedValue([event('ev1', 1), event('ev2', 2), event('ev3', 3, { kind: 'reversal', reverses_event_id: 'ev2' })])
    renderHost()
    await screen.findByText('#2')
    key('KeyM')
    expect(screen.getByLabelText('Grup', { selector: 'select' })).toHaveFocus()
    // Alan odaktayken Z yok sayılır.
    key('KeyZ', {}, screen.getByLabelText('Grup', { selector: 'select' }))
    expect(screen.queryByRole('button', { name: 'Ters kaydı yaz' })).toBeNull()
    ;(document.activeElement as HTMLElement).blur()
    key('KeyZ')
    // ev2 ters kaydı olduğu için son geri alınabilir olay ev1'dir.
    const input = await screen.findByLabelText('Neden', { selector: '#rev-ev1' })
    expect(input).toHaveFocus()
  })

  it('1–9 grubu seçer, A–F boş gruba cevap gönderir (host-cevap modu)', async () => {
    const base = makeState('answering')
    const state = makeState('answering', { question: base.question && { ...base.question, answer_mode: 'host' } })
    signIn(state)
    api.hostSubmitAnswer.mockResolvedValue({ id: 'a', sq_id: 'sq-1', team_id: 'team-id-2', option_id: 'opt-a', source: 'host', accepted_at: '', response_ms: null })
    renderHost()
    await screen.findByRole('button', { name: 'Kilitle' })
    key('Digit2')
    expect(screen.getByText('Grup 2').closest('li')).toHaveAttribute('aria-current', 'true')
    key('KeyA')
    await waitFor(() => {
      expect(api.hostSubmitAnswer).toHaveBeenCalledWith('sess-1', { sqId: 'sq-1', teamId: 'team-id-2', optionId: 'opt-a' }, expect.any(String))
    })
    expect(screen.getByText('Grup 2').closest('li')).not.toHaveAttribute('aria-current')
  })

  it('cevabı olan grupta A–F ön seçili düzenleyiciyi, Delete gerekçe alanını açar', async () => {
    const base = makeState('answering')
    const answer = { option_id: 'opt-a', source: 'host', accepted_at: '', response_ms: null }
    const state = makeState('answering', {
      question: base.question && { ...base.question, answer_mode: 'host' },
      teams: [makeTeam(1, { answer }), makeTeam(2)],
    })
    signIn(state)
    renderHost()
    await screen.findByRole('button', { name: 'Kilitle' })
    key('Digit1')
    key('KeyB')
    expect(await screen.findByRole('radio', { name: /B\s*Gizli doğru/ })).toBeChecked()
    expect(document.getElementById('answer-team-id-1-reason')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }))
    expect(api.hostSubmitAnswer).not.toHaveBeenCalled()
    key('Digit1')
    key('Delete')
    expect(document.getElementById('answer-team-id-1-reason')).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Cevabı sil' })).toBeDisabled()
  })

  it('cevap girişi kapalıyken rakam grup seçmez', async () => {
    signIn(makeState('revealed', { question: makeQuestion({ status: 'revealed' }) }))
    renderHost()
    await screen.findByLabelText('İçerik dili')
    key('Digit1')
    expect(screen.getByText('Grup 1').closest('li')).not.toHaveAttribute('aria-current')
  })

  it('diyalog açıkken kısayollar çalışmaz', async () => {
    const state = makeState('revealed', { question: makeQuestion({ status: 'revealed' }) })
    signIn(state)
    renderHost()
    await openRemoveDialog()
    key('KeyD', {}, screen.getByRole('dialog'))
    expect(api.hostAction).not.toHaveBeenCalled()
  })
})

async function openRemoveDialog(): Promise<void> {
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: /Eylemler/ }))
  await user.click(screen.getByRole('menuitem', { name: /Grubu oyundan çıkar/ }))
  await screen.findByRole('dialog')
}
