import { expect, test, type Page } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { API, bearer, enterHost, hostAct, joinWithPin, newScreen, setupGame } from './helpers.ts'

/** Ekran kilidini sayan sahte API: gerçek kilit başsız tarayıcıda makineye göre reddedilebilir. */
async function countLocks(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const w = window as unknown as { held: number }
    w.held = 0
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        request: () => {
          w.held += 1
          const lock = {
            released: false,
            release: () => {
              lock.released = true
              w.held -= 1
              return Promise.resolve()
            },
          }
          return Promise.resolve(lock)
        },
      },
    })
  })
  return () => page.evaluate(() => (window as unknown as { held: number }).held)
}

test('ana ekrana eklenebilir: manifest ve simgeler geçerli, durum çubuğu zemini izler', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const cdp = await page.context().newCDPSession(page)
  const manifest = await cdp.send('Page.getAppManifest')
  expect(manifest.errors).toEqual([])
  expect(manifest.url).toMatch(/\/manifest\.webmanifest$/)
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  // Playwright bağlamı gizli penceredir; kalan tek engel o olmalı.
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito')).toEqual([])

  const bar = page.locator('meta[name="theme-color"]')
  const ground = (): Promise<string> => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await expect(bar).toHaveCount(1)
  const light = await ground()
  await expect(bar).toHaveAttribute('content', light)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(ground).not.toBe(light)
  await expect(bar).toHaveAttribute('content', await ground())
})

test('ana ekrandan açılınca alt kenardaki yazılar iPhone çizgisinin üstünde kalır', async ({ browser }) => {
  const INSET = 34
  const ctx = await newScreen(browser, { viewport: { width: 390, height: 844 } })
  try {
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: INSET } })
    const bottomOf = (selector: string): Promise<number> =>
      page.locator(selector).last().evaluate((el) => Math.round(document.documentElement.clientHeight - el.getBoundingClientRect().bottom))

    for (const path of ['/', '/help', '/changelog']) {
      await page.goto(path)
      await expect(page.locator('footer')).toBeVisible()
      await page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight) })
      await expect.poll(() => bottomOf('footer > *'), path).toBeGreaterThanOrEqual(INSET)
    }

    await page.goto('/studio')
    await page.getByLabel('Email').fill(E2E_ADMIN_EMAIL)
    await page.getByLabel('Password').fill(E2E_ADMIN_PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
    expect(await bottomOf('aside nav a:visible')).toBeGreaterThanOrEqual(INSET)
  } finally {
    await ctx.close()
  }
})

test('oyun sürerken telefon ve sunucu masası ekranı açık tutar, oyun bitince bırakır', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 1, mode: 'open' })
  const hostCtx = await newScreen(browser)
  const phoneCtx = await newScreen(browser, { viewport: { width: 390, height: 844 } })
  try {
    const host = await hostCtx.newPage()
    const phone = await phoneCtx.newPage()
    const [hostLocks, phoneLocks] = [await countLocks(host), await countLocks(phone)]
    await enterHost(host, game)
    await joinWithPin(phone, game.pin ?? '', 'Alpha Team')
    await expect(phone.getByText('Waiting for a question')).toBeVisible()
    await expect.poll(phoneLocks).toBe(1)
    await expect.poll(hostLocks).toBe(1)

    await hostAct(request, game.hostToken, 'show_question')
    await hostAct(request, game.hostToken, 'start_timer')
    await expect(phone.getByRole('group', { name: 'Answer options' })).toBeVisible()
    expect(await phoneLocks()).toBe(1)

    const res = await request.post(`${API}/host/game/finish`, { headers: bearer(game.hostToken), data: { results: false } })
    expect(res.ok()).toBe(true)
    await expect(phone.getByRole('button', { name: 'Join another game' })).toBeVisible()
    await expect.poll(phoneLocks).toBe(0)
    await expect.poll(hostLocks).toBe(0)
  } finally {
    await Promise.all([hostCtx.close(), phoneCtx.close()])
  }
})
