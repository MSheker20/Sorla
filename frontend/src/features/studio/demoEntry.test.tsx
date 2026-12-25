import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'

import type { CompetitionListItem } from './competitionApi'
import { ME, QUIZ_ID, makeListItem, makeQuiz, makeTeam, mockApi, renderStudio, type Call, type Handler } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

const CUP: CompetitionListItem = {
  id: 'c1', title: { tr: 'Bahar Kupası' }, theme_id: null, stage_names: [], cover_url: null, stage_count: 1, last_played_at: null, open_game_id: 'g1', updated_at: '2026-11-30T10:00:00Z',
}

const setup = (over: Record<string, Handler> = {}): Call[] =>
  mockApi({
    ...over,
    'GET /me': () => ME,
    'GET /themes': () => [],
    // İkinci sayfadaki quiz de seçilebilmeli.
    'GET /quizzes': (c) =>
      (c.query as { cursor?: string } | undefined)?.cursor === 'n'
        ? { items: [makeListItem(QUIZ_ID, 'Okullar Quizi')], next_cursor: null }
        : { items: [makeListItem('q1', 'Tarih', { open_game_id: 'g2' })], next_cursor: 'n' },
    'GET /competitions': () => ({ items: [CUP], next_cursor: null }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
})
afterEach(() => {
  clearSession('admin')
})

describe('demo sayfası', () => {
  const chosen = async (): Promise<HTMLSelectElement> => {
    const select = await screen.findByLabelText<HTMLSelectElement>('Neyi deneyeceksiniz?')
    await waitFor(() => {
      expect(select).toBeEnabled()
    })
    return select
  }
  const fails = (): never => {
    throw new ApiError('quiz_not_ready', 409)
  }

  it('hazır demo seçilidir; quiz ya da yarışma seçilince o gönderilir', async () => {
    const calls = setup({ 'POST /demo': fails })
    const user = userEvent.setup()
    renderStudio('/studio/demo')
    const select = await chosen()
    expect(select).toHaveDisplayValue('Hazır demo quizi')
    const start = async (): Promise<unknown> => {
      await user.click(screen.getByRole('button', { name: 'Demoyu başlat' }))
      await screen.findByRole('alert')
      return calls.filter((c) => c.path === '/demo').at(-1)?.body
    }
    expect(await start()).toBeUndefined()
    await user.selectOptions(select, 'Okullar Quizi')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(await start()).toEqual({ quiz_id: QUIZ_ID })
    await user.selectOptions(select, 'Bahar Kupası')
    expect(await start()).toEqual({ competition_id: 'c1' })
    expect(screen.getByRole('link', { name: 'Yarışmayı düzenle' })).toHaveAttribute('href', '/studio/competitions/c1')
  })

  it('adresteki quiz seçili gelir; hazır değilse düzenleme bağlantısı çıkar', async () => {
    setup({ 'POST /demo': fails })
    const user = userEvent.setup()
    renderStudio(`/studio/demo?quiz=${QUIZ_ID}`)
    expect(await chosen()).toHaveDisplayValue('Okullar Quizi')
    await user.click(screen.getByRole('button', { name: 'Demoyu başlat' }))
    expect(await screen.findByRole('link', { name: 'Quizi düzenle' })).toHaveAttribute('href', `/studio/quizzes/${QUIZ_ID}`)
  })

  it('silinmiş quizin adresi hazır demoya döner', async () => {
    setup()
    renderStudio('/studio/demo?quiz=yok')
    expect(await chosen()).toHaveDisplayValue('Hazır demo quizi')
  })
})

describe('"Demo olarak dene"', () => {
  it.each([
    ['/studio/quizzes', 'Tarih', '?quiz=q1'],
    ['/studio/competitions', 'Bahar Kupası', '?competition=c1'],
  ])('%s kart menüsünde açık oyun varken de vardır', async (path, name, search) => {
    setup()
    const user = userEvent.setup()
    const { router } = renderStudio(path)
    await user.click(await screen.findByRole('button', { name: `${name} için diğer eylemler` }))
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Demo olarak dene' }))
    await waitFor(() => {
      expect(router.state.location).toMatchObject({ pathname: '/studio/demo', search })
    })
  })

  it.each([
    [`/studio/quizzes/${QUIZ_ID}`, `?quiz=${QUIZ_ID}`],
    ['/studio/competitions/c1', '?competition=c1'],
  ])('%s "Oyna" penceresinde vardır', async (path, search) => {
    const ready = (): unknown => ({ ready: true, problems: [], warnings: [] })
    setup({
      [`GET /quizzes/${QUIZ_ID}`]: () => makeQuiz(),
      [`GET /quizzes/${QUIZ_ID}/questions`]: () => [],
      [`GET /quizzes/${QUIZ_ID}/readiness`]: ready,
      'GET /competitions/c1': () => ({ ...makeQuiz(), id: 'c1', tiebreak_quiz_id: null, stage_count: 1 }),
      'GET /competitions/c1/stages': () => [],
      'GET /competitions/c1/teams': () => [makeTeam('t1', 'A'), makeTeam('t2', 'B')],
      'GET /competitions/c1/readiness': ready,
    })
    const user = userEvent.setup()
    const { router } = renderStudio(path)
    await user.click(await screen.findByRole('button', { name: 'Oyna' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('link', { name: 'Demo olarak dene' }))
    await waitFor(() => {
      expect(router.state.location).toMatchObject({ pathname: '/studio/demo', search })
    })
  })
})
