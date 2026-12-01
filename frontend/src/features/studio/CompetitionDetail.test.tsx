import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { CompetitionStatus, ReadinessReport } from '@/api/types'

import { COMP_ID, accessDefaults, makeCompetition, mockApi, renderStudio, type Handler } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

const ME = { id: 'u1', email: 'a@example.com', name: 'Aylin', ui_locale: null }
const URL = `/studio/competitions/${COMP_ID}`
const OK_REPORT: ReadinessReport = { ready: true, problems: [], warnings: [] }

function base(status: CompetitionStatus, extra: Record<string, Handler> = {}, report: ReadinessReport = OK_REPORT): Record<string, Handler> {
  return {
    'GET /me': () => ME,
    [`GET /competitions/${COMP_ID}`]: () => makeCompetition({ status }),
    [`GET /competitions/${COMP_ID}/readiness`]: () => report,
    [`GET /competitions/${COMP_ID}/results`]: () => ({ stages: [] }),
    ...accessDefaults(),
    ...extra,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
})
afterEach(() => {
  clearSession('admin')
})

describe('yaşam döngüsü düğmeleri durumla eşleşir', () => {
  const cases: [CompetitionStatus, string[]][] = [
    ['draft', ['Hazırla']],
    ['ready', ['Taslağa al']],
    ['live', ['Bitir']],
    ['finished', ['Arşivle']],
    ['archived', ['Arşivden çıkar']],
  ]
  const all = ['Hazırla', 'Taslağa al', 'Bitir', 'Arşivle', 'Arşivden çıkar']

  it.each(cases)('%s durumunda yalnız geçerli geçişler + kopyalama görünür', async (status, visible) => {
    mockApi(base(status))
    renderStudio(URL)
    await screen.findByRole('heading', { name: 'Yaşam döngüsü' })
    for (const name of all) {
      const q = screen.queryByRole('button', { name })
      if (visible.includes(name)) expect(q).toBeInTheDocument()
      else expect(q).not.toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: 'Prova kopyası al' })).toBeInTheDocument()
  })

  it('canlı yarışmada kilitli alanlar devre dışıdır, oturum iptali ve açıklama görünür', async () => {
    mockApi(base('live'))
    renderStudio(URL)
    expect(await screen.findByLabelText('Cevap modu')).toBeDisabled()
    expect(screen.getByLabelText('Varsayılan dil')).toBeDisabled()
    expect(screen.getByLabelText('Türkçe')).toBeDisabled()
    expect(screen.getByText(/içerik dilleri, varsayılan dil ve cevap modu değiştirilemez/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Oturumu iptal et' })).toBeDisabled()
    expect(screen.getByLabelText(/Yarışma başlığını yazın|yarışma başlığını yazın/)).toBeDisabled()
  })

  it('oturum iptali ABORT yazılmadan açılmaz ve ABORT gövdesini gönderir', async () => {
    const calls = mockApi(base('live', { [`POST /competitions/${COMP_ID}/sessions/current/abort`]: () => ({}) }))
    const user = userEvent.setup()
    renderStudio(URL)
    const btn = await screen.findByRole('button', { name: 'Oturumu iptal et' })
    expect(btn).toBeDisabled()
    await user.type(screen.getByLabelText('Onaylamak için ABORT yazın'), 'abort')
    expect(btn).toBeDisabled()
    await user.clear(screen.getByLabelText('Onaylamak için ABORT yazın'))
    await user.type(screen.getByLabelText('Onaylamak için ABORT yazın'), 'ABORT')
    await user.click(btn)
    expect(await screen.findByText('Oturum iptal edildi.')).toBeInTheDocument()
    expect(calls.find((c) => c.path.endsWith('/abort'))?.body).toEqual({ confirm: 'ABORT' })
  })

  it('Hazırla geçişi sunucuyu çağırır; hazırlık sorunları okunur etiketle listelenir ve düğmeyi kapatır', async () => {
    const calls = mockApi(
      base(
        'draft',
        { [`POST /competitions/${COMP_ID}/ready`]: () => makeCompetition({ status: 'ready' }) },
        {
          ready: false,
          problems: [{ code: 'not_enough_teams', ref_type: 'competition', ref_id: COMP_ID }],
          warnings: [{ code: 'missing_translation', ref_type: 'question', ref_id: COMP_ID, locale: 'en' }],
        },
      ),
    )
    renderStudio(URL)
    expect(await screen.findByText('İlk etapta en az 2 aktif grup gerekir.')).toBeInTheDocument()
    expect(screen.getByText('Çeviri eksik: İngilizce.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hazırla' })).toBeDisabled()
    expect(calls.some((c) => c.path.endsWith('/ready') && c.method === 'POST')).toBe(false)
  })

  it('rapor temizse Hazırla çalışır; 422 competition_not_ready çevrilir', async () => {
    mockApi(
      base('draft', {
        [`POST /competitions/${COMP_ID}/ready`]: () => {
          throw new ApiError('competition_not_ready', 422)
        },
      }),
    )
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Hazırla' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Yarışma henüz başlamaya hazır değil.')
  })

  it('Bitir onay ister; 409 session_open çevrilir', async () => {
    const calls = mockApi(
      base('live', {
        [`POST /competitions/${COMP_ID}/finish`]: () => {
          throw new ApiError('session_open', 409)
        },
      }),
    )
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Bitir' }))
    expect(calls.some((c) => c.path.endsWith('/finish'))).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Evet, bitir' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Zaten açık bir oturum var.')
  })

  it('prova kopyası yeni yarışmaya götürür', async () => {
    const copyId = '22222222-2222-4222-8222-222222222222'
    mockApi(
      base('finished', {
        [`POST /competitions/${COMP_ID}/clone`]: () => makeCompetition({ id: copyId, title: { tr: 'Okullar Yarışması (prova)' } }),
        [`GET /competitions/${copyId}`]: () => makeCompetition({ id: copyId, title: { tr: 'Okullar Yarışması (prova)' } }),
        [`GET /competitions/${copyId}/readiness`]: () => OK_REPORT,
      }),
    )
    const user = userEvent.setup()
    const { router } = renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Prova kopyası al' }))
    expect(await screen.findByRole('heading', { name: 'Okullar Yarışması (prova)' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/studio/competitions/${copyId}`)
  })
})

describe('ayarlar', () => {
  it('PATCH gövdesi gönderilir; 409 competition_live çevrilir', async () => {
    const calls = mockApi(
      base('ready', {
        [`PATCH /competitions/${COMP_ID}`]: () => {
          throw new ApiError('competition_live', 409)
        },
      }),
    )
    const user = userEvent.setup()
    renderStudio(URL)
    expect(await screen.findByText(/Başlık ya da içerik dilleri değişirse/)).toBeInTheDocument()
    const title = screen.getByLabelText(/Başlık \(Türkçe\)/)
    await user.clear(title)
    await user.type(title, 'Yeni Ad')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Yarışma canlıyken bu işlem ya da değişiklik yapılamaz.')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      title: { tr: 'Yeni Ad', en: 'Schools Quiz' },
      description: {},
      players_enabled: true,
      content_locales: ['tr', 'en'],
      default_locale: 'tr',
      answer_mode: 'players',
    })
  })

  it('canlıyken PATCH kilitli alanları göndermez', async () => {
    const calls = mockApi(base('live', { [`PATCH /competitions/${COMP_ID}`]: () => makeCompetition({ status: 'live' }) }))
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Kaydedildi.')).toBeInTheDocument()
    expect(Object.keys(calls.find((c) => c.method === 'PATCH')?.body as object).sort()).toEqual(['description', 'players_enabled', 'title'])
  })

  it('etap/grup/soru bölümlerine bağlantılar vardır ve etap sayfası açılır', async () => {
    mockApi(base('draft', { [`GET /competitions/${COMP_ID}/stages`]: () => [], 'GET /scoring-rules': () => ['fixed'] }))
    const user = userEvent.setup()
    renderStudio(URL)
    const nav = await screen.findByRole('navigation', { name: 'Yarışma içeriği' })
    expect(within(nav).getAllByRole('link')).toHaveLength(3)
    await user.click(within(nav).getByRole('link', { name: /Etaplar/ }))
    expect(await screen.findByText('Henüz etap yok.')).toBeInTheDocument()
  })
})

describe('silme', () => {
  it('başlık yazılmadan silinemez; confirm_title gönderilir ve listeye dönülür', async () => {
    const calls = mockApi(
      base('draft', {
        [`DELETE /competitions/${COMP_ID}`]: () => ({}),
        'GET /competitions': () => ({ items: [], next_cursor: null }),
      }),
    )
    const user = userEvent.setup()
    const { router } = renderStudio(URL)
    const del = await screen.findByRole('button', { name: 'Kalıcı olarak sil' })
    expect(screen.getByText(/Silme geri alınamaz/)).toBeInTheDocument()
    expect(del).toBeDisabled()
    const input = screen.getByLabelText(/Onaylamak için yarışma başlığını yazın/)
    await user.type(input, 'Okullar Yarışma')
    expect(del).toBeDisabled()
    await user.type(input, 'sı')
    expect(del).toBeEnabled()
    await user.click(del)
    expect(await screen.findByText('Henüz yarışma yok.')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ confirm_title: 'Okullar Yarışması' })
    expect(router.state.location.pathname).toBe('/studio/competitions')
  })

  it('sunucu reddi (session_open) çevrilir ve sayfa açık kalır', async () => {
    mockApi(
      base('draft', {
        [`DELETE /competitions/${COMP_ID}`]: () => {
          throw new ApiError('session_open', 409)
        },
      }),
    )
    const user = userEvent.setup()
    renderStudio(URL)
    await user.type(await screen.findByLabelText(/Onaylamak için yarışma başlığını yazın/), 'Okullar Yarışması')
    await user.click(screen.getByRole('button', { name: 'Kalıcı olarak sil' }))
    expect(await screen.findByText('Zaten açık bir oturum var.')).toBeInTheDocument()
  })
})

describe('host PIN', () => {
  it('PIN gönderilir, alan temizlenir ve PIN hiçbir yerde geri gösterilmez', async () => {
    const calls = mockApi(base('draft', { [`PUT /competitions/${COMP_ID}/host-pin`]: () => ({ host_pin_set: true }) }))
    const user = userEvent.setup()
    renderStudio(URL)
    const input = await screen.findByLabelText('Yeni PIN')
    expect(input).toHaveAttribute('type', 'password')
    const submit = screen.getByRole('button', { name: 'PIN belirle' })
    await user.type(input, '12ab')
    expect(input).toHaveValue('12')
    expect(submit).toBeDisabled()
    await user.clear(input)
    await user.type(input, '482915')
    await user.click(submit)
    expect(await screen.findByText(/PIN kaydedildi/)).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ pin: '482915' })
    expect(input).toHaveValue('')
    expect(document.body.textContent).not.toContain('482915')
    expect(Array.from(document.querySelectorAll('input')).every((i) => !i.value.includes('482915'))).toBe(true)
  })

  it('weak_pin çevrilir ve alan yine temizlenir', async () => {
    mockApi(
      base('draft', {
        [`PUT /competitions/${COMP_ID}/host-pin`]: () => {
          throw new ApiError('weak_pin', 400)
        },
      }),
    )
    const user = userEvent.setup()
    renderStudio(URL)
    const input = await screen.findByLabelText('Yeni PIN')
    await user.type(input, '111111')
    await user.click(screen.getByRole('button', { name: 'PIN belirle' }))
    expect(await screen.findByText('PIN çok kolay tahmin edilebilir. Başka bir PIN seçin.')).toBeInTheDocument()
    expect(input).toHaveValue('')
  })

  it('PIN belirliyse "sıfırla" ve onaylı "kaldır" görünür; durum metni PIN değerini içermez', async () => {
    const calls = mockApi({
      ...base('draft'),
      [`GET /competitions/${COMP_ID}`]: () => makeCompetition({ host_pin_set: true }),
      [`DELETE /competitions/${COMP_ID}/host-pin`]: () => ({}),
    })
    const user = userEvent.setup()
    renderStudio(URL)
    expect(await screen.findByText(/PIN belirlenmiş/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "PIN'i sıfırla" })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: "PIN'i kaldır" }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Evet, kaldır' }))
    expect(await screen.findByText(/PIN kaldırıldı/)).toBeInTheDocument()
  })
})
