import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { HostAnswer, HostAnswerResponse, HostQuestion, HostState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import HostPage from '@/routes/HostPage'

import * as hostApiModule from './hostApi'
import { GAME_ID, makeGameOverview, makeQuestion, makeState, makeTeam } from './hostFixtures'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, getHostState: vi.fn(), getHostScoreEvents: vi.fn(), hostAction: vi.fn(), hostSubmitAnswer: vi.fn(), hostDeleteAnswer: vi.fn() }
})
vi.mock('./hostApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hostApi')>()
  return { ...actual, getHostGame: vi.fn(), hostOverrideAnswer: vi.fn() }
})
vi.mock('@/lib/sse', () => ({
  startSse: (opts: { onOpen?: () => void }) => {
    opts.onOpen?.()
    return () => undefined
  },
}))

const api = vi.mocked(client)
const hostApi = vi.mocked(hostApiModule)

const answer = (over: Partial<HostAnswer> = {}): HostAnswer => ({ option_id: 'opt-a', source: 'host', accepted_at: '', response_ms: null, ...over })
const response = (over: Partial<HostAnswer> = {}): HostAnswerResponse => ({ id: 'a1', sq_id: 'sq-1', team_id: '', ...answer(over) })

async function start(question: Partial<HostQuestion>, over: Partial<HostState> = {}): Promise<void> {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  setSession('host', 'shk_test', GAME_ID)
  api.getHostState.mockResolvedValue(makeState('answering', { question: makeQuestion({ answer_mode: 'both', ...question }), ...over }))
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
  await screen.findByTestId('primary-action')
}
const key = (k: string): void => {
  fireEvent.keyDown(document.body, { key: k })
}
const row = (n: number): HTMLElement => screen.getAllByTestId('team-row')[n - 1] as HTMLElement
const pressed = (n: number): (string | null)[] =>
  within(row(n)).getAllByRole('button', { pressed: true }).map((b) => b.textContent)

beforeEach(() => {
  vi.clearAllMocks()
  api.getHostScoreEvents.mockResolvedValue([])
  hostApi.getHostGame.mockResolvedValue(makeGameOverview())
  api.hostSubmitAnswer.mockImplementation((_s, a) => Promise.resolve(response({ option_id: typeof a.optionId === 'string' ? a.optionId : '' })))
  hostApi.hostOverrideAnswer.mockResolvedValue(response({ option_id: 'opt-b' }))
  api.hostDeleteAnswer.mockResolvedValue({})
})
afterEach(() => {
  clearSession('host')
})

