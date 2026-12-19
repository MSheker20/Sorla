import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import { API, adminToken, bearer, createQuiz, enterHost, joinWithPin, newScreen, openGame, uniq } from './helpers.ts'

// "O mu bu mu" (PC §3.8b, §4.3): yalnız oylamadan oluşan oyun, 3 giriş (1 tur atlayan, 2 eşleşme), baştan sona dört ekranda.

async function expectAccessible(page: Page, where: string): Promise<void> {
  // Giriş animasyonu opaklıkla gelir; ortasında ölçülen kontrast gerçek değildir.
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished)),
  )
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  const severe = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(severe.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${where}: axe`).toEqual([])
}

test('"O mu bu mu": tablo, oylama, beraberlik, şampiyon, sonuçlar', async ({ browser, request }) => {
  const ENTRIES = ['ZEBRA-one', 'ZEBRA-two', 'ZEBRA-three']
  const quizId = await createQuiz(request, `E2E versus ${uniq()}`)
  const headers = bearer(await adminToken(request))
  const created = await request.post(`${API}/quizzes/${quizId}/questions`, {
    headers,
    data: { type: 'versus', text: { en: 'Which zebra?' }, options: [], answer_mode: 'both', time_limit_sec: 60, entries: ENTRIES.map((en) => ({ text: { en } })) },
  })
  expect(created.status()).toBe(201)
  const game = await openGame(request, { quizId })

  const ctxs: BrowserContext[] = []
  const screen = async (): Promise<Page> => {
    const c = await newScreen(browser)
    ctxs.push(c)
    return c.newPage()
  }
  try {
    const phones = [await screen(), await screen()] as const
    const seen: string[] = []
    for (const [i, p] of phones.entries()) {
      p.on('response', (r) => {
        if (r.url().includes('/api/v1/play/') && !r.url().includes('stream')) void r.text().then((b) => seen.push(b), () => undefined)
      })
      await joinWithPin(p, game.pin ?? '', `Team ${String(i + 1)}`)
      await expect(p.getByText('Waiting for a question')).toBeVisible()
    }
    const host = await screen()
    await enterHost(host, game)
    const ticket = await request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} })
    const display = await screen()
    await display.goto(((await ticket.json()) as { data: { display_url: string } }).data.display_url)

    await expect(display.getByTestId('game-pin')).toBeVisible()

    const primary = host.getByTestId('primary-action')
    const press = async (name: string): Promise<void> => {
      await expect(primary).toContainText(name)
      await expect(primary).toBeEnabled()
      await primary.click()
    }
    /** "Kazananı göster" basılı tutulur. */
    const hold = async (name: string, after: string): Promise<void> => {
      await expect(primary).toContainText(name)
      await expect(primary).toBeEnabled()
      await primary.hover()
      await host.mouse.down()
      await expect(primary).toContainText(after)
      await host.mouse.up()
    }
    const side = (p: Page, letter: string) => p.getByRole('button', { name: `Side ${letter}` })

    // Tablo
    await press('Show bracket')
    await expect(display.getByTestId('versus-bracket')).toBeVisible()
    await expect(phones[0].getByText('Waiting for the next match').first()).toBeVisible()
    await expect(side(phones[0], 'A')).toHaveAttribute('aria-disabled', 'true')
    await expectAccessible(display, 'display tablo')
    await expectAccessible(host, 'host tablo')

    // 1. eşleşme: bir oy telefondan, bir oy host'tan; ekranda taraf sayısı yok
    await press('Start voting')
    await side(phones[0], 'A').click()
    await expect(phones[0].getByText('Your vote: A, locked')).toBeVisible()
    await host.getByRole('button', { name: 'Team 2: A' }).click()
    await expect(phones[1].getByText('Your vote: A, locked')).toBeVisible()
    await expect(display.getByText(/\d%/)).toHaveCount(0)
    await expectAccessible(phones[0], 'telefon kilitli oy')
    await expectAccessible(display, 'display oylama')
    await hold('Show winner', 'Next match')
    await expect(phones[0].getByText('Your side won').first()).toBeVisible()
    await expect(display.getByText('100%')).toBeVisible()

    // Final: 1-1 berabere → yeniden oylama → kazanan
    await press('Next match')
    await press('Start voting')
    await side(phones[0], 'A').click()
    await side(phones[1], 'B').click()
    await expect(phones[1].getByText('Your vote: B, locked')).toBeVisible()
    await hold('Show champion', 'Toss a coin')
    await expect(phones[0].getByText("It's a tie").first()).toBeVisible()
    await expectAccessible(host, 'host beraberlik')
    await host.getByTestId('versus-tie').getByRole('button', { name: /Vote again/ }).click()
    await side(phones[0], 'B').click()
    await side(phones[1], 'B').click()
    await expect(phones[1].getByText('Your vote: B, locked')).toBeVisible()
    await hold('Show champion', 'End stage')
    await expect(display.getByText('Champion', { exact: true })).toBeVisible()
    await expectAccessible(display, 'display şampiyon')
    await expectAccessible(phones[1], 'telefon sonuç')

    // Bitiş: podyum değil şampiyon
    await press('End stage')
    await expect(display.locator('[data-status="stage_results"]').getByText('Champion', { exact: true })).toBeVisible()
    await expect(phones[0].locator('p', { hasText: 'Look at the screen' })).toBeVisible()
    await expectAccessible(display, 'display etap sonucu')
    await press('Finalize stage')
    await host.getByRole('button', { name: 'Finalize', exact: true }).click()
    await expect(phones[0].locator('p', { hasText: 'Competition complete' })).toBeVisible()
    await expect(display.getByText('Champion', { exact: true })).toBeVisible()

    // Sonuçlar: özet kazananı ve Excel sayfası
    const sum = (await (await request.get(`${API}/games/${game.gameId}/summary`, { headers })).json()) as { data: { summary: { versus_winners: { winner: { en: string } }[]; possible: number } } }
    expect(sum.data.summary.possible).toBe(0)
    expect(ENTRIES).toContain(sum.data.summary.versus_winners[0]?.winner.en)
    expect((await request.get(`${API}/games/${game.gameId}/results.xlsx`, { headers })).status()).toBe(200)

    // K5: telefona hiçbir aşamada soru ya da giriş metni gitmedi.
    expect(seen.length).toBeGreaterThan(5)
    expect(seen.join('\n')).not.toMatch(/zebra/i)
    for (const p of phones) expect(await p.content()).not.toMatch(/zebra/i)
  } finally {
    for (const c of ctxs) await c.close()
  }
})
