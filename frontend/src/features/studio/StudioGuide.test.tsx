import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearSession, setSession } from '@/api/session'
import { LAST_SEEN_KEY } from '@/lib/changelog'
import enHost from '@/locales/en/host.json'
import enStudio from '@/locales/en/studio.json'
import trHost from '@/locales/tr/host.json'
import trStudio from '@/locales/tr/studio.json'

import { guideSeenKey } from './guideSteps'
import { ME, makeListItem, mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

// `renderStudio` yalnız ME için rehberi görülmüş sayar.
const NEW_ID = 'yeni-hesap'
const SEEN = guideSeenKey(NEW_ID)
const GUIDE = { name: 'Kısa rehber' }
let quizzes: ReturnType<typeof makeListItem>[] = []

beforeEach(() => {
  vi.clearAllMocks()
  quizzes = []
  setSession('admin', 'tok')
  mockApi({
    'GET /me': () => ({ ...ME, id: NEW_ID }),
    'GET /games': () => ({ open: [], finished: [] }),
    'GET /quizzes': () => ({ items: quizzes, next_cursor: null }),
    'GET /themes': () => [],
  })
})
afterEach(() => {
  clearSession('admin')
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'webdriver')
})

const openFromMenu = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
  await user.click(await screen.findByRole('button', { name: 'Hesap' }))
  await user.click(screen.getByRole('button', GUIDE))
}

describe('ilk giriş rehberi', () => {
  it('ilk girişte açılır; adımlar gezilir, bitirince bu hesap için görüldü sayılır', async () => {
    const user = userEvent.setup()
    renderStudio('/studio')
    const dialog = await screen.findByRole('dialog', GUIDE)
    expect(dialog).toHaveTextContent('Quiz oluşturun')
    expect(within(dialog).getByRole('button', { name: 'İleri' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(dialog).toHaveTextContent('Oyunu başlatın')
    // Geri düğmesi ilk adımda kalkar; odak pencerede kalır.
    await user.click(within(dialog).getByRole('button', { name: 'Geri' }))
    expect(within(dialog).getByRole('button', { name: 'İleri' })).toHaveFocus()
    await user.keyboard('{Enter}{Enter}')
    expect(dialog).toHaveTextContent('Oyunu host ekranından yönetin')
    await user.keyboard('{Enter}')
    expect(dialog).toHaveTextContent('Şimdi canlı demoyu deneyin')
    expect(localStorage.getItem(SEEN)).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Bitir' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem(SEEN)).toBe('1')
  })

  it('son adımdaki bağlantı demoyu açar ve rehberi görüldü sayar', async () => {
    const user = userEvent.setup()
    const { router } = renderStudio('/studio')
    await screen.findByRole('dialog', GUIDE)
    await user.keyboard('{Enter}{Enter}{Enter}')
    await user.click(screen.getByRole('link', { name: 'Demoyu aç' }))
    expect(await screen.findByRole('button', { name: 'Demoyu başlat' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/studio/demo')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem(SEEN)).toBe('1')
  })

  it.each([
    ['Atla', async (user: ReturnType<typeof userEvent.setup>) => { await user.click(screen.getByRole('button', { name: 'Atla' })) }],
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => { await user.keyboard('{Escape}') }],
  ])('%s görüldü sayılır; menüden baştan açılır ve odak menü düğmesine döner', async (_, skip) => {
    const user = userEvent.setup()
    renderStudio('/studio')
    await screen.findByRole('dialog', GUIDE)
    await user.keyboard('{Enter}')
    await skip(user)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem(SEEN)).toBe('1')
    await openFromMenu(user)
    expect(screen.getByRole('dialog', GUIDE)).toHaveTextContent('Quiz oluşturun')
    await user.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'Hesap' })).toHaveFocus()
  })

  it('gören hesapta kendiliğinden açılmaz', async () => {
    localStorage.setItem(SEEN, '1')
    renderStudio('/studio')
    await screen.findByTitle(ME.name)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('otomasyon tarayıcısında kendiliğinden açılmaz, menüden açılır', async () => {
    Object.defineProperty(navigator, 'webdriver', { value: true, configurable: true })
    const user = userEvent.setup()
    renderStudio('/studio')
    await screen.findByTitle(ME.name)
    expect(screen.queryByRole('dialog')).toBeNull()
    await openFromMenu(user)
    expect(screen.getByRole('dialog', GUIDE)).toBeInTheDocument()
  })

  it('"Neler yeni" açıkken bekler, kapanınca açılır', async () => {
    localStorage.removeItem(LAST_SEEN_KEY)
    const user = userEvent.setup()
    renderStudio('/studio')
    await screen.findByTitle(ME.name)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.queryByRole('dialog', GUIDE)).toBeNull()
    await user.keyboard('{Escape}')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    const dialog = screen.getByRole('dialog', GUIDE)
    expect(within(dialog).getByRole('button', { name: 'İleri' })).toHaveFocus()
  })

  it('sayfadaki öğeyi halkayla gösterir; öğe yoksa halka çizilmez', async () => {
    // jsdom yerleşim hesaplamaz: yalnız kart düğmesi görünür sayılır.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.matches('button[data-play]') ? new DOMRect(100, 200, 50, 50) : new DOMRect()
    })
    quizzes = [makeListItem('q1', 'Tarih')]
    const user = userEvent.setup()
    renderStudio('/studio')
    await screen.findByRole('dialog', GUIDE)
    await screen.findByRole('button', { name: 'Oyna: Tarih' })
    const ring = screen.getByTestId('guide-ring')
    expect(ring).not.toBeVisible()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(ring).toBeVisible()
    })
    expect(ring.style.left).toBe('94px')
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(ring).not.toBeVisible()
    })
  })

  it.each([
    ['tr', trStudio, trHost],
    ['en', enStudio, enHost],
  ])('%s metni düğmelerin gerçek adlarını kullanır', (_, studio, host) => {
    const { create, play, host: hostStep, demo } = studio.guide.steps
    expect(create.text).toContain(`“${studio.quizzes.create}”`)
    expect(create.text).toContain(`“${studio.nav.quizzes}”`)
    expect(play.text).toContain(`“${studio.play.open}”`)
    expect(play.text).toContain(`“${studio.play.start}”`)
    expect(hostStep.text).toContain(`“${host.display.open}”`)
    expect(hostStep.text).toContain(`“${host.pair.open}”`)
    expect(demo.text).toContain(`“${studio.demo.title}”`)
  })
})
