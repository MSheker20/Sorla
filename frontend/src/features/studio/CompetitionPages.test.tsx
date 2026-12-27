import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'

import { ME, mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn(), apiDownload: vi.fn(), saveBlob: vi.fn() }
})

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
})
afterEach(() => {
  clearSession('admin')
})

describe('yarışma sayfaları yüklenemezse', () => {
  it.each(['/studio/competitions/c1', '/studio/competitions/c1/teams/cards', '/studio/competitions/c1/games'])('%s "Tekrar dene" gösterir ve yeniden ister', async (path) => {
    const fail = (): never => {
      throw new ApiError('internal_error', 500)
    }
    const calls = mockApi({
      'GET /me': () => ME,
      'GET /competitions/c1': fail,
      'GET /competitions/c1/stages': fail,
      'GET /competitions/c1/teams': fail,
    })
    renderStudio(path)
    const retry = await screen.findByRole('button', { name: 'Tekrar dene' })
    const before = calls.filter((c) => c.path === '/competitions/c1').length
    await userEvent.setup().click(retry)
    await vi.waitFor(() => {
      expect(calls.filter((c) => c.path === '/competitions/c1').length).toBeGreaterThan(before)
    })
  })
})
