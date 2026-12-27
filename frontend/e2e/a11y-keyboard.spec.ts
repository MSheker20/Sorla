import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import {
  API,
  adminToken,
  bearer,
  createQuiz,
  enterHost,
  importQuestions,
  joinWithPin,
  newScreen,
  readEnvelope,
  setupGame,
  uniq,
} from './helpers.ts'

// ROADMAP Faz 4.5 kabul "Klavye": her ekranda `?` aynı haritayı açar; stüdyo → host → display → stüdyo
// geçişleri yalnız klavyeyle yapılır. Host akışı da yalnız klavyeyle tamamlanır (Faz 4 kabulü).

/** Tab ile verilen adlı düğmeye ulaşır (en çok `max` basış); ulaşılamazsa test başarısız olur. */
async function tabTo(page: Page, name: string | RegExp, max = 80, role: 'button' | 'radio' = 'button'): Promise<void> {
  const target = page.getByRole(role, { name, exact: typeof name === 'string' })
  for (let i = 0; i < max; i++) {
    // Düğme DOM'da yokken evaluate eylem zaman aşımı boyunca bekler; önce varlığı denetlenir.
    if ((await target.count()) > 0 && (await target.first().evaluate((el) => el === document.activeElement).catch(() => false))) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`"${String(name)}" düğmesine Tab ile ulaşılamadı`)
}

async function press(page: Page, name: string): Promise<void> {
  await tabTo(page, name)
  await expect(page.getByRole('button', { name, exact: true })).toBeEnabled()
  await page.keyboard.press('Enter')
}

async function holdRevealByKeyboard(page: Page): Promise<void> {
  await tabTo(page, 'Reveal answer')
  await expect(page.getByRole('button', { name: 'Reveal answer', exact: true })).toBeEnabled()
  await page.keyboard.down('Space')
  await expect(page.getByRole('heading', { name: 'Answer revealed' })).toBeVisible()
  await page.keyboard.up('Space')
}

/** `?` ile açılan harita: grup başlıkları ve satırlar (sıradan bağımsız) döner; Esc ile kapatır. */
async function shortcutMap(page: Page): Promise<string[]> {
  await page.keyboard.press('?')
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(dialog).toBeVisible()
  const rows = await dialog.locator('details dl > div').allTextContents()
  const groups = await dialog.locator('summary').allTextContents()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  return [...groups, ...rows].sort()
}

test('? her ekranda aynı kısayol haritasını açar (stüdyo, host, display, play)', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 1, mode: 'open' })
  const ctxs: BrowserContext[] = []
  const screen = async (): Promise<Page> => {
    const c = await newScreen(browser)
    ctxs.push(c)
    return c.newPage()
  }
  try {
    const token = await adminToken(request)
    const studio = await screen()
    await studio.goto('/')
    await studio.evaluate((t) => {
      sessionStorage.setItem('sorla.session.admin', JSON.stringify({ token: t, gameId: null }))
    }, token)
    await studio.goto('/studio')
    await expect(studio.getByRole('heading', { name: 'Quizzes' })).toBeVisible()

    const host = await screen()
    await enterHost(host, game)
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()

    const ticket = await readEnvelope<{ display_url: string }>(
      await request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} }),
    )
    const display = await screen()
    await display.goto(ticket.body.data?.display_url ?? '')
    await expect(display.getByTestId('game-pin')).toBeVisible()

    const play = await screen()
    await joinWithPin(play, game.pin ?? '', 'Keys Team')
    await expect(play.getByText('Waiting for a question')).toBeVisible()

    const maps = {
      studio: await shortcutMap(studio),
      host: await shortcutMap(host),
      display: await shortcutMap(display),
      play: await shortcutMap(play),
    }
    expect(maps.studio.length).toBeGreaterThan(10)
    expect(maps.host).toEqual(maps.studio)
    expect(maps.display).toEqual(maps.studio)
    expect(maps.play).toEqual(maps.studio)
  } finally {
    await Promise.all(ctxs.map((c) => c.close()))
  }
})

