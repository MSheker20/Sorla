import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, getToken, setSession } from '@/api/session'

import { mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

const ME = { id: 'u1', email: 'a@example.com', name: 'Aylin', ui_locale: null }

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'old-token')
})
afterEach(() => {
  clearSession('admin')
})

describe('hesap sayfası', () => {
  it('kısa şifre sunucuya gitmeden reddedilir', async () => {
    const calls = mockApi({ 'GET /me': () => ME })
    const user = userEvent.setup()
    renderStudio('/studio/account')
    await user.type(await screen.findByLabelText('Mevcut şifre'), 'eski-sifre-123')
    await user.type(screen.getByLabelText('Yeni şifre'), 'kisa')
    await user.type(screen.getByLabelText('Yeni şifre (tekrar)'), 'kisa')
    await user.click(screen.getByRole('button', { name: 'Şifreyi değiştir' }))
    expect(screen.getByLabelText('Yeni şifre')).toHaveAttribute('aria-invalid', 'true')
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('başarılı değişimde yeni token saklanır; wrong_password çevrilir', async () => {
    let fail = true
    mockApi({
      'GET /me': () => ME,
      'PUT /me/password': () => {
        if (fail) throw new ApiError('wrong_password', 400)
        return { token: 'new-token', expires_at: '2026-12-02T00:00:00Z' }
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/account')
    const fill = async (): Promise<void> => {
      await user.type(await screen.findByLabelText('Mevcut şifre'), 'eski-sifre-123')
      await user.type(screen.getByLabelText('Yeni şifre'), 'yeni-uzun-sifre-1')
      await user.type(screen.getByLabelText('Yeni şifre (tekrar)'), 'yeni-uzun-sifre-1')
      await user.click(screen.getByRole('button', { name: 'Şifreyi değiştir' }))
    }
    expect(await screen.findByRole('button', { name: 'Şifreyi değiştir' })).toHaveAccessibleDescription(/host ve projeksiyon ekranları kapanır/)
    await fill()
    expect(await screen.findByRole('alert')).toHaveTextContent('Mevcut şifre hatalı.')
    expect(getToken('admin')).toBe('old-token')
    fail = false
    await user.type(screen.getByLabelText('Mevcut şifre'), 'eski-sifre-123')
    await user.click(screen.getByRole('button', { name: 'Şifreyi değiştir' }))
    expect(await screen.findByText(/Şifre değiştirildi/)).toBeInTheDocument()
    expect(getToken('admin')).toBe('new-token')
  })

  it('tüm oturumları iptal onay ister ve yeni token saklanır', async () => {
    const calls = mockApi({
      'GET /me': () => ME,
      'POST /me/sessions/revoke-all': () => ({ token: 'fresh', expires_at: '2026-12-02T00:00:00Z' }),
    })
    const user = userEvent.setup()
    renderStudio('/studio/account')
    const trigger = await screen.findByRole('button', { name: 'Tüm oturumları iptal et' })
    expect(trigger).toBeDisabled()
    await user.type(screen.getByLabelText('Onaylamak için şifreniz'), 'eski-sifre-123')
    await user.click(trigger)
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Evet, iptal et' }))
    expect(await screen.findByText('Diğer tüm oturumlar iptal edildi.')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ current_password: 'eski-sifre-123' })
    expect(getToken('admin')).toBe('fresh')
  })
})
