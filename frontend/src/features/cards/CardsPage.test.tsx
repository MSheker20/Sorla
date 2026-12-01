import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import CardsPage from '@/routes/CardsPage'

import { formatJoinCode, joinUrl } from './cardsLogic'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, getHostTeamCards: vi.fn() }
})

const api = vi.mocked(client)
const COMP = 'c1'

function renderCards() {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/host/${COMP}/cards`]}>
          <Routes>
            <Route path="host/:competitionId/cards" element={<CardsPage />} />
            <Route path="host/:competitionId" element={<p>PIN ekranı</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  clearSession('host')
  api.getHostTeamCards.mockResolvedValue([
    { id: 't1', number: 1, name: { text: 'Mavi Kartallar', locale: 'tr' }, color: 'team-1', shape: 'circle', fill: 'solid', join_code: 'ABCDEFGH' },
    { id: 't2', number: 2, name: { text: 'Şimşekler', locale: 'tr' }, color: 'team-2', shape: 'square', fill: 'ring', join_code: 'jk2m-3n4p' },
  ])
})
afterEach(() => { clearSession('host'); })

describe('grup kartları', () => {
  it('oturum yoksa PIN ekranına yönlendirir ve kodları istemez', async () => {
    renderCards()
    expect(await screen.findByText('PIN ekranı')).toBeInTheDocument()
    expect(api.getHostTeamCards).not.toHaveBeenCalled()
  })

  it('her grup için kart çizer; kod ABCD-EFGH biçimindedir', async () => {
    setSession('host', 'shk_test', COMP)
    renderCards()
    expect(await screen.findAllByTestId('team-card')).toHaveLength(2)
    expect(screen.getByText('Mavi Kartallar')).toBeInTheDocument()
    expect(screen.getAllByTestId('card-code').map((e) => e.textContent)).toEqual(['ABCD-EFGH', 'JK2M-3N4P'])
    expect(screen.getByRole('button', { name: 'Yazdır' })).toBeEnabled()
  })

  it('QR erişilebilir adı grubu söyler', async () => {
    setSession('host', 'shk_test', COMP)
    renderCards()
    expect(await screen.findByRole('img', { name: 'Mavi Kartallar için katılım QR kodu' })).toBeInTheDocument()
  })
})

describe('kod mantığı', () => {
  it('biçimler ve QR adresini üretir', () => {
    expect(formatJoinCode('abcd efgh')).toBe('ABCD-EFGH')
    expect(joinUrl('https://sorla.msheker.dev', 'ABCDEFGH')).toBe('https://sorla.msheker.dev/play#c=ABCD-EFGH')
  })
})
