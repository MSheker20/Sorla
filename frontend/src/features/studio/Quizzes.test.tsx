import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearSession, getSession, setSession } from '@/api/session'

import { ME, QUIZ_ID, makeListItem, makeQuestion, makeQuiz, mockApi, renderStudio, type Call } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn(), apiDownload: vi.fn(), saveBlob: vi.fn() }
})

const page = (...items: ReturnType<typeof makeListItem>[]): { items: typeof items; next_cursor: null } => ({ items, next_cursor: null })

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
})
afterEach(() => {
  clearSession('admin')
  clearSession('host')
})

describe('quiz kütüphanesi', () => {
  it('kartlar sayıları ve açık oyun rozetini gösterir; arama q gönderir', async () => {
    const calls = mockApi({
      'GET /me': () => ME,
      'GET /quizzes': (c) =>
        (c.query as { q?: string } | undefined)?.q === 'fen'
          ? page(makeListItem('q2', 'Fen 7'))
          : page(makeListItem('q1', 'Tarih', { open_game_id: 'g1', question_count: 1 }), makeListItem('q2', 'Fen 7')),
    })
    const user = userEvent.setup()
    renderStudio('/studio/quizzes')
    const card = (await screen.findByRole('link', { name: 'Tarih' })).closest('li') as HTMLElement
    expect(within(card).getByText('1 soru · Hiç oynanmadı')).toBeInTheDocument()
    expect(within(card).getByText('Açık oyun')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Devam: Tarih' })).toBeInTheDocument()

    await user.type(screen.getByLabelText('Quiz ara'), 'fen')
    // Yavaş makinede önce "f" aranabilir ve yüklenirken liste boşalır; bu yüzden asıl istek de beklenir.
    await waitFor(() => {
      expect(calls.some((c) => (c.query as { q?: string } | undefined)?.q === 'fen')).toBe(true)
      expect(screen.getByRole('link', { name: 'Fen 7' })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Tarih' })).not.toBeInTheDocument()
    })
  })

  it('açık oyun şeridi oyuna döndürür; eksik soru sayısı ve ⋯ menüsü kartta görünür', async () => {
    const open = makeListItem('q1', 'Tarih', { open_game_id: 'g1' })
    mockApi({
      'GET /me': () => ME,
      'GET /quizzes': () => ({ ...page(open, makeListItem('q2', 'Fen 7', { incomplete_count: 2 })), resume: { quiz: open, question: 3, team_count: 14 } }),
    })
    const user = userEvent.setup()
    renderStudio('/studio/quizzes')
    const strip = await screen.findByRole('region', { name: 'Kaldığınız yerden devam edin' })
    expect(within(strip).getByText('3. soruda kaldı, 14 grup')).toBeInTheDocument()
    expect(within(strip).getByRole('button', { name: 'Oyuna dön: Tarih' })).toBeInTheDocument()
    expect(screen.getByText('2 soru eksik')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Fen 7 için diğer eylemler' }))
    expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Geçmiş oyunlar' })).toBeInTheDocument()
  })

  it('sorusu olmayan quizde Oyna yerine "Soru ekle" durur; sekme adı sayfayı söyler', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /quizzes': () => page(makeListItem('q1', 'Tarih', { question_count: 0 })) })
    const user = userEvent.setup()
    renderStudio('/studio/quizzes')
    expect(await screen.findByRole('link', { name: 'Soru ekle: Tarih' })).toHaveAttribute('href', '/studio/quizzes/q1')
    expect(screen.queryByRole('button', { name: 'Oyna: Tarih' })).not.toBeInTheDocument()
    expect(document.title).toBe('Quizler · Sorla')
    await user.click(screen.getByRole('button', { name: 'Tarih için diğer eylemler' }))
    expect(within(screen.getByRole('menu')).queryByRole('menuitem', { name: 'Oyna' })).not.toBeInTheDocument()
  })

  it('boş kütüphane tek eylemli boş durum gösterir', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /quizzes': () => page() })
    renderStudio('/studio/quizzes')
    expect(await screen.findByText('Henüz quiz yok.')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /quiz/i }).length).toBeGreaterThan(0)
  })

  it('"Devam" yeni host oturumu açar ve token host rotasına aktarılır', async () => {
    mockApi({
      'GET /me': () => ME,
      'GET /quizzes': () => page(makeListItem('q1', 'Tarih', { open_game_id: 'g1' })),
      'POST /games/g1/host-sessions': () => ({ host_token: 'shk_abc', expires_at: '2026-12-06T00:00:00Z' }),
    })
    const user = userEvent.setup()
    const { router } = renderStudio('/studio/quizzes')
    await user.click(await screen.findByRole('button', { name: 'Devam: Tarih' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/host/g1')
    })
    expect(getSession('host')).toEqual({ token: 'shk_abc', gameId: 'g1' })
  })
})

