import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { createDisplayKey, freshSeed, newScreen, seed, sessionToken } from './helpers.ts'

// WCAG 2.2 AA axe taraması (ROADMAP Faz 4). Kabul: ciddi/kritik ihlal yok (display, host, play, stüdyo).
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function expectNoSevereViolations(page: Page, where: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  const severe = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  const summary = severe.map((v) => `${v.id} (${String(v.impact)}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
  expect(summary, `${where}: ciddi/kritik axe ihlalleri`).toEqual([])
}

test.describe.configure({ mode: 'serial' })

for (const lang of ['en-US', 'tr-TR']) {
  test(`axe: açılış, host girişi, play girişi, stüdyo girişi (${lang})`, async ({ browser }) => {
    const { competitionId } = seed()
    const ctx = await browser.newContext({ locale: lang })
    const page = await ctx.newPage()
    try {
      for (const path of ['/', `/host/${competitionId}`, '/play', '/display', '/studio']) {
        await page.goto(path)
        await page.waitForLoadState('networkidle')
        await expectNoSevereViolations(page, path)
      }
    } finally {
      await ctx.close()
    }
  })
}

test('axe: host paneli ve display/play oturum ekranları', async ({ browser }) => {
  const { competitionId, pin, codes } = freshSeed()
  const [hostCtx, dispCtx, playCtx] = await Promise.all([newScreen(browser), newScreen(browser), newScreen(browser)])
  const host = await hostCtx.newPage()
  const display = await dispCtx.newPage()
  const play = await playCtx.newPage()
  try {
    await host.goto(`/host/${competitionId}`)
    await host.getByLabel('Host PIN').fill(pin)
    await host.getByRole('button', { name: 'Sign in' }).click()
    await expect(host.getByRole('heading', { name: 'Pick a stage' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: etap seçimi')

    const key = await createDisplayKey(hostCtx.request, await sessionToken(host, 'host'))
    await display.goto(`/display#k=${key}`)
    await expect(display.getByRole('heading', { name: 'The competition has not started yet' })).toBeVisible()
    await expectNoSevereViolations(display, 'display: bekleme')
    await play.goto(`/play#c=${codes[0] ?? ''}`)
    await expect(play.getByText('Waiting for a session')).toBeVisible()
    await expectNoSevereViolations(play, 'play: bekleme')

    await host.getByRole('button', { name: 'Open session' }).click()
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: lobi')
    await host.getByRole('button', { name: 'Show question', exact: true }).click()
    await expect(host.getByRole('heading', { name: 'Question ready' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: soru hazır')
    await expectNoSevereViolations(display, 'display: soru')
    await expectNoSevereViolations(play, 'play: soru')
    await host.getByRole('button', { name: 'Start timer', exact: true }).click()
    await expect(host.getByRole('heading', { name: 'Timer running' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: süre')
    await play.getByRole('button').first().click()
    await expect(play.getByText('Your answer is received and locked')).toBeVisible()
    await expectNoSevereViolations(play, 'play: cevap gönderildi')
  } finally {
    await Promise.all([hostCtx.close(), dispCtx.close(), playCtx.close()])
  }
})

test('axe: stüdyo sayfaları', async ({ browser }) => {
  const { competitionId } = seed()
  const ctx = await newScreen(browser)
  const page = await ctx.newPage()
  try {
    await page.goto('/studio')
    await page.getByLabel(/email/i).fill(E2E_ADMIN_EMAIL)
    await page.getByLabel(/password/i).fill(E2E_ADMIN_PASSWORD)
    await page.getByRole('button', { name: /sign in/i }).click()
    await expect(page).toHaveURL(/\/studio\/competitions/)
    const base = `/studio/competitions/${competitionId}`
    for (const path of ['/studio/competitions', base, `${base}/stages`, `${base}/teams`, `${base}/questions`, '/studio/media', '/studio/themes', '/studio/admins', '/studio/account']) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      await expectNoSevereViolations(page, path)
    }
  } finally {
    await ctx.close()
  }
})
