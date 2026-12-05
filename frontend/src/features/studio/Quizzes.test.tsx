import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearSession, getSession, setSession } from '@/api/session'

import { ME, QUIZ_ID, makeListItem, makeQuestion, makeQuiz, makeTeam, mockApi, renderStudio, type Call } from './studioTestUtils'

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
    expect(within(card).getByText('1 soru · 4 grup')).toBeInTheDocument()
    expect(within(card).getByText('Açık oyun')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Devam: Tarih' })).toBeInTheDocument()
    expect(within(card).getByText('Hiç oynanmadı')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Quiz ara'), 'fen')
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Tarih' })).not.toBeInTheDocument()
    })
    expect(calls.some((c) => (c.query as { q?: string } | undefined)?.q === 'fen')).toBe(true)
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
    expect(getSession('host')).toEqual({ token: 'shk_abc', competitionId: 'g1' })
  })
})

describe('Oyna diyaloğu', () => {
  const base = (extra: Record<string, (c: Call) => unknown> = {}): Call[] =>
    mockApi({
      'GET /me': () => ME,
      [`GET /quizzes/${QUIZ_ID}`]: () => makeQuiz({ question_count: 4 }),
      [`GET /quizzes/${QUIZ_ID}/teams`]: () => [makeTeam('t1', 'Kartallar'), makeTeam('t2', 'Kediler', { position: 1 }), makeTeam('t3', 'Aslanlar', { position: 2 })],
      [`GET /quizzes/${QUIZ_ID}/games`]: () => [],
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
    const body = calls.find((c) => c.method === 'POST')?.body as { join_mode: string; request_id: string; stages?: unknown; team_ids?: unknown }
    expect(body.join_mode).toBe('open')
    expect(body.request_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(body.stages).toBeUndefined()
    expect(body.team_ids).toBeUndefined()
    expect(getSession('host')).toEqual({ token: 'shk_new', competitionId: 'g9' })
  })

  it('hazır gruplar: seçilen gruplar ve etap planı gönderilir; plan hatası Başlat’ı kapatır', async () => {
    const calls = base({
      [`POST /quizzes/${QUIZ_ID}/games`]: () => ({ game: { id: 'g9' }, host_token: 'shk_new', host_expires_at: '' }),
    })
    const user = userEvent.setup()
    renderStudio(`/studio/quizzes/${QUIZ_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Oyna' }))
    const dialog = await screen.findByRole('dialog', { name: 'Oyunu başlat' })
    await user.click(within(dialog).getByRole('radio', { name: /Hazır gruplar/ }))
    await user.click(await within(dialog).findByRole('checkbox', { name: /Aslanlar/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Etap ekle' }))
    const start = within(dialog).getByRole('button', { name: 'Başlat' })
    expect(start).toBeDisabled() // etap adları boş
    await user.type(within(dialog).getByLabelText('1. etap adı (Türkçe) (zorunlu)'), 'Eleme')
    await user.type(within(dialog).getByLabelText('2. etap adı (Türkçe) (zorunlu)'), 'Final')
    await user.type(within(dialog).getByLabelText('1. etaptan ilk X grup geçer'), '1')
    await user.click(start)
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      join_mode: 'teams',
      team_ids: ['t1', 't2'],
      stages: [
        { title: { tr: 'Eleme' }, question_count: 2, advance_count: 1, carry_points: false },
        { title: { tr: 'Final' }, question_count: 2, advance_count: null },
      ],
    })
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
    expect(await within(dialog).findByText('Bu quiz’in zaten açık bir oyunu var.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Açık oyuna git' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/host/g5')
    })
    expect(getSession('host')?.token).toBe('shk_x')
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
