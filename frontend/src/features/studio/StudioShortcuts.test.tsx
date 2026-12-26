import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearSession, setSession } from '@/api/session'

import { ME, QUIZ_ID, makeListItem, makeQuiz, mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn(), apiDownload: vi.fn(), saveBlob: vi.fn() }
})

const key = (code: string, extra: KeyboardEventInit = {}, target: Element = document.body): void => {
  fireEvent.keyDown(target, { code, key: code === 'Slash' ? '/' : code.replace('Key', ''), ...extra })
}

/** Arama alanı göründüğünde kısayol dinleyicisi (effect) henüz bağlanmamış olabilir; act onu bekler. */
const readySearch = async (): Promise<HTMLElement> => {
  const el = await screen.findByLabelText('Quiz ara')
  await act(() => Promise.resolve())
  return el
}

// Rotalar lazy yüklenir; CI'da ilk import varsayılan 1 sn'lik waitFor süresini aşabiliyor.
const NAV = { timeout: 5000 }

beforeEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  setSession('admin', 'tok')
  mockApi({
    'GET /me': () => ME,
    'GET /quizzes': () => ({ items: [makeListItem(QUIZ_ID, 'Tarih')], next_cursor: null }),
    [`GET /quizzes/${QUIZ_ID}`]: () => makeQuiz(),
    [`GET /quizzes/${QUIZ_ID}/readiness`]: () => ({ ready: true, problems: [], warnings: [] }),
    [`GET /quizzes/${QUIZ_ID}/questions`]: () => [],
    'GET /themes': () => [],
    'GET /quizzes/new': () => ({}),
  })
})
afterEach(() => {
  clearSession('admin')
  clearSession('host')
})

describe('stüdyo kısayolları', () => {
  it('Alt+Q / Alt+T / Alt+H bölümler arasında gezdirir, alan odaktayken de çalışır', async () => {
    const { router } = renderStudio('/studio/quizzes')
    const search = await readySearch()
    key('KeyT', { altKey: true }, search)
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/studio/themes')
    }, NAV)
    key('KeyH', { altKey: true })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/studio/account')
    }, NAV)
    key('KeyQ', { altKey: true })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/studio/quizzes')
    }, NAV)
    // Ctrl ile birlikte yok sayılır.
    key('KeyT', { altKey: true, ctrlKey: true })
    expect(router.state.location.pathname).toBe('/studio/quizzes')
  })

  it("Mac'te yazı alanındaki Option+Q '@' yazar, sayfa değiştirmez; alan dışında gezdirir", async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')
    const { router } = renderStudio('/studio/quizzes')
    const search = await readySearch()
    expect(fireEvent.keyDown(search, { code: 'KeyT', key: '₺', altKey: true })).toBe(true)
    expect(router.state.location.pathname).toBe('/studio/quizzes')
    key('KeyT', { altKey: true })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/studio/themes')
    }, NAV)
  })

  it('/ aramaya odaklanır; alan odaktayken "/" yazıya karışmaz', async () => {
    renderStudio('/studio/quizzes')
    const search = await readySearch()
    key('Slash')
    expect(search).toHaveFocus()
    const prevented = !fireEvent.keyDown(search, { code: 'Slash', key: '/' })
    expect(prevented).toBe(false)
  })

  it('N yeni quiz sayfasına gider; alan odaktayken gitmez', async () => {
    const { router } = renderStudio('/studio/quizzes')
    const search = await readySearch()
    key('KeyN', {}, search)
    expect(router.state.location.pathname).toBe('/studio/quizzes')
    key('KeyN')
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/studio/quizzes/new')
    }, NAV)
  })

  it('P odaktaki kartın Oyna diyaloğunu açar; kart dışında ya da alan odaktayken açmaz', async () => {
    renderStudio('/studio/quizzes')
    const link = await screen.findByRole('link', { name: 'Tarih' })
    key('KeyP')
    key('KeyP', {}, screen.getByLabelText('Quiz ara'))
    expect(screen.queryByRole('dialog')).toBeNull()
    key('KeyP', {}, link)
    expect(await screen.findByRole('dialog', { name: 'Oyunu başlat' })).toBeInTheDocument()
  })
})