describe('Oyna diyaloğu', () => {
  const base = (extra: Record<string, (c: Call) => unknown> = {}): Call[] =>
    mockApi({
      'GET /me': () => ME,
      [`GET /quizzes/${QUIZ_ID}`]: () => makeQuiz({ question_count: 4 }),
      [`GET /quizzes/${QUIZ_ID}/readiness`]: () => ({ ready: true, problems: [], warnings: [] }),
      [`GET /quizzes/${QUIZ_ID}/questions`]: () => [makeQuestion('q1', 'Soru')],
      ...extra,
    })

  it('açık giriş: request_id ile açar, host token oturuma yazılır ve host paneline gider', async () => {
    const calls = base({
      [`POST /quizzes/${QUIZ_ID}/games`]: () => ({ game: { id: 'g9' }, host_token: 'shk_new', host_expires_at: '2026-12-06T00:00:00Z' }),
    })
    const user = userEvent.setup()
    const { router } = renderStudio(`/studio/quizzes/${QUIZ_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Oyna' }))
    const dialog = await screen.findByRole('dialog', { name: 'Oyunu başlat' })
    await user.click(await within(dialog).findByRole('button', { name: 'Başlat' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/host/g9')
    })
    expect(calls.find((c) => c.path.endsWith('/readiness'))).toMatchObject({ query: undefined })
    const body = calls.find((c) => c.method === 'POST')?.body as { request_id: string }
    expect(body.request_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(body).toStrictEqual({ request_id: body.request_id })
    expect(getSession('host')).toEqual({ token: 'shk_new', gameId: 'g9' })
  })

  it('hazırlık sorunları satır satır listelenir ve Başlat kapanır', async () => {
    base({ [`GET /quizzes/${QUIZ_ID}/readiness`]: () => ({ ready: false, problems: [{ code: 'no_questions', ref_type: 'quiz', ref_id: QUIZ_ID }], warnings: [] }) })
    const user = userEvent.setup()
    renderStudio(`/studio/quizzes/${QUIZ_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Oyna' }))
    const dialog = await screen.findByRole('dialog', { name: 'Oyunu başlat' })
    expect(await within(dialog).findByText('Quiz’de hiç soru yok.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Başlat' })).toBeDisabled()
  })

  it('eksik soru varsa numarasını söyler ve "Soruya git" o soruyu açar', async () => {
    base({
      [`GET /quizzes/${QUIZ_ID}/questions`]: () => [makeQuestion('q1', 'Birinci'), makeQuestion('q2', 'İkinci')],
      [`GET /quizzes/${QUIZ_ID}/readiness`]: () => ({ ready: false, problems: [{ code: 'missing_default_text', ref_type: 'question', ref_id: 'q2' }], warnings: [] }),
    })
    const user = userEvent.setup()
    renderStudio(`/studio/quizzes/${QUIZ_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Oyna' }))
    const dialog = await screen.findByRole('dialog', { name: 'Oyunu başlat' })
    expect(await within(dialog).findByText('2. soru eksik')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('link', { name: 'Soruya git' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByDisplayValue('İkinci')).toBeInTheDocument()
  })

  it('409 game_open: hata gösterilir ve "Açık oyuna git" host oturumu açar', async () => {
    const { ApiError } = await import('@/api/client')
    base({
      [`POST /quizzes/${QUIZ_ID}/games`]: () => {
        throw new ApiError('game_open', 409, null, { game_id: 'g5' })
      },
      'POST /games/g5/host-sessions': () => ({ host_token: 'shk_x', expires_at: '' }),
    })
    const user = userEvent.setup()
    const { router } = renderStudio(`/studio/quizzes/${QUIZ_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Oyna' }))
    const dialog = await screen.findByRole('dialog', { name: 'Oyunu başlat' })
    await user.click(await within(dialog).findByRole('button', { name: 'Başlat' }))
    expect(await within(dialog).findByText('Zaten açık bir oyun var.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Açık oyuna git' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/host/g5')
    })
    expect(getSession('host')?.token).toBe('shk_x')
  })

  it('409 game_open: "Açık oyunu bitir ve yenisini başlat" oturumu da bitirip yeni oyunu açar', async () => {
    const { ApiError } = await import('@/api/client')
    let finished = false
    const calls = base({
      [`POST /quizzes/${QUIZ_ID}/games`]: () => {
        if (!finished) throw new ApiError('game_open', 409, null, { game_id: 'g5' })
        return { game: { id: 'g9' }, host_token: 'shk_new', host_expires_at: '2026-12-06T00:00:00Z' }
      },
      'POST /games/g5/finish': () => {
        finished = true
        return { id: 'g5', status: 'finished' }
      },
    })
    const user = userEvent.setup()
    const { router } = renderStudio(`/studio/quizzes/${QUIZ_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Oyna' }))
    const dialog = await screen.findByRole('dialog', { name: 'Oyunu başlat' })
    await user.click(await within(dialog).findByRole('button', { name: 'Başlat' }))
    await user.click(await within(dialog).findByRole('button', { name: 'Açık oyunu bitir ve yenisini başlat' }))
    expect(calls.some((c) => c.path === '/games/g5/finish')).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Evet, bitir ve başlat' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/host/g9')
    })
    expect(calls.find((c) => c.path === '/games/g5/finish')?.body).toEqual({ abort_session: true })
    const opens = calls.filter((c) => c.path === `/quizzes/${QUIZ_ID}/games`)
    expect(opens).toHaveLength(2)
    expect((opens[0]?.body as { request_id: string }).request_id).not.toBe((opens[1]?.body as { request_id: string }).request_id)
  })

  it('Esc diyaloğu kapatır', async () => {
    base()
    const user = userEvent.setup()
    renderStudio(`/studio/quizzes/${QUIZ_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Oyna' }))
    await screen.findByRole('dialog', { name: 'Oyunu başlat' })
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
