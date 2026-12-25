import { expect, test, type Page } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { newScreen, uniq } from './helpers.ts'

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/studio')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

// Yönetim paneli uçtan uca (S50): hesap aç → bağlantıyla şifre belirle → giriş → dondur.
test('site sahibi hesap açar, kişi bağlantıyla şifresini belirler, dondurulunca giremez', async ({ browser }) => {
  const id = uniq()
  const name = `School ${id}`
  const email = `school-${id}@example.test`
  const password = `e2e-local-pass-${id}`
  const ownerCtx = await newScreen(browser)
  const personCtx = await newScreen(browser)
  try {
    const owner = await ownerCtx.newPage()
    await signIn(owner, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD)
    await expect(owner.getByRole('heading', { name: 'Home' })).toBeVisible()
    await owner.getByRole('button', { name: 'Account', exact: true }).click()
    await owner.getByRole('link', { name: 'Administration' }).click()
    await expect(owner.getByRole('region', { name: 'Live games' }).getByText(/No games are open|Being played now|Open but quiet/).first()).toBeVisible()
    await expect(owner.getByRole('region', { name: 'Status' }).getByRole('alert')).toContainText('no record of a successful nightly backup')
    await owner.getByRole('button', { name: 'Create account' }).click()
    const dialog = owner.getByRole('dialog')
    await dialog.getByLabel('Name').fill(name)
    await dialog.getByLabel('Email').fill(email)
    await dialog.getByLabel('Your own password to confirm').fill(E2E_ADMIN_PASSWORD)
    await dialog.getByRole('button', { name: 'Create account' }).click()
    const url = await dialog.getByLabel('Link').inputValue()
    expect(url).toContain('/set-password#t=')
    await dialog.getByRole('button', { name: 'Close' }).click()
    const row = owner.getByRole('listitem').filter({ has: owner.getByRole('heading', { name }) })
    await expect(row).toContainText('Waiting for password')

    const person = await personCtx.newPage()
    await person.goto(url)
    await expect(person).toHaveURL(/\/set-password$/)
    await person.getByLabel('New password', { exact: true }).fill(password)
    await person.getByLabel(/^New password \(/).fill(password)
    await person.getByRole('button', { name: 'Save password' }).click()
    await expect(person.getByRole('heading', { name: 'Studio sign-in' })).toBeVisible()
    await signIn(person, email, password)
    await expect(person.getByRole('heading', { name: 'Home' })).toBeVisible()
    await person.goto('/studio/admin')
    await expect(person.getByRole('main').getByRole('alert')).toBeVisible()
    await expect(person.getByRole('button', { name: 'Create account' })).toHaveCount(0)

    // Kullanılmış bağlantı ikinci kez çalışmaz ve bu sekmedeki stüdyo oturumunu düşürmez.
    await person.goto(url)
    await person.getByLabel('New password', { exact: true }).fill(password)
    await person.getByLabel(/^New password \(/).fill(password)
    await person.getByRole('button', { name: 'Save password' }).click()
    await expect(person.getByRole('alert')).toBeVisible()
    await person.goto('/studio')
    await expect(person.getByRole('heading', { name: 'Home' })).toBeVisible()

    await owner.getByRole('button', { name: `${name}: freeze account` }).click()
    await dialog.getByLabel('Your own password to confirm').fill(E2E_ADMIN_PASSWORD)
    await dialog.getByRole('button', { name: 'Freeze' }).click()
    await expect(row).toContainText('Frozen')
    await signIn(person, email, password)
    await expect(person.getByRole('alert')).toBeVisible()
    await expect(person.getByRole('heading', { name: 'Home' })).toHaveCount(0)
  } finally {
    await ownerCtx.close()
    await personCtx.close()
  }
})
