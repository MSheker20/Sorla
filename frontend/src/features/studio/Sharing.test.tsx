import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { QuizSharing } from '@/api/types'

import { makeListItem, makeQuiz, ME, mockApi, QUIZ_ID, renderStudio, type Call, type Handler } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
})
afterEach(() => {
  clearSession('admin')
})

const PRIVATE: QuizSharing = { status: 'private', category: null, audience: null, shared_at: null, copy_count: 0, removed_at: null, removed_reason: null, removed_note: null }
const PUBLIC: QuizSharing = { ...PRIVATE, status: 'public', category: 'history', audience: 'adult', shared_at: '2026-12-20T10:00:00Z', copy_count: 4 }
const caps = (share: boolean) => ({ explore: true, share, media_quota_mb: 500, open_games: null, teams_per_game: 100 })

async function open(sharing: QuizSharing, over: { me?: object; more?: Record<string, Handler> } = {}): Promise<{ calls: Call[]; panel: HTMLElement; user: ReturnType<typeof userEvent.setup> }> {
  const calls = mockApi({
    'GET /me': () => ({ ...ME, plan: 'standard', capabilities: caps(true), ...over.me }),
    [`GET /quizzes/${QUIZ_ID}`]: () => makeQuiz({ sharing }),
    [`GET /quizzes/${QUIZ_ID}/readiness`]: () => ({ ready: true, problems: [], warnings: [] }),
    ...over.more,
  })
  renderStudio(`/studio/quizzes/${QUIZ_ID}/settings`)
  return { calls, panel: await screen.findByRole('region', { name: 'Paylaşım' }), user: userEvent.setup() }
}

describe('quiz paylaşımı', () => {
  it('kategori ve kitle seçilmeden göndermez; hata seçimleri silmez; sonra yayına alır', async () => {
    let fail = true
    const { calls, panel, user } = await open(PRIVATE, {
      more: {
        [`PUT /quizzes/${QUIZ_ID}/sharing`]: () => {
          if (fail) throw new ApiError('quiz_not_ready', 422)
          return PUBLIC
        },
      },
    })
    const save = within(panel).getByRole('button', { name: 'Paylaşımı kaydet' })
    expect(save).toBeDisabled()
    await user.click(within(panel).getByRole('radio', { name: /Herkese açık/ }))
    expect(panel).toHaveTextContent('Kartta hesap adınız görünür: Aylin. E-postanız görünmez.')
    await user.click(save)
    const category = within(panel).getByLabelText('Kategori')
    expect(category).toHaveFocus()
    expect(category).toHaveAccessibleDescription('Kategori seçin.')
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
    await user.selectOptions(category, 'Tarih')
    await user.selectOptions(within(panel).getByLabelText('Kitle'), 'Yetişkin')
    await user.click(save)
    expect(await within(panel).findByRole('alert')).toBeInTheDocument()
    expect(category).toHaveValue('history')
    fail = false
    await user.click(save)
    expect(await within(panel).findByText('Keşfet’te yayında')).toBeInTheDocument()
    expect(panel).toHaveTextContent('4 hesap ekledi')
    expect(calls.filter((c) => c.method === 'PUT').at(-1)?.body).toEqual({ visibility: 'public', category: 'history', audience: 'adult' })
  })

  it('eksik quizde açık seçeneği kapalıdır', async () => {
    const { panel } = await open(PRIVATE, { more: { [`GET /quizzes/${QUIZ_ID}/readiness`]: () => ({ ready: false, problems: [{ code: 'x', ref_type: 'quiz', ref_id: '1' }], warnings: [] }) } })
    await waitFor(() => {
      expect(within(panel).getByRole('radio', { name: /Herkese açık/ })).toBeDisabled()
    })
    expect(panel).toHaveTextContent('Quizde 1 eksik var.')
  })

  it('yetki kapalıyken gizli quiz yine özel yapılabilir; istekte kategori gitmez', async () => {
    const { calls, panel, user } = await open({ ...PUBLIC, status: 'hidden' }, {
      me: { capabilities: caps(false), overrides: [{ capability: 'share', value: 0, expires_at: '2027-01-02T10:00:00Z' }] },
      more: { [`PUT /quizzes/${QUIZ_ID}/sharing`]: () => PRIVATE },
    })
    expect(panel).toHaveTextContent(/Paylaşma yetkiniz 2 Oca 2027.* tarihine kadar kapalı/)
    expect(within(panel).queryByLabelText('Kategori')).toBeNull()
    await user.click(within(panel).getByRole('radio', { name: /Özel/ }))
    await user.click(within(panel).getByRole('button', { name: 'Paylaşımı kaydet' }))
    await screen.findByText('Quiz artık özel.')
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ visibility: 'private' }])
  })

  it('kaldırılmış quiz sebebi ve notu gösterir, form yoktur', async () => {
    const { panel } = await open({ ...PRIVATE, status: 'removed', removed_at: '2026-12-24T10:00:00Z', removed_reason: 'copyright', removed_note: 'Kapak görseli' })
    expect(panel).toHaveTextContent('Sebep: Telif hakkı.')
    expect(panel).toHaveTextContent('Not: Kapak görseli')
    expect(within(panel).queryByRole('radio')).toBeNull()
  })

  it('kartta paylaşım durumu yazar', async () => {
    mockApi({
      'GET /me': () => ME,
      'GET /quizzes': () => ({ items: [makeListItem('a', 'Bir', { sharing: PUBLIC }), makeListItem('b', 'İki', { sharing: { ...PRIVATE, status: 'removed' } }), makeListItem('c', 'Üç', { sharing: PRIVATE })], next_cursor: null, resume: null }),
    })
    renderStudio('/studio/quizzes')
    const cards = within(await screen.findByRole('list', { name: 'Quizler' })).getAllByRole('listitem')
    expect(cards[0]).toHaveTextContent('Herkese açık')
    expect(cards[1]).toHaveTextContent('Keşfet’ten kaldırıldı')
    expect(cards[2]).not.toHaveTextContent('Herkese açık')
  })
})
