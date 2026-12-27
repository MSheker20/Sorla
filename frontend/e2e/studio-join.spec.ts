import { expect, test } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { newScreen, sessionToken, setupGame, signIn } from './helpers.ts'

test('stüdyodan oyuna katılma: pencere, oyun, stüdyoya dönüş ve gruba geri dönüş', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 1, mode: 'open' })
  const ctx = await newScreen(browser)
  try {
    const page = await ctx.newPage()
    await signIn(page, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD)
    const menu = page.getByRole('complementary')
    await menu.getByRole('button', { name: 'Join a game' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill(game.pin ?? '')
    await dialog.getByRole('button', { name: 'Continue' }).click()
    await dialog.getByRole('textbox').fill('Studio Team')
    await dialog.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(page.getByText('Waiting for a question')).toBeVisible()
    await expect(page).toHaveURL(/\/play$/)
    const token = await sessionToken(page, 'play')

    await page.getByRole('link', { name: 'Back to studio' }).click()
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible()
    // Sayfa geçişi sürerken basılan tuş kaybolabilir; açık pencerede yeniden basmak zararsızdır.
    await expect(async () => {
      await page.keyboard.press('Alt+KeyK')
      await expect(dialog.getByText('Studio Team')).toBeVisible({ timeout: 1000 })
    }).toPass()
    await dialog.getByRole('button', { name: 'Return to game' }).click()
    await expect(page.getByText('Waiting for a question')).toBeVisible()
    expect(await sessionToken(page, 'play')).toBe(token)
  } finally {
    await ctx.close()
  }
})