test('stüdyo → host → display → stüdyo yalnızca klavyeyle', async ({ browser, request }) => {
  const title = `Keyboard ${uniq()}`
  const quizId = await createQuiz(request, title)
  await importQuestions(request, quizId, 2)
  const ctx = await newScreen(browser)
  const studio = await ctx.newPage()
  try {
    // Giriş: odak e-postada, yazıp Tab/Enter.
    await studio.goto('/studio')
    await studio.getByLabel('Email').focus()
    await studio.keyboard.type(E2E_ADMIN_EMAIL)
    await studio.keyboard.press('Tab')
    await studio.keyboard.type(E2E_ADMIN_PASSWORD)
    await studio.keyboard.press('Enter')
    await expect(studio.getByRole('heading', { name: 'Quizzes' })).toBeVisible()

    // Stüdyo → host: kartın "Oyna" düğmesi, diyalogda "Başlat".
    await tabTo(studio, `Play: ${title}`)
    await studio.keyboard.press('Enter')
    await expect(studio.getByRole('dialog')).toBeVisible()
    await tabTo(studio, 'Start')
    await studio.keyboard.press('Enter')
    await expect(studio.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    await expect(studio).toHaveURL(/\/host\//)

    // Host → display: W pencereyi açar, odak "Bu bilgisayarda aç"tadır; Enter ikinci pencereyi açar. Orada ? haritayı açıp kapatır.
    await studio.keyboard.press('w')
    await expect(studio.getByRole('button', { name: 'Open on this computer' })).toBeFocused()
    const [display] = await Promise.all([ctx.waitForEvent('page'), studio.keyboard.press('Enter')])
    await expect(display.getByRole('heading', { name: 'The competition has not started yet' }).or(display.getByTestId('game-pin'))).toBeVisible()
    await display.keyboard.press('?')
    await expect(display.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
    await display.keyboard.press('Escape')
    await expect(display.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeHidden()

    // Display → stüdyo: host penceresine dönülür, Alt+S stüdyoya götürür.
    await studio.bringToFront()
    await studio.keyboard.press('Alt+s')
    await expect(studio).toHaveURL(/\/studio/)
    await expect(studio.getByRole('heading', { name: 'Quizzes' })).toBeVisible()
  } finally {
    await ctx.close()
  }
})

test('host akışı yalnızca klavyeyle tamamlanır', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 2, mode: 'teams', teams: ['Keys A', 'Keys B'] })
  const ctx = await newScreen(browser)
  const host = await ctx.newPage()
  try {
    await enterHost(host, game)
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()

    // İlk soru Tab + Enter ile.
    await press(host, 'Show first question')
    await expect(host.getByRole('heading', { name: 'Question on screen' })).toBeVisible()
    await press(host, 'Start timer')
    await expect(host.getByRole('heading', { name: 'Timer running' })).toBeVisible()
    await press(host, 'Lock answers')
    await expect(host.getByRole('heading', { name: 'Locked' })).toBeVisible()
    await holdRevealByKeyboard(host)
    await press(host, 'Show scoreboard')
    await expect(host.getByRole('button', { name: 'Show next question', exact: true })).toBeVisible()

    // İkinci soru yalnız Boşluk ile: odak hiçbir yerdeyken birincil eylem hep Boşluk'tur.
    await host.reload()
    for (const name of ['Show next question', 'Start timer', 'Lock answers']) {
      await expect(host.getByRole('button', { name, exact: true })).toBeEnabled()
      await host.keyboard.press('Space')
    }
    await expect(host.getByRole('button', { name: 'Reveal answer', exact: true })).toBeEnabled()
    await host.keyboard.down('Space')
    await expect(host.getByRole('heading', { name: 'Answer revealed' })).toBeVisible()
    await host.keyboard.up('Space')
    // Son soru: Boşluk doğrudan bitişi ister, onay odağı "Finish"tedir.
    await expect(host.getByRole('button', { name: 'Finish game', exact: true })).toBeEnabled()
    await host.keyboard.press('Space')
    await expect(host.getByRole('button', { name: 'Finish', exact: true })).toBeFocused()
    await host.keyboard.press('Enter')
    // Kimse cevap vermedi: birincilik 0-0 eşit, karar da klavyeyle verilir.
    await tabTo(host, 'Shared first place', 80, 'radio')
    await host.keyboard.press('Space')
    await press(host, 'Finish game')
    await expect(host.getByRole('button', { name: 'Finish', exact: true })).toBeFocused()
    await host.keyboard.press('Enter')
    await expect(host.getByText('Game over').first()).toBeVisible()
    // Büyük final de Boşluk'la ilerler.
    for (const name of ['Start the score race', 'Reveal the winner', 'Show the podium']) {
      await expect(host.getByRole('button', { name, exact: true })).toBeEnabled()
      await host.keyboard.press('Space')
    }
    await expect(host.getByRole('button', { name: 'Show summary', exact: true })).toBeVisible()
  } finally {
    await ctx.close()
  }
})

