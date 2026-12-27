import { expect, test } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { newScreen, signIn, uniq } from './helpers.ts'

// Hesap isteği uçtan uca (S74): açılış sayfası → form → bildirim → site sahibi onaylar ya da reddeder.
test('ziyaretçi hesap ister, site sahibi bildirimden açar, ikinci isteği reddeder', async ({ browser }) => {
  const id = uniq()
  const wanted = { name: `Chess Club ${id}`, email: `club-${id}@example.test` }
  const unwanted = { name: `Spam ${id}`, email: `spam-${id}@example.test` }
  const visitorCtx = await newScreen(browser)
  const ownerCtx = await newScreen(browser)
  try {
    const visitor = await visitorCtx.newPage()
    await visitor.goto('/')
    await visitor.getByRole('link', { name: 'Request an account' }).click()
    for (const person of [wanted, unwanted]) {
      await visitor.getByLabel('Your name').fill(person.name)
      await visitor.getByLabel('Email').fill('not-an-address')
      await visitor.getByRole('button', { name: 'Send request' }).click()
      await expect(visitor.getByLabel('Email')).toBeFocused()
      await visitor.getByLabel('Email').fill(person.email)
      await visitor.getByText('Club', { exact: true }).click()
      await visitor.getByRole('button', { name: 'Send request' }).click()
      await expect(visitor.getByText(person.email)).toBeVisible()
      await visitor.getByRole('button', { name: 'Back to sign-in' }).click()
      await visitor.getByRole('button', { name: 'Request an account' }).click()
    }

    const owner = await ownerCtx.newPage()
    await signIn(owner, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD)
    await owner.getByRole('button', { name: /^Notifications/ }).click()
    await owner.getByRole('link', { name: /New account request/ }).first().click()
    await expect(owner.getByRole('tab', { name: /^Requests/ })).toHaveAttribute('aria-selected', 'true')

    const row = (name: string) => owner.getByRole('listitem').filter({ has: owner.getByRole('heading', { name }) })
    await expect(row(wanted.name)).toContainText('Club')
    await row(wanted.name).getByRole('button', { name: /create account/i }).click()
    const dialog = owner.getByRole('dialog')
    await dialog.getByLabel('Your own password to confirm').fill(E2E_ADMIN_PASSWORD)
    await dialog.getByRole('button', { name: /create account/i }).click()
    expect(await dialog.getByLabel('Link').inputValue()).toContain('/set-password#t=')
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(row(wanted.name)).toHaveCount(0)

    await row(unwanted.name).getByRole('button', { name: /reject/i }).click()
    await owner.getByRole('button', { name: 'Reject request' }).click()
    await expect(row(unwanted.name)).toHaveCount(0)
    await owner.getByRole('tab', { name: 'Accounts' }).click()
    await expect(row(wanted.name)).toContainText('Waiting for password')
    await expect(row(unwanted.name)).toHaveCount(0)
  } finally {
    await visitorCtx.close()
    await ownerCtx.close()
  }
})
