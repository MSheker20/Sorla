import { expect, test } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { newScreen, signIn, uniq } from './helpers.ts'

// Geri bildirim uçtan uca (S75): pencere sayfayı kapatmaz → Yönetim → çözüldü → yazanın zili.
test('geri bildirim yazılır, sayfa değişse de pencere kalır, çözülünce bildirim gelir', async ({ browser }) => {
  const text = `Save button is stuck ${uniq()}`
  const ctx = await newScreen(browser)
  try {
    const page = await ctx.newPage()
    await signIn(page, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD)
    await page.getByRole('button', { name: 'Feedback', exact: true }).click()
    const popup = page.getByRole('dialog', { name: 'Feedback' })
    await popup.getByLabel('What happened?').fill(text)
    // Pencere açıkken arkadaki menü çalışır.
    await page.getByRole('link', { name: 'Themes', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Themes', level: 1 })).toBeVisible()
    await expect(popup.getByLabel('What happened?')).toHaveValue(text)
    await popup.getByRole('button', { name: 'Send' }).click()
    const thanks = page.getByRole('dialog', { name: 'We got your message' })
    await thanks.getByRole('button', { name: 'Close' }).last().click()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.goto('/studio/admin?bolum=geri-bildirim')
    const row = page.getByRole('listitem').filter({ hasText: text })
    await expect(row).toContainText('Bug')
    await row.getByRole('button', { name: /mark as resolved/ }).click()
    await expect(row).toBeHidden()
    await page.reload()
    await page.getByRole('button', { name: /^Notifications/ }).click()
    const notice = page.getByRole('list', { name: 'Notifications' }).getByRole('listitem').filter({ hasText: text })
    await expect(notice).toContainText('The bug you reported is resolved')
  } finally {
    await ctx.close()
  }
})
