import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'

import { COMP_ID, makeCompetition, makeListItem, mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

const ME = { id: 'u1', email: 'a@example.com', name: 'Aylin', ui_locale: null }

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
})
afterEach(() => {
  clearSession('admin')
})

describe('yarışma listesi', () => {
  it('satırları, durum etiketini ve sayıları gösterir; imleçle daha fazlasını yükler', async () => {
    const calls = mockApi({
      'GET /me': () => ME,
      'GET /competitions': (c) =>
        c.query?.cursor === 'cur1'
          ? { items: [makeListItem('c3', 'Üçüncü', 'archived')], next_cursor: null }
          : { items: [makeListItem('c1', 'Birinci', 'live'), makeListItem('c2', 'İkinci')], next_cursor: 'cur1' },
    })
    const user = userEvent.setup()
    renderStudio('/studio/competitions')
    const link = await screen.findByRole('link', { name: 'Birinci' })
    expect(link).toHaveAttribute('href', '/studio/competitions/c1')
    const row = link.closest('tr')
    expect(row).not.toBeNull()
    if (row) expect(within(row).getByText('Canlı')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Daha fazla yükle' }))
    expect(await screen.findByRole('link', { name: 'Üçüncü' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Daha fazla yükle' })).not.toBeInTheDocument()
    expect(calls.filter((c) => c.path === '/competitions').map((c) => c.query?.cursor)).toEqual([undefined, 'cur1'])
  })

  it('durum süzgeci sorguya status ekler', async () => {
    const calls = mockApi({ 'GET /me': () => ME, 'GET /competitions': () => ({ items: [], next_cursor: null }) })
    const user = userEvent.setup()
    const { router } = renderStudio('/studio/competitions')
    await screen.findByText('Henüz yarışma yok.')
    await user.selectOptions(screen.getByLabelText('Duruma göre süz'), 'ready')
    expect(await screen.findByText('Bu durumda yarışma yok.')).toBeInTheDocument()
    expect(router.state.location.search).toBe('?status=ready')
    expect(calls.at(-1)?.query?.status).toBe('ready')
  })

  it('boş durum tek eylemle yeni yarışmaya götürür; hata çevrilir', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /competitions': () => ({ items: [], next_cursor: null }) })
    renderStudio('/studio/competitions')
    expect(await screen.findByRole('link', { name: 'İlk yarışmanı oluştur' })).toHaveAttribute('href', '/studio/competitions/new')
  })

  it('liste hatası errors.<kod> ile gösterilir', async () => {
    mockApi({
      'GET /me': () => ME,
      'GET /competitions': () => {
        throw new ApiError('db_unavailable', 503)
      },
    })
    renderStudio('/studio/competitions')
    expect(await screen.findByRole('alert')).toHaveTextContent('Veritabanına şu an ulaşılamıyor.')
  })
})

describe('yarışma oluşturma', () => {
  it('boş başlıkta sunucuya gitmeden alan hatası verir', async () => {
    const calls = mockApi({ 'GET /me': () => ME })
    const user = userEvent.setup()
    renderStudio('/studio/competitions/new')
    await user.click(await screen.findByRole('button', { name: 'Oluştur' }))
    expect(screen.getByText('Bu alan zorunlu.')).toBeInTheDocument()
    expect(screen.getByLabelText(/Başlık \(Türkçe\)/)).toHaveAttribute('aria-invalid', 'true')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('gövdeyi sunucu sözleşmesine göre gönderir ve detaya gider', async () => {
    const calls = mockApi({
      'GET /me': () => ME,
      'POST /competitions': () => makeCompetition(),
      [`GET /competitions/${COMP_ID}`]: () => makeCompetition(),
      [`GET /competitions/${COMP_ID}/readiness`]: () => ({ ready: false, problems: [], warnings: [] }),
    })
    const user = userEvent.setup()
    const { router } = renderStudio('/studio/competitions/new')
    await user.type(await screen.findByLabelText(/Başlık \(Türkçe\)/), '  Bahar Kupası ')
    await user.click(screen.getByLabelText('İngilizce'))
    await user.type(screen.getByLabelText(/Başlık \(İngilizce\)/), 'Spring Cup')
    await user.selectOptions(screen.getByLabelText('Cevap modu'), 'both')
    await user.click(screen.getByRole('button', { name: 'Oluştur' }))
    await screen.findByRole('heading', { name: 'Okullar Yarışması' })
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      title: { tr: 'Bahar Kupası', en: 'Spring Cup' },
      description: {},
      content_locales: ['tr', 'en'],
      default_locale: 'tr',
      answer_mode: 'both',
      players_enabled: true,
    })
    expect(router.state.location.pathname).toBe(`/studio/competitions/${COMP_ID}`)
  })

  it('sunucu kodu (unsupported_locale) çevrilerek gösterilir', async () => {
    mockApi({
      'GET /me': () => ME,
      'POST /competitions': () => {
        throw new ApiError('unsupported_locale', 400)
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/competitions/new')
    await user.type(await screen.findByLabelText(/Başlık \(Türkçe\)/), 'X')
    await user.click(screen.getByRole('button', { name: 'Oluştur' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu dil desteklenmiyor.')
  })
})
