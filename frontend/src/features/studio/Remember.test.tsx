import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, resumeAdmin } from '@/api/client'
import { clearSession, getToken, isRemembered, setRemembered, setSession } from '@/api/session'

import { mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), resumeAdmin: vi.fn() }
})

const ME = { id: 'u1', email: 'a@example.com', name: 'Aylin', ui_locale: null }
const reset = (): void => {
  clearSession('admin')
  setRemembered(false)
}

beforeEach(() => {
  vi.clearAllMocks()
  reset()
})
afterEach(reset)

describe('oturumu açık tut', () => {
  it('kutu boş gelir; işaretlenince cihaz hatırlanır, çıkış unutturur', async () => {
    const calls = mockApi({
      'POST /auth/login': () => ({ token: 't', expires_at: '', user: ME }),
      'POST /auth/logout': () => ({}),
      'GET /me': () => ME,
    })
    const user = userEvent.setup()
    renderStudio('/studio/account')
    const box = await screen.findByRole('checkbox', { name: 'Bu cihazda oturumumu açık tut' })
    expect(box).not.toBeChecked()
    expect(box).toHaveAccessibleDescription(/Ortak bilgisayarda işaretlemeyin/)
    await user.type(screen.getByLabelText('E-posta'), 'a@example.com')
    await user.type(screen.getByLabelText('Şifre'), 'gizli-sifre-123')
    await user.click(box)
    await user.click(screen.getByRole('button', { name: 'Giriş' }))
    await user.click(await screen.findByRole('button', { name: 'Hesap' }))
    expect(calls.find((c) => c.path === '/auth/login')?.body).toEqual({ email: 'a@example.com', password: 'gizli-sifre-123', remember: true })
    expect(isRemembered()).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Çıkış' }))
    expect(await screen.findByRole('heading', { name: 'Stüdyo girişi' })).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/auth/logout')).toBe(true)
    expect(isRemembered()).toBe(false)
  })

  it('hatırlanan tarayıcıda giriş formu gösterilmeden stüdyo açılır', async () => {
    setRemembered(true)
    mockApi({ 'GET /me': () => ME })
    vi.mocked(resumeAdmin).mockImplementation(() => {
      setSession('admin', 't')
      return Promise.resolve(true)
    })
    renderStudio('/studio/account')
    expect(await screen.findByRole('heading', { name: 'Oturumlar' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Stüdyo girişi' })).not.toBeInTheDocument()
  })

  it('bağlantı hatasında yeniden denenir; sunucu reddederse giriş ekranı süreyi söyler', async () => {
    setRemembered(true)
    mockApi({})
    vi.mocked(resumeAdmin).mockRejectedValueOnce(new ApiError('network_error', 0)).mockResolvedValueOnce(false)
    const user = userEvent.setup()
    renderStudio('/studio')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }))
    expect(await screen.findByText('Oturumunuz sona erdi, tekrar giriş yapın.')).toBeInTheDocument()
    expect(getToken('admin')).toBeNull()
  })

  it('hesap sayfası cihazları listeler; başka cihaz kapatılır, bu cihazda düğme yoktur', async () => {
    setSession('admin', 't')
    const at = '2026-12-27T10:00:00Z'
    let rows = [
      { id: 'd1', label: 'Chrome, Mac', created_at: at, last_used_at: at, expires_at: at, current: true },
      { id: 'd2', label: '', created_at: at, last_used_at: at, expires_at: at, current: false },
    ]
    const calls = mockApi({
      'GET /me': () => ME,
      'GET /me/sessions': () => rows,
      'POST /me/sessions/revoke': () => {
        rows = rows.slice(0, 1)
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/account')
    const list = await screen.findByRole('list', { name: 'Oturumu açık tutulan cihazlar' })
    expect(within(list).getByText('Bu cihaz')).toBeInTheDocument()
    expect(within(list).getAllByRole('button')).toHaveLength(1)
    await user.click(within(list).getByRole('button', { name: 'Bilinmeyen cihaz: oturumu kapat' }))
    await waitFor(() => {
      expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    })
    expect(calls.find((c) => c.path === '/me/sessions/revoke')?.body).toEqual({ id: 'd2' })
  })
})
