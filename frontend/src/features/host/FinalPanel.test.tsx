import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { FinalView, HostState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import HostPage from '@/routes/HostPage'

import { GAME_ID, makeGameOverview, makeState, makeSummary } from './hostFixtures'
import * as hostApiModule from './hostApi'

vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  getHostState: vi.fn(),
  hostAction: vi.fn(),
}))
vi.mock('./hostApi', async (importOriginal) => ({ ...(await importOriginal<typeof import('./hostApi')>()), getHostGame: vi.fn() }))
vi.mock('@/lib/sse', () => ({
  startSse: (opts: { onOpen?: () => void }) => {
    opts.onOpen?.()
    return () => undefined
  },
}))
const api = vi.mocked(client)

function finished(view: FinalView): HostState {
  const st = makeState('finished', { summary: makeSummary() })
  if (st.session) st.session.final_view = view
  return st
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  vi.mocked(hostApiModule).getHostGame.mockResolvedValue(makeGameOverview())
  setSession('host', 'shk_test', GAME_ID)
})
afterEach(() => {
  clearSession('host')
})

it('oyun bitince Boşluk sıradaki bulguyu açar; son bulgudan sonra podyuma dönülür', async () => {
  let current = finished('podium')
  api.getHostState.mockImplementation(() => Promise.resolve(current))
  api.hostAction.mockImplementation((_sid, _action, _v, params) => {
    current = finished((params as { view: FinalView }).view)
    return Promise.resolve({ applied: true, state: current })
  })
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/host/${GAME_ID}`]}>
          <Routes>
            <Route path="host/:gameId" element={<HostPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  const primary = await screen.findByRole('button', { name: 'Özeti göster' })
  const list = within(screen.getByRole('region', { name: 'Oyun özeti' }))
  expect(list.getByText('Zor soru')).toBeInTheDocument()
  expect(list.getByText('5 gruptan 1 grup bildi · en çok yanıltan şık C (3 grup)')).toBeInTheDocument()
  expect(list.getByText('Grup 1, Grup 2')).toBeInTheDocument()
  expect(list.queryByText('Ekranda')).toBeNull()

  await waitFor(() => {
    expect(primary).toBeEnabled()
  })
  fireEvent.keyDown(document, { key: ' ' })
  await screen.findByRole('button', { name: 'Sonraki bulgu' })
  expect(api.hostAction).toHaveBeenCalledWith(expect.any(String), 'set_final_view', expect.any(Number), { view: 'hardest' }, expect.any(String))
  expect(list.getByText('Ekranda').closest('li')).toHaveTextContent('En zor soru')

  for (const view of ['fastest', 'streak', 'podium']) {
    await waitFor(() => {
      expect(screen.getByTestId('primary-action')).not.toHaveAttribute('aria-disabled')
    })
    fireEvent.keyDown(document, { key: ' ' })
    await waitFor(() => {
      expect(api.hostAction).toHaveBeenLastCalledWith(expect.any(String), 'set_final_view', expect.any(Number), { view }, expect.any(String))
    })
  }
  expect(await screen.findByRole('button', { name: 'Özeti göster' })).toBeInTheDocument()
})
