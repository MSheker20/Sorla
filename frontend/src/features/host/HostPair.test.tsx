import { render, screen, waitFor } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, getSession } from '@/api/session'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { HostPair } from './HostPair'
import * as hostApiModule from './hostApi'

vi.mock('./hostApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hostApi')>()
  return { ...actual, hostPair: vi.fn() }
})
const hostApi = vi.mocked(hostApiModule)

function renderPair(): void {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  render(
    <I18nextProvider i18n={createI18n()}>
      <MemoryRouter initialEntries={['/host/pair']}>
        <Routes>
          <Route path="host/pair" element={<HostPair />} />
          <Route path="host/:gameId" element={<p>panel</p>} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  clearSession('host')
  window.history.replaceState(null, '', '/host/pair#t=tkt123')
})
afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('/host/pair', () => {
  it('bileti adres çubuğundan hemen siler, tüketir ve host rotasına gider', async () => {
    hostApi.hostPair.mockResolvedValue({ host_token: 'shk_x', expires_at: '', game_id: 'g9' })
    renderPair()
    expect(window.location.hash).toBe('')
    await waitFor(() => {
      expect(screen.getByText('panel')).toBeInTheDocument()
    })
    expect(hostApi.hostPair).toHaveBeenCalledTimes(1)
    expect(hostApi.hostPair).toHaveBeenCalledWith('tkt123', 'Telefon')
  })

  it('invalid_ticket yönergeli hata ekranı verir; giriş alanı yoktur', async () => {
    hostApi.hostPair.mockRejectedValue(new ApiError('invalid_ticket', 401))
    renderPair()
    expect(await screen.findByRole('heading', { name: /Eşleştirme bağlantısı geçersiz/ })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(getSession('host')).toBeNull()
  })

  it('bilet yoksa istek atmadan aynı ekranı gösterir', async () => {
    window.history.replaceState(null, '', '/host/pair')
    renderPair()
    expect(await screen.findByRole('heading', { name: /Eşleştirme bağlantısı geçersiz/ })).toBeInTheDocument()
    expect(hostApi.hostPair).not.toHaveBeenCalled()
  })
})
