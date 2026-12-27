import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { clearSession, getSession, setSession } from '@/api/session'
import type { PlayState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import PlayPage from './PlayPage'

const { usePlayStateMock } = vi.hoisted(() => ({ usePlayStateMock: vi.fn() }))
vi.mock('@/hooks/useLiveState', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useLiveState')>()
  return { ...actual, usePlayState: usePlayStateMock }
})

const lobby: PlayState = {
  server_now: '2026-12-01T10:00:00Z',
  team: { id: 't1', number: 1, name: { text: 'Blue Eagles', locale: 'en' }, color: 'team-1', shape: 'circle', fill: 'solid' },
  game: { title: { text: 'Quiz', locale: 'en' }, join_mode: 'open' },
  session: null,
  my_answer: null,
  scoreboard: [],
  available_locales: ['en'],
}

const reply = (data: unknown): Response => new Response(JSON.stringify({ success: true, data }), { status: 200 })
const fetchMock = vi.fn<typeof fetch>()
/** Yoklama (`/play/ping`) dışındaki istekler. */
const calls = (): string[] =>
  fetchMock.mock.calls.filter(([url]) => !(url as string).endsWith('/ping')).map(([url, init]) => `${init?.method ?? 'GET'} ${url as string}`)

function setHash(hash: string): void {
  window.history.replaceState(null, '', `/play${hash}`)
}

function open(): void {
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={new QueryClient()}>
        <PlayPage />
      </QueryClientProvider>
    </I18nextProvider>,
  )
}

beforeEach(() => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en')
  usePlayStateMock.mockReturnValue({ data: lobby, error: null, isPending: false, connected: true, revoked: false, serverOffsetMs: null, receivedAt: 1 })
  fetchMock.mockReset().mockImplementation(() => Promise.resolve(reply({ game_id: 'g1', title: { text: 'Quiz', locale: 'en' } })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  clearSession('play')
  setHash('')
  vi.unstubAllGlobals()
})

it('açık sekmede QR okutulunca PIN sorulmaz, ad adımı gelir', async () => {
  setHash('')
  open()
  expect(screen.getByRole('textbox')).toHaveValue('')
  act(() => {
    setHash('#p=123456')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  expect(await screen.findByText('Game: Quiz')).toBeInTheDocument()
  expect(window.location.hash).toBe('')
})

it('içinde olunan oyunun QR kodu gruba döndürür; başka oyunun kodu yeni katılım başlatır', async () => {
  setSession('play', 'spk_a', 'g1', '123456')
  setHash('#p=123456')
  open()
  expect(screen.getByText('Blue Eagles')).toBeInTheDocument()
  expect(calls()).toEqual([])
  act(() => {
    setHash('#p=654321')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  expect(await screen.findByText('Game: Quiz')).toBeInTheDocument()
})

it('çıkış onay ister, oturumu bırakır ve aynı PIN ile yeni ad sorar', async () => {
  const user = userEvent.setup()
  setSession('play', 'spk_a', 'g1', '123456')
  open()
  await user.click(screen.getByRole('button', { name: 'Leave game' }))
  expect(calls()).toEqual([])
  await user.click(screen.getByRole('button', { name: 'Leave' }))
  expect(await screen.findByText('Game: Quiz')).toBeInTheDocument()
  expect(calls()[0]).toMatch(/^DELETE .*\/play\/session$/)
  expect(getSession('play')).toBeNull()
})

it('çıkışta sunucuya ulaşılamazsa oturum durur ve hata görünür', async () => {
  const user = userEvent.setup()
  setSession('play', 'spk_a', 'g1', '123456')
  open()
  fetchMock.mockRejectedValue(new TypeError('Load failed'))
  await user.click(screen.getByRole('button', { name: 'Leave game' }))
  await user.click(screen.getByRole('button', { name: 'Leave' }))
  await waitFor(() => {
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
  expect(getSession('play')?.token).toBe('spk_a')
})

it('katılım kapalıyken çıkış penceresi yeniden girilemeyeceğini söyler', async () => {
  const user = userEvent.setup()
  setSession('play', 'spk_a', 'g1', '123456')
  usePlayStateMock.mockReturnValue({
    data: { ...lobby, game: { title: { text: 'Quiz', locale: 'en' }, join_mode: 'open', join_closed: true } },
    error: null, isPending: false, connected: true, revoked: false, serverOffsetMs: null, receivedAt: 1,
  })
  open()
  await user.click(screen.getByRole('button', { name: 'Leave game' }))
  expect(screen.getByText(/Joining is closed, so you can’t get back in/)).toBeInTheDocument()
})

it('adı alınmış grubuna başka telefondan host onayıyla döner; katılım kapalıyken de ister', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const fail = (error: string): Response => new Response(JSON.stringify({ success: false, error }), { status: 409 })
    let approved = false
    fetchMock.mockImplementation((input) => {
      const url = input as string
      if (url.endsWith('/play/pin')) return Promise.resolve(fail('join_closed'))
      if (url.endsWith('/play/rejoin')) return Promise.resolve(reply({ rejoin_token: 'srk_x' }))
      if (url.endsWith('/claim')) return Promise.resolve(reply(approved ? { player_token: 'spk_new', team: lobby.team, game: { id: 'g1', title: 'Quiz' } } : { pending: true }))
      return Promise.resolve(reply({}))
    })
    setHash('#p=123456')
    open()
    await user.click(await screen.findByRole('button', { name: 'I had a team in this game and want to return' }))
    await user.type(screen.getByRole('textbox'), 'Blue Eagles')
    await user.click(screen.getByRole('button', { name: 'Ask for approval' }))
    expect(await screen.findByText('Waiting for the host to approve')).toBeInTheDocument()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(getSession('play')).toBeNull()
    approved = true
    await vi.advanceTimersByTimeAsync(2_000)
    await waitFor(() => {
      expect(getSession('play')).toEqual({ token: 'spk_new', gameId: 'g1', pin: '123456' })
    })
    expect(await screen.findByRole('button', { name: 'Leave game' })).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

it('"Stüdyoya dön" yalnız yönetici oturumu olan sekmede görünür', () => {
  setSession('play', 'spk_a', 'g1', '123456')
  open()
  expect(screen.queryByRole('link', { name: 'Back to studio' })).toBeNull()
  cleanup()
  setSession('admin', 'tok')
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PlayPage />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  expect(screen.getByRole('link', { name: 'Back to studio' })).toHaveAttribute('href', '/studio')
  clearSession('admin')
})
