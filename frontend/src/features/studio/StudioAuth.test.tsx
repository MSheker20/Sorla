import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, getToken, setSession } from '@/api/session'
import type { GameListItem } from '@/api/types'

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
      'GET /quizzes': () => LIST,
    })
    const user = userEvent.setup()
    renderStudio('/studio/quizzes')
    expect(await screen.findByRole('heading', { name: 'Stüdyo girişi' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(calls.some((c) => c.path === '/quizzes')).toBe(false)

    await fillAndSubmit(user)

    expect(await screen.findByRole('link', { name: 'Bahar Yarışması' })).toBeInTheDocument()
    expect(getToken('admin')).toBe('jwt.secret.token')
    expect(document.body.textContent).not.toContain('jwt.secret.token')
    const login = calls.find((c) => c.path === '/auth/login')
    expect(login?.body).toEqual({ email: 'a@example.com', password: 'gizli-sifre-123' })
    await user.click(await screen.findByRole('button', { name: 'Hesap' }))
    expect(screen.getByText('Aylin')).toBeInTheDocument()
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
  it('/studio anasayfadır: açık oyuna dönülür ya da bitirilir, son sonuç bağlantısı oyunu açar; logo anasayfaya götürür', async () => {
    const game = (id: string, over: Partial<GameListItem>): GameListItem => ({
      id, quiz_id: 'q-1', competition_id: null, title: { tr: 'Bilgi yarışı' }, join_mode: 'open', status: 'open', started_at: '2026-12-24T10:00:00Z',
      finished_at: null, team_count: 3, stage_count: 1, winner: null, ...over,
    })
    let open = [game('g-1', {})]
    const calls = mockApi({
      'GET /me': () => ME,
      'GET /quizzes': () => LIST,
      'GET /games': () => ({ open, finished: [game('g-2', { quiz_id: null, competition_id: 'c-1', title: { tr: 'Final' }, status: 'finished', winner: { name: { tr: 'Edirne' } } })] }),
      'POST /games/g-1/finish': () => {
        open = []
        return {}
      },
    })
    setSession('admin', 'tok')
    const user = userEvent.setup()
    const { router } = renderStudio('/studio')
    expect(await screen.findByRole('button', { name: 'Devam: Bilgi yarışı' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sonuçları gör: Final' })).toHaveAttribute('href', '/studio/competitions/c-1/games?oyun=g-2')
    expect(screen.getByText(/Kazanan: Edirne/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Bitir: Bilgi yarışı' }))
    await user.click(screen.getByRole('button', { name: 'Evet, bitir' }))
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Açık oyunlar' })).not.toBeInTheDocument()
    })
    expect(calls.some((c) => c.path === '/games/g-1/finish')).toBe(true)
    await user.click(screen.getByRole('link', { name: 'Bütün quizler' }))
    expect(await screen.findByRole('heading', { name: 'Quizler' })).toBeInTheDocument()
    await user.click(screen.getAllByRole('link', { name: /Anasayfa/ })[0] as HTMLElement)
    expect(await screen.findByRole('heading', { name: 'Anasayfa' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/studio')
  })

  it('oturum kendiliğinden kapanınca (401) giriş ve "oturum sona erdi" bildirimi çıkar', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /quizzes': () => LIST })
    setSession('admin', 'tok')
    renderStudio('/studio/quizzes')
    await screen.findByRole('link', { name: 'Bahar Yarışması' })
    act(() => {
      clearSession('admin') // apiRequest 401'de bunu yapar
    })
    expect(await screen.findByRole('heading', { name: 'Stüdyo girişi' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Oturumunuz sona erdi')
  })

  it('çıkış oturumu siler ve bildirim göstermeden girişe döner', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /quizzes': () => LIST })
    setSession('admin', 'tok')
    const user = userEvent.setup()
    renderStudio('/studio/quizzes')
    await user.click(await screen.findByRole('button', { name: 'Hesap' }))
    await user.click(screen.getByRole('button', { name: 'Çıkış' }))
    expect(await screen.findByRole('heading', { name: 'Stüdyo girişi' })).toBeInTheDocument()
    expect(getToken('admin')).toBeNull()
    await waitFor(() => {
      expect(screen.queryByText(/Oturumunuz sona erdi/)).not.toBeInTheDocument()
    })
  })

  it('görünüm seçimi hemen uygulanır ve hatırlanır; seçim yoksa cihaz izlenir', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /quizzes': () => LIST })
    setSession('admin', 'tok')
    const user = userEvent.setup()
    renderStudio('/studio/quizzes')
    await user.click(await screen.findByRole('button', { name: 'Hesap' }))
    expect(document.documentElement.dataset.theme).toBeUndefined()
    await user.click(screen.getByRole('button', { name: 'Koyu' }))
    expect(document.documentElement.dataset.theme).toBe('ink')
    expect(localStorage.getItem('sorla.studio.look')).toBe('dark')
    await user.click(screen.getByRole('button', { name: 'Cihaza göre' }))
    expect(document.documentElement.dataset.theme).toBeUndefined()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: 'Koyu' })).not.toBeInTheDocument()
  })

  it('menü küçülür ve tercih hatırlanır; bağlantı adları kalır', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /quizzes': () => LIST })
    setSession('admin', 'tok')
    const user = userEvent.setup()
    renderStudio('/studio/quizzes')
    await user.click(await screen.findByRole('button', { name: 'Menüyü küçült' }))
    expect(screen.getByRole('button', { name: 'Menüyü büyüt' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('link', { name: 'Temalar' })).toBeInTheDocument()
    expect(localStorage.getItem('sorla.studio.menu')).toBe('small')
  })
})

describe('hesap isteme', () => {
  const openForm = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
    await user.click(await screen.findByRole('button', { name: 'Hesap isteyin' }))
  }

  it('düğme kartı forma çevirir, odak ada gider; geri dönünce düğmeye döner', async () => {
    mockApi({})
    const user = userEvent.setup()
    const { router } = renderStudio('/studio/quizzes')
    await openForm(user)
    expect(screen.getByRole('heading', { level: 1, name: 'Hesap isteyin' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Şifre')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Adınız')).toHaveFocus()
    expect(screen.getByRole('radio', { name: 'Okul' })).toBeChecked()
    expect(router.state.location).toMatchObject({ pathname: '/studio/quizzes', hash: '#hesap-iste' })
    await user.click(screen.getByRole('button', { name: 'Girişe dön' }))
    expect(screen.getByRole('button', { name: 'Hesap isteyin' })).toHaveFocus()
    expect(router.state.location).toMatchObject({ pathname: '/studio/quizzes', hash: '' })
  })

  it('eksik alanları söyler ve ilk hatalıya odaklanır; istek göndermez', async () => {
    const calls = mockApi({})
    const user = userEvent.setup()
    renderStudio('/studio#hesap-iste')
    await user.click(await screen.findByRole('button', { name: 'İsteği gönder' }))
    const name = screen.getByLabelText('Adınız')
    expect(name).toHaveFocus()
    expect(name).toHaveAccessibleDescription('Adınızı yazın.')
    expect(screen.getByLabelText('E-posta')).toHaveAccessibleDescription('Geçerli bir e-posta adresi girin.')
    await user.type(name, 'Aylin')
    await user.type(screen.getByLabelText('E-posta'), 'aylin@')
    await user.click(screen.getByRole('button', { name: 'İsteği gönder' }))
    expect(screen.getByLabelText('E-posta')).toHaveFocus()
    expect(name).toHaveAttribute('aria-invalid', 'false')
    expect(calls).toHaveLength(0)
  })

  it('kırpılmış bilgileri gönderir ve alındığını söyler', async () => {
    const calls = mockApi({ 'POST /auth/account-request': () => ({}) })
    const user = userEvent.setup()
    renderStudio('/studio#hesap-iste')
    await user.type(await screen.findByLabelText('Adınız'), '  Aylin Ak ')
    await user.type(screen.getByLabelText('E-posta'), 'aylin@example.com')
    await user.click(screen.getByRole('radio', { name: 'Kulüp' }))
    await user.type(screen.getByLabelText(/Kısa not/), ' Satranç kulübü ')
    await user.click(screen.getByRole('button', { name: 'İsteği gönder' }))
    expect(await screen.findByRole('heading', { name: 'İsteğiniz alındı' })).toBeInTheDocument()
    expect(screen.getByText('Hesabınız açılınca şifre belirleme bağlantısı aylin@example.com adresine gelecek.')).toBeInTheDocument()
    expect(calls[0]?.body).toEqual({ name: 'Aylin Ak', email: 'aylin@example.com', place: 'club', note: 'Satranç kulübü', locale: 'tr' })
    const back = screen.getByRole('button', { name: 'Girişe dön' })
    expect(back).toHaveFocus()
    await user.click(back)
    expect(screen.getByRole('button', { name: 'Hesap isteyin' })).toHaveFocus()
  })

  it('sunucu hatasını çevirir ve girileni korur; alan hatasını alanına bağlar', async () => {
    let code = 'rate_limited'
    mockApi({
      'POST /auth/account-request': () => {
        throw new ApiError(code, code === 'rate_limited' ? 429 : 422)
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio#hesap-iste')
    await user.type(await screen.findByLabelText('Adınız'), 'Aylin')
    await user.type(screen.getByLabelText('E-posta'), 'aylin@example.com')
    await user.click(screen.getByRole('button', { name: 'İsteği gönder' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Çok fazla deneme yapıldı.')
    expect(screen.getByLabelText('Adınız')).toHaveValue('Aylin')
    code = 'invalid_name'
    await user.click(screen.getByRole('button', { name: 'İsteği gönder' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Adınız')).toHaveFocus()
    })
    expect(screen.getByLabelText('Adınız')).toHaveAccessibleDescription(/Ad 1–80 karakter/)
  })
})
