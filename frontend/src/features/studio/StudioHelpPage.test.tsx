import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { clearSession, setSession } from '@/api/session'
import { loadNamespaces } from '@/i18n'

import { ME, mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

beforeEach(async () => {
  setSession('admin', 'token')
  await loadNamespaces(['help'])
})
afterEach(() => {
  clearSession('admin')
})

it('yardım menüden, stüdyodan çıkmadan açılır', async () => {
  mockApi({ 'GET /me': () => ME })
  const { router } = renderStudio('/studio/account')
  const menu = await screen.findByRole('navigation', { name: 'Stüdyo gezinmesi' })
  await userEvent.setup().click(within(menu).getByRole('link', { name: 'Yardım' }))

  expect(await screen.findByRole('heading', { level: 1, name: 'Yardım' })).toBeInTheDocument()
  expect(router.state.location.pathname).toBe('/studio/help')
  expect(screen.getByRole('link', { name: 'Quiz hazırlama' })).toHaveAttribute('href', '/studio/help#quiz')
  expect(within(menu).getByRole('link', { name: 'Yardım' })).toHaveAttribute('aria-current', 'page')
})

it('telefonda da ulaşılsın diye hesap panelinde yardım bağlantısı vardır', async () => {
  mockApi({ 'GET /me': () => ME })
  renderStudio('/studio/account')
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Hesap' }))
  expect(within(screen.getByRole('group', { name: 'Hesap' })).getByRole('link', { name: 'Yardım' })).toHaveAttribute('href', '/studio/help')
})
