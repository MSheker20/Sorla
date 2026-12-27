import { expect, test } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { newScreen, signIn } from './helpers.ts'

// "Bu cihazda oturumumu açık tut": çerez gerçek tarayıcıda yeni sekmede ve belirteç geçersizken çalışır, çıkışta silinir.
test('oturum yeni sekmede sürer, çıkışta kapanır', async ({ browser }) => {
  const ctx = await newScreen(browser)
  try {
    const first = await ctx.newPage()
    await first.goto('/studio')
    await first.getByLabel('Keep me signed in on this device').check()
    await signInHere(first)
    await expect(first.getByRole('heading', { name: 'Home' })).toBeVisible()

    const [stored] = await ctx.cookies(new URL('/api/v1/auth/refresh', first.url()).href)
    expect(stored).toMatchObject({ name: 'sorla_studio', httpOnly: true, sameSite: 'Strict' })

    const second = await ctx.newPage()
    await second.goto('/studio/account')
    await expect(second.getByRole('list', { name: 'Devices that stay signed in' })).toContainText('This device')

    await second.getByRole('button', { name: 'Account', exact: true }).click()
    await second.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(second.getByRole('heading', { name: 'Studio sign-in' })).toBeVisible()
    await expect.poll(async () => (await ctx.cookies(new URL('/api/v1/auth/refresh', first.url()).href)).length).toBe(0)
    await first.goto('/studio/quizzes')
    await expect(first.getByRole('heading', { name: 'Studio sign-in' })).toBeVisible()

    // Kutu işaretlenmeden giriş yeni sekmeye geçmez.
    await signIn(first, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD)
    await expect(first.getByRole('heading', { name: 'Home' })).toBeVisible()
    await second.goto('/studio')
    await expect(second.getByRole('heading', { name: 'Studio sign-in' })).toBeVisible()
  } finally {
    await ctx.close()
  }

  async function signInHere(page: import('@playwright/test').Page): Promise<void> {
    await page.getByLabel('Email').fill(E2E_ADMIN_EMAIL)
    await page.getByLabel('Password').fill(E2E_ADMIN_PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
  }
})
