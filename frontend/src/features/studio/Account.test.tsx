import { screen, waitFor } from '@testing-library/react'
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

  it('adı değiştirir; hata girilen adı silmez', async () => {
    let fail = true
    let name = 'Aylin'
    const calls = mockApi({
      'GET /me': () => ({ ...ME, name }),
      'PUT /me/name': () => {
        if (fail) throw new ApiError('rate_limited', 429)
        name = 'Kulüp'
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/account')
    const input = await screen.findByLabelText('Ad')
    const save = screen.getByRole('button', { name: 'Adı kaydet' })
    expect(save).toBeDisabled()
    await user.clear(input)
    expect(save).toBeDisabled()
    await user.type(input, ' Kulüp ')
    await user.click(save)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(input).toHaveValue(' Kulüp ')
    fail = false
    await user.click(save)
    expect(await screen.findByText('Hesap adı değişti.')).toBeInTheDocument()
    expect(input).toHaveValue('Kulüp')
    expect(calls.filter((c) => c.method === 'PUT').at(-1)?.body).toEqual({ name: 'Kulüp' })
  })

  it('paketi, kullanımı ve kısıtlamanın bitişini gösterir; sunucu kullanımı göndermezse yalnız sınır yazar', async () => {
    const base = { ...ME, plan: 'limited', capabilities: { explore: true, share: false, media_quota_mb: 100, open_games: 1, teams_per_game: 20 } }
    let me: object = { ...base, media_bytes: 100 * 1024 ** 2, overrides: [{ capability: 'share', value: 0, expires_at: '2027-01-10T10:00:00Z', reason: 'Üst üste reklam' }] }
    mockApi({ 'GET /me': () => me })
    const { qc } = renderStudio('/studio/account')
    const plan = await screen.findByRole('region', { name: 'Paketiniz' })
    expect(plan).toHaveTextContent('Kısıtlı')
    expect(plan).not.toHaveTextContent('MB')
    const storage = screen.getByRole('region', { name: 'Depolama' })
    expect(storage).toHaveTextContent('100 MB / 100 MB')
    expect(storage).toHaveTextContent('Alanınız dolu.')
    expect(plan).toHaveTextContent('Sebep: Üst üste reklam')
    expect(plan).toHaveTextContent(/Kapalı \(10 Oca 2027.* tarihine kadar\)/)
    me = base
    await qc.invalidateQueries({ queryKey: ['studio', 'me'] })
    await waitFor(() => {
      expect(storage).not.toHaveTextContent('/ 100 MB')
    })
    expect(storage).toHaveTextContent('100 MB')
  })
})
