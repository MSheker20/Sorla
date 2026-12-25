import { expect, test } from '@playwright/test'

import { adminToken, API, bearer, newScreen, readEnvelope } from './helpers.ts'

/** Canlı demo (PC S52): host ve display aynı sekmede çerçevelidir; oturum düşmez, çıkınca iz kalmaz. */
test('canlı demo oynanır ve iz bırakmaz', async ({ browser, request }) => {
  const token = await adminToken(request)
  const quizzes = async (): Promise<number> => (await readEnvelope<unknown[]>(await request.get(`${API}/quizzes`, { headers: bearer(token) }))).body.data?.length ?? -1
  const before = await quizzes()

  const ctx = await newScreen(browser, { viewport: { width: 1440, height: 900 } })
  try {
    const page = await ctx.newPage()
    await page.goto('/studio')
    await page.evaluate((t) => {
      sessionStorage.setItem('sorla.session.admin', JSON.stringify({ token: t, gameId: null }))
    }, token)
    await page.goto('/studio/demo')
    const news = page.getByRole('dialog').getByRole('button').last()
    if (await news.isVisible().catch(() => false)) await news.click()
    await page.getByRole('button', { name: 'Start the demo' }).click()

    const host = page.frameLocator('iframe[title="Your controls"]')
    const display = page.frameLocator('iframe[title="The big screen"]')
    const phones = page.getByRole('region', { name: "The teams' phones" })
    await expect(phones.getByRole('listitem')).toHaveCount(4)
    await display.getByRole('button', { name: 'Start', exact: true }).click()
    const primary = host.getByTestId('primary-action')
    await primary.click()
    await expect(primary).toHaveText('Start timer')
    await primary.click()
    await expect(phones.getByText(/^Answered: [A-D]$/)).toHaveCount(4, { timeout: 15_000 })
    await expect(display.locator('[data-option-id]')).toHaveCount(4)
    expect(await quizzes()).toBe(before)

    const gone = page.waitForResponse((r) => r.url().endsWith('/api/v1/demo') && r.request().method() === 'DELETE')
    await page.getByRole('link', { name: 'Quizzes' }).first().click()
    expect((await gone).status()).toBe(200)
    await expect(page.getByRole('heading', { name: 'Quizzes', level: 1 })).toBeVisible()
  } finally {
    await ctx.close()
  }
})