describe('hızlı cevap girişi', () => {
  it('harf seçili gruba yazar ve sıradaki cevapsız gruba geçer', async () => {
    await start({}, { teams: [makeTeam(1), makeTeam(2, { answer: answer() }), makeTeam(3)] })
    expect(row(1)).toHaveAttribute('aria-current', 'true')
    key('b')
    expect(row(3)).toHaveAttribute('aria-current', 'true')
    key('a')
    await waitFor(() => {
      expect(api.hostSubmitAnswer.mock.calls.map((c) => c[1])).toEqual([
        { sqId: 'sq-1', teamId: 'team-id-1', optionId: 'opt-b' },
        { sqId: 'sq-1', teamId: 'team-id-3', optionId: 'opt-a' },
      ])
    })
    expect(pressed(1)).toEqual(['B'])
    expect(await within(row(1)).findByRole('img', { name: 'Kaydedildi' })).toBeInTheDocument()
    expect(screen.getByTestId('answer-count')).toHaveTextContent('3/3')
  })

  it('soruda olmayan harf yok sayılır; ok tuşları grup değiştirir', async () => {
    await start({})
    key('d')
    key('ArrowDown')
    expect(row(2)).toHaveAttribute('aria-current', 'true')
    key('ArrowDown')
    expect(row(2)).toHaveAttribute('aria-current', 'true')
    expect(api.hostSubmitAnswer).not.toHaveBeenCalled()
  })

  it('host cevabını düzeltmek neden sormaz; "Geri al" eski cevabı yazar', async () => {
    const user = userEvent.setup()
    await start({}, { teams: [makeTeam(1, { answer: answer() }), makeTeam(2)] })
    await user.click(within(row(1)).getByRole('button', { name: 'Grup 1: B' }))
    await waitFor(() => {
      expect(hostApi.hostOverrideAnswer).toHaveBeenCalledWith('sess-1', expect.objectContaining({ teamId: 'team-id-1', optionId: 'opt-b' }), expect.any(String))
    })
    await user.click(within(await screen.findByTestId('host-toast')).getByRole('button', { name: 'Geri al' }))
    await waitFor(() => {
      expect(hostApi.hostOverrideAnswer).toHaveBeenLastCalledWith(
        'sess-1',
        { sqId: 'sq-1', teamId: 'team-id-1', optionId: 'opt-a', reason: 'Düzeltme geri alındı' },
        expect.any(String),
      )
    })
  })

  it('grubun kendi gönderdiği cevap neden seçilmeden değişmez', async () => {
    const user = userEvent.setup()
    await start({}, { teams: [makeTeam(1, { answer: answer({ source: 'player' }) }), makeTeam(2)] })
    expect(within(row(1)).getByRole('img', { name: 'Grup kendi gönderdi' })).toBeInTheDocument()
    await user.click(within(row(1)).getByRole('button', { name: 'Grup 1: B' }))
    const dialog = await screen.findByRole('dialog', { name: 'Grup 1 cevabı değişsin mi?' })
    expect(hostApi.hostOverrideAnswer).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Grup sözlü düzeltti' }))
    await waitFor(() => {
      expect(hostApi.hostOverrideAnswer).toHaveBeenCalledWith(
        'sess-1',
        { sqId: 'sq-1', teamId: 'team-id-1', optionId: 'opt-b', reason: 'Grup sözlü düzeltti' },
        expect.any(String),
      )
    })
  })

  it('Delete seçili grubun cevabını siler', async () => {
    await start({}, { teams: [makeTeam(1, { answer: answer() }), makeTeam(2, { answer: answer() })] })
    key('Delete')
    await waitFor(() => {
      expect(api.hostDeleteAnswer).toHaveBeenCalledWith('sess-1', { sqId: 'sq-1', teamId: 'team-id-1', reason: 'Yanlış giriş' })
    })
  })

  it('ağ hatasında seçim kaybolmaz; "Yeniden dene" aynı isteği yollar', async () => {
    const user = userEvent.setup()
    api.hostSubmitAnswer.mockRejectedValueOnce(new client.ApiError('network_error', 0))
    await start({})
    key('a')
    const retry = await within(row(1)).findByRole('button', { name: 'Grup 1: yeniden dene' })
    expect(pressed(1)).toEqual(['A'])
    expect(screen.getByTestId('primary-action')).toHaveAccessibleDescription('1 cevap kaydedilmedi')
    await user.click(retry)
    expect(await within(row(1)).findByRole('img', { name: 'Kaydedildi' })).toBeInTheDocument()
    const [first, second] = api.hostSubmitAnswer.mock.calls
    expect(second).toEqual(first)
  })

  it('sunucu kesin reddederse seçim geri döner ve neden gösterilir', async () => {
    api.hostSubmitAnswer.mockRejectedValueOnce(new client.ApiError('answer_window_closed', 409))
    await start({})
    key('a')
    expect(await screen.findByTestId('host-toast')).toBeInTheDocument()
    expect(within(row(1)).queryAllByRole('button', { pressed: true })).toHaveLength(0)
  })

  it('"Bekleyenler" açıldığı andaki listeyi dondurur', async () => {
    const user = userEvent.setup()
    await start({}, { teams: [makeTeam(1, { answer: answer() }), makeTeam(2), makeTeam(3)] })
    await user.click(screen.getByRole('button', { name: 'Bekleyenler 2' }))
    expect(screen.getAllByTestId('team-row')).toHaveLength(2)
    key('a')
    await waitFor(() => {
      expect(api.hostSubmitAnswer).toHaveBeenCalled()
    })
    expect(screen.getAllByTestId('team-row')).toHaveLength(2)
  })

  it('yalnız gruplar girerken satırda düğme yoktur ve harf çalışmaz; istisna grup penceresinden', async () => {
    const user = userEvent.setup()
    await start({ answer_mode: 'players' })
    key('a')
    expect(screen.queryByRole('button', { name: 'Grup 1: A' })).toBeNull()
    expect(api.hostSubmitAnswer).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Grup 1' }))
    await user.click(within(screen.getByRole('group', { name: 'Cevabı düzelt' })).getByRole('button', { name: 'B' }))
    await user.click(await screen.findByRole('button', { name: 'Cihaz sorunu' }))
    await waitFor(() => {
      expect(hostApi.hostOverrideAnswer).toHaveBeenCalledWith(
        'sess-1',
        { sqId: 'sq-1', teamId: 'team-id-1', optionId: 'opt-b', reason: 'Cihaz sorunu' },
        expect.any(String),
      )
    })
  })
})

describe('değer tahmini girişi', () => {
  const numeric: Partial<HostQuestion> = { type: 'numeric', options: [] }

  it('Enter kaydeder ve sıradaki gruba geçer; ondalık virgül kabul edilir, sayı bir kez yazılır', async () => {
    const user = userEvent.setup()
    api.hostSubmitAnswer.mockImplementation((_s, a) => Promise.resolve(response({ option_id: '', value: Number(a.optionId) })))
    await start(numeric)
    await user.type(screen.getByLabelText('Grup 1 tahmini'), '3,5{Enter}')
    expect(screen.getByLabelText('Grup 2 tahmini')).toHaveFocus()
    await waitFor(() => {
      expect(api.hostSubmitAnswer).toHaveBeenCalledWith('sess-1', { sqId: 'sq-1', teamId: 'team-id-1', optionId: 3.5 }, expect.any(String))
    })
    await user.keyboard('7{Enter}')
    await waitFor(() => {
      expect(api.hostSubmitAnswer).toHaveBeenCalledTimes(2)
    })
    expect(screen.getByLabelText('Grup 1 tahmini')).toHaveValue('3,5')
  })

  it('sayı olmayan giriş kaydedilmez ve uyarır', async () => {
    const user = userEvent.setup()
    await start(numeric)
    await user.type(screen.getByLabelText('Grup 1 tahmini'), 'bin{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Yalnız sayı yazın')
    expect(api.hostSubmitAnswer).not.toHaveBeenCalled()
  })
})
