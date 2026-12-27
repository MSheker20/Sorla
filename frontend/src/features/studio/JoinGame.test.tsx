import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, getSession, setSession } from '@/api/session'
import type { PlayState } from '@/api/types'

import { ME, mockApi, renderStudio, type Call, type Handler } from './studioTestUtils'

const { playJoinMock, playPinMock, playStateMock } = vi.hoisted(() => ({ playJoinMock: vi.fn(), playPinMock: vi.fn(), playStateMock: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), playJoin: playJoinMock, playPin: playPinMock, getPlayState: playStateMock }
})

const state = (status: string | null): PlayState => ({
  server_now: '2026-12-27T10:00:00Z',
  team: { id: 't1', number: 1, name: { text: 'Mavi Kartallar', locale: 'tr' }, color: 'team-1', shape: 'circle', fill: 'solid' },
  game: { title: { text: 'Genel Kültür Gecesi', locale: 'tr' }, join_mode: 'open' },
  session: status === null ? null : { status, version: 1, rev: 1, deadline_at: null, remaining_ms: null, host_connected: true, content_locale: 'tr', ordinal: 1, total_questions: 5, time_limit_ms: null },
  stage: { id: 's1', name: { text: '', locale: 'tr' }, ordinal: 1, stage_count: 1 } as unknown as NonNullable<PlayState['stage']>,
  my_answer: null,
  scoreboard: [],
  available_locales: ['tr'],
})

const NAV = { timeout: 5000 }
const handlers: Record<string, Handler> = {
  'GET /me': () => ME,
  'GET /quizzes': () => ({ items: [], next_cursor: null }),
  'GET /games': (_: Call) => ({ open: [], finished: [] }),
}

/** Menüdeki düğme; jsdom medya sorgusu uygulamaz, anasayfadaki telefon düğmesi de ağaçtadır. */
async function openDialog(): Promise<HTMLElement> {
  const menu = await screen.findByRole('navigation', { name: 'Stüdyo gezinmesi' }, NAV)
  await userEvent.click(within(menu.closest('aside') ?? menu).getByRole('button', { name: 'Oyuna katıl' }))
  return screen.findByRole('dialog', {}, NAV)
}

beforeEach(() => {
  setSession('admin', 'tok')
  for (const m of [playJoinMock, playPinMock, playStateMock]) m.mockReset()
  mockApi(handlers)
})
afterEach(() => {
  clearSession('admin')
  clearSession('play')
})

describe('stüdyodan oyuna katılma', () => {
  it('PIN ve grup adıyla katılır, oyun aynı sekmede açılır', async () => {
    playPinMock.mockResolvedValue({ game_id: 'g1', title: 'Genel Kültür Gecesi' })
    playJoinMock.mockImplementation(() => {
      setSession('play', 'spk_a', 'g1', '482913')
      return Promise.resolve({})
    })
    const { router } = renderStudio('/studio/quizzes')
    const dialog = await openDialog()
    const input = within(dialog).getByRole('textbox')
    expect(input).toHaveFocus()
    await userEvent.type(input, '482913{Enter}')
    expect(await within(dialog).findByText('Oyun: Genel Kültür Gecesi')).toBeInTheDocument()
    await userEvent.type(within(dialog).getByRole('textbox'), 'Kaplanlar{Enter}')
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/play')
    }, NAV)
    expect(playJoinMock).toHaveBeenCalledWith({ pin: '482913', teamName: 'Kaplanlar' })
    expect(playStateMock).not.toHaveBeenCalled()
    expect(getSession('admin')?.token).toBe('tok')
  })

  it('hatalı PIN pencerede kalır ve hatayı gösterir', async () => {
    playPinMock.mockRejectedValue(new ApiError('invalid_pin', 404))
    const { router } = renderStudio('/studio/quizzes')
    const dialog = await openDialog()
    await userEvent.type(within(dialog).getByRole('textbox'), '000000{Enter}')
    expect(await within(dialog).findByRole('alert')).toHaveTextContent("Bu PIN'le açık oyun yok. Ekrandaki 6 rakamı kontrol et.")
    expect(router.state.location.pathname).toBe('/studio/quizzes')
  })

  it('cihaz bir oyundaysa gruba dönmeyi önerir; istenirse başka oyun sorulur', async () => {
    setSession('play', 'spk_a', 'g1', '482913')
    playStateMock.mockResolvedValue(state('answering'))
    const { router } = renderStudio('/studio/quizzes')
    await openDialog()
    expect(await screen.findByText('Mavi Kartallar')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Başka oyuna katıl' }))
    expect(screen.getByRole('textbox')).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Kapat' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(getSession('play')?.token).toBe('spk_a')
    await openDialog()
    await userEvent.click(await screen.findByRole('button', { name: 'Oyuna dön' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/play')
    }, NAV)
  })

  it('biten oyuna dönüş önerilmez; oturumu düşen cihazda da form açılır', async () => {
    setSession('play', 'spk_a', 'g1')
    playStateMock.mockResolvedValueOnce(state('finished'))
    renderStudio('/studio/quizzes')
    await openDialog()
    expect(await screen.findByRole('textbox')).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
    playStateMock.mockImplementationOnce(() => {
      clearSession('play')
      return Promise.reject(new ApiError('unauthorized', 401))
    })
    await openDialog()
    expect(await screen.findByRole('textbox')).toBeInTheDocument()
  })

  it('Alt+K pencereyi açar, açık pencerenin üstüne ikincisini açmaz', async () => {
    renderStudio('/studio/quizzes')
    await screen.findByLabelText('Quiz ara', {}, NAV)
    await act(() => Promise.resolve())
    fireEvent.keyDown(document.body, { code: 'KeyK', key: 'k', altKey: true })
    expect(await screen.findByRole('dialog', { name: 'Oyuna katıl' }, NAV)).toBeInTheDocument()
    fireEvent.keyDown(document.body, { code: 'KeyK', key: 'k', altKey: true })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })
})
