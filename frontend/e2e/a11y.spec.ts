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
    await play.getByRole('group', { name: 'Answer options' }).getByRole('button').first().click()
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

// Cevap açıldı / puan tablosu / etap sonucu / etap kesinleştirildikten sonraki (final) durumlar.
test('axe: cevap açıldı, puan tablosu, etap sonucu ve final durumları', async ({ browser }) => {
  const { competitionId, pin, codes } = freshSeed()
  const [hostCtx, dispCtx, playCtx] = await Promise.all([newScreen(browser), newScreen(browser), newScreen(browser)])
  const host = await hostCtx.newPage()
  const display = await dispCtx.newPage()
  const play = await playCtx.newPage()
  const control = (name: string): Promise<void> => host.getByRole('button', { name, exact: true }).click()
  const holdReveal = async (): Promise<void> => {
    const btn = host.getByRole('button', { name: 'Reveal answer (hold)' })
    await btn.hover()
    await host.mouse.down()
    await expect(host.getByRole('heading', { name: 'Answer revealed' })).toBeVisible()
    await host.mouse.up()
  }
  try {
    await host.goto(`/host/${competitionId}`)
    await host.getByLabel('Host PIN').fill(pin)
    await host.getByRole('button', { name: 'Sign in' }).click()
    await expect(host.getByRole('heading', { name: 'Pick a stage' })).toBeVisible()
    const key = await createDisplayKey(hostCtx.request, await sessionToken(host, 'host'))
    await display.goto(`/display#k=${key}`)
    await play.goto(`/play#c=${codes[0] ?? ''}`)
    await expect(play.getByText('Waiting for a session')).toBeVisible()

    await host.getByRole('button', { name: 'Open session' }).click()
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    await control('Show question')
    await expect(host.getByRole('heading', { name: 'Question ready' })).toBeVisible()
    await control('Start timer')
    await expect(host.getByRole('heading', { name: 'Timer running' })).toBeVisible()
    await play.getByRole('group', { name: 'Answer options' }).getByRole('button').first().click()
    await expect(play.getByText('Your answer is received and locked')).toBeVisible()
    await control('Lock')
    await expect(host.getByRole('heading', { name: 'Locked' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: kilitli')
    await expectNoSevereViolations(play, 'play: kilitli')

    await holdReveal()
    await expect(display.locator('main')).toHaveAttribute('data-status', 'revealed')
    await expect(play.getByText(/Correct answer|Your wrong answer/).first()).toBeVisible()
    await expectNoSevereViolations(host, 'host: cevap açıldı')
    await expectNoSevereViolations(display, 'display: cevap açıldı')
    await expectNoSevereViolations(play, 'play: cevap açıldı')

    await control('Scoreboard')
    await expect(display.locator('main')).toHaveAttribute('data-status', 'scoreboard')
    await expectNoSevereViolations(host, 'host: puan tablosu')
    await expectNoSevereViolations(display, 'display: puan tablosu')
    await expectNoSevereViolations(play, 'play: puan tablosu')

    // İkinci (son) soruyu cevapsız geç, etabı bitir.
    await control('Show question')
    await control('Start timer')
    await control('Lock')
    await holdReveal()
    await control('Scoreboard')
    await control('End stage')
    await expect(host.getByRole('heading', { name: 'Stage results' })).toBeVisible()
    await expect(display.locator('main')).toHaveAttribute('data-status', 'stage_results')
    await expectNoSevereViolations(host, 'host: etap sonucu')
    await expectNoSevereViolations(display, 'display: etap sonucu')
    await expectNoSevereViolations(play, 'play: etap sonucu')

    // Final: etap kesinleştirilir; host etap seçimine döner, display/play bitiş durumunda.
    await control('Finalize stage')
    await control('Yes, continue')
    await expect(host.getByRole('listitem').filter({ hasText: '1. Etap' })).toContainText('Completed')
    await expectNoSevereViolations(host, 'host: final (etap seçimi)')
    await expectNoSevereViolations(display, 'display: final')
    await expectNoSevereViolations(play, 'play: final')
  } finally {
    await Promise.all([hostCtx.close(), dispCtx.close(), playCtx.close()])
  }
})
