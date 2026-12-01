import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, getToken, setSession } from '@/api/session'

import { makeListItem, mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

const ME = { id: 'u1', email: 'a@example.com', name: 'Aylin', ui_locale: null }
const LIST = { items: [makeListItem('c1', 'Bahar Yarışması')], next_cursor: null }

beforeEach(() => {
  vi.clearAllMocks()
  clearSession('admin')
})
afterEach(() => {
  clearSession('admin')
})

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>, email = 'a@example.com', password = 'gizli-sifre-123'): Promise<void> {
  await user.type(await screen.findByLabelText('E-posta'), email)
  await user.type(screen.getByLabelText('Şifre'), password)
  await user.click(screen.getByRole('button', { name: 'Giriş' }))
}

describe('stüdyo girişi', () => {
  it('oturum yoksa korumalı rota girişe düşer; giriş sonrası aynı sayfa açılır ve JWT ekranda yoktur', async () => {
    const calls = mockApi({
      'POST /auth/login': () => ({ token: 'jwt.secret.token', expires_at: '2026-12-01T00:00:00Z', user: ME }),
      'GET /me': () => ME,
      'GET /competitions': () => LIST,
    })
    const user = userEvent.setup()
    renderStudio('/studio/competitions')
    expect(await screen.findByRole('heading', { name: 'Stüdyo girişi' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(calls.some((c) => c.path === '/competitions')).toBe(false)

    await fillAndSubmit(user)

    expect(await screen.findByRole('link', { name: 'Bahar Yarışması' })).toBeInTheDocument()
    expect(getToken('admin')).toBe('jwt.secret.token')
    expect(document.body.textContent).not.toContain('jwt.secret.token')
    const login = calls.find((c) => c.path === '/auth/login')
    expect(login?.body).toEqual({ email: 'a@example.com', password: 'gizli-sifre-123' })
    expect(await screen.findByText('Aylin')).toBeInTheDocument()
  })

  it('invalid_credentials çevrilir ve şifre alanı temizlenir', async () => {
    mockApi({
      'POST /auth/login': () => {
        throw new ApiError('invalid_credentials', 401)
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio')
    await fillAndSubmit(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('E-posta ya da şifre hatalı.')
    expect(screen.getByLabelText('Şifre')).toHaveValue('')
    expect(getToken('admin')).toBeNull()
  })

  it('account_locked (423) Retry-After geri sayımını gösterir ve Giriş kapanır', async () => {
    mockApi({
      'POST /auth/login': () => {
        throw new ApiError('account_locked', 423, 75)
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio')
    await fillAndSubmit(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('Kalan süre 01:15')
    await user.type(screen.getByLabelText('Şifre'), 'baska')
    expect(screen.getByRole('button', { name: 'Giriş' })).toBeDisabled()
  })

  it('çift gönderim tek istek üretir', async () => {
    let resolve: (v: unknown) => void = () => undefined
    const calls = mockApi({
      'POST /auth/login': () => new Promise((r) => { resolve = r }),
    })
    const user = userEvent.setup()
    renderStudio('/studio')
    await user.type(await screen.findByLabelText('E-posta'), 'a@example.com')
    await user.type(screen.getByLabelText('Şifre'), 'gizli-sifre-123')
    await user.dblClick(screen.getByRole('button', { name: 'Giriş' }))
    expect(calls.filter((c) => c.path === '/auth/login')).toHaveLength(1)
    await act(async () => {
      resolve({ token: 't', expires_at: '', user: ME })
      await Promise.resolve()
    })
  })
})

describe('oturum ve yönlendirme', () => {
  it('oturumla /studio yarışmalara yönlenir', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /competitions': () => LIST })
    setSession('admin', 'tok')
    const { router } = renderStudio('/studio')
    expect(await screen.findByRole('heading', { name: 'Yarışmalar' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/studio/competitions')
  })

  it('oturum kendiliğinden kapanınca (401) giriş ve "oturum sona erdi" bildirimi çıkar', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /competitions': () => LIST })
    setSession('admin', 'tok')
    renderStudio('/studio/competitions')
    await screen.findByRole('link', { name: 'Bahar Yarışması' })
    act(() => {
      clearSession('admin') // apiRequest 401'de bunu yapar
    })
    expect(await screen.findByRole('heading', { name: 'Stüdyo girişi' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Oturumunuz sona erdi')
  })

  it('çıkış oturumu siler ve bildirim göstermeden girişe döner', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /competitions': () => LIST })
    setSession('admin', 'tok')
    const user = userEvent.setup()
    renderStudio('/studio/competitions')
    await user.click(await screen.findByRole('button', { name: 'Çıkış' }))
    expect(await screen.findByRole('heading', { name: 'Stüdyo girişi' })).toBeInTheDocument()
    expect(getToken('admin')).toBeNull()
    await waitFor(() => {
      expect(screen.queryByText(/Oturumunuz sona erdi/)).not.toBeInTheDocument()
    })
  })
})
