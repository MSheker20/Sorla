import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'

import { ME, mockApi, renderStudio, type Call } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

let users: { id: string; email: string; name: string; ui_locale: null; last_login_at: string | null }[]

function setup(extra: Record<string, (c: Call) => unknown> = {}): Call[] {
  return mockApi({ 'GET /me': () => ME, 'GET /admin/users': () => users, ...extra })
}

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
  users = [
    { id: 'u1', email: 'a@example.com', name: 'Aylin', ui_locale: null, last_login_at: '2026-11-30T10:00:00Z' },
    { id: 'u2', email: 'b@example.com', name: 'Berk', ui_locale: null, last_login_at: null },
  ]
})
afterEach(() => {
  clearSession('admin')
})

describe('yönetici hesapları', () => {
  it('listeler; kendi satırında silme kapalı ve açıklamalı', async () => {
    setup()
    renderStudio('/studio/admins')
    const list = await screen.findByRole('list', { name: 'Yönetici hesapları' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    await waitFor(() => {
      expect(within(items[0] as HTMLElement).getByRole('button', { name: 'Sil' })).toBeDisabled()
    })
    expect(within(items[0] as HTMLElement).getByText('Kendi hesabınızı silemezsiniz.')).toBeInTheDocument()
    expect(within(items[1] as HTMLElement).getByRole('button', { name: 'Sil' })).toBeEnabled()
  })

  it('parola 10 karakterden kısaysa göndermez; geçerliyse ekler ve parolayı temizler', async () => {
    const calls = setup({ 'POST /admin/users': (c) => ({ id: 'u3', ...(c.body as object) }) })
    const user = userEvent.setup()
    renderStudio('/studio/admins')
    await screen.findByRole('list', { name: 'Yönetici hesapları' })
    await user.type(screen.getByLabelText('Ad'), 'Can')
    await user.type(screen.getByLabelText('E-posta'), 'can@example.com')
    const pw = screen.getByLabelText('Parola')
    expect(pw).toHaveAttribute('type', 'password')
    await user.type(pw, 'kisa')
    await user.click(screen.getByRole('button', { name: 'Ekle' }))
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    expect(screen.getByText('Parola en az 10 karakter olmalı.')).toBeInTheDocument()

    await user.clear(pw)
    await user.type(pw, 'uzun-parola-123')
    await user.click(screen.getByRole('button', { name: 'Ekle' }))
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1)
    })
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Can', email: 'can@example.com', password: 'uzun-parola-123' })
    await waitFor(() => {
      expect(screen.getByLabelText('Parola')).toHaveValue('')
    })
  })

  it('72 baytı aşan parolayı istemcide uyarır', async () => {
    setup()
    const user = userEvent.setup()
    renderStudio('/studio/admins')
    await screen.findByRole('list', { name: 'Yönetici hesapları' })
    await user.type(screen.getByLabelText('Parola'), 'ş'.repeat(40))
    expect(screen.getByText('Parola 72 baytı aşıyor; özel karakterleri azaltın.')).toBeInTheDocument()
  })

  it.each([
    ['email_taken', 409, 'Bu e-posta adresi zaten kayıtlı.'],
    ['weak_password', 400, 'Şifre 10–128 karakter olmalı ve 72 baytı aşmamalı.'],
  ])('ekleme hatası %s çevrilir', async (code, status, text) => {
    setup({
      'POST /admin/users': () => {
        throw new ApiError(code, status)
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/admins')
    await screen.findByRole('list', { name: 'Yönetici hesapları' })
    await user.type(screen.getByLabelText('Ad'), 'Can')
    await user.type(screen.getByLabelText('E-posta'), 'can@example.com')
    await user.type(screen.getByLabelText('Parola'), 'uzun-parola-123')
    await user.click(screen.getByRole('button', { name: 'Ekle' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
  })

  it('onayla sonra siler', async () => {
    const calls = setup({ 'DELETE /admin/users/u2': () => ({}) })
    const user = userEvent.setup()
    renderStudio('/studio/admins')
    const list = await screen.findByRole('list', { name: 'Yönetici hesapları' })
    const row = within(list).getAllByRole('listitem')[1] as HTMLElement
    await user.click(within(row).getByRole('button', { name: 'Sil' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(within(row).getByRole('button', { name: 'Evet, sil' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.path === '/admin/users/u2')).toBe(true)
    })
  })

  it('last_admin hatasını çevirir', async () => {
    setup({
      'DELETE /admin/users/u2': () => {
        throw new ApiError('last_admin', 409)
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/admins')
    const list = await screen.findByRole('list', { name: 'Yönetici hesapları' })
    const row = within(list).getAllByRole('listitem')[1] as HTMLElement
    await user.click(within(row).getByRole('button', { name: 'Sil' }))
    await user.click(within(row).getByRole('button', { name: 'Evet, sil' }))
    expect(await screen.findByText('Son yönetici silinemez.')).toBeInTheDocument()
  })
})
