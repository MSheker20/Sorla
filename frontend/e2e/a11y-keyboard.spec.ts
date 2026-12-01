import { expect, test, type Page } from '@playwright/test'

import { freshSeed, newScreen } from './helpers.ts'

// Host akışı yalnızca klavyeyle tamamlanır (ROADMAP Faz 4 kabul): fare yok, Tab ile odaklanıp Enter/Space ile etkinleştirme.

/** Tab ile verilen adlı düğmeye ulaşır (en çok `max` basış); ulaşılamazsa test başarısız olur. */
async function tabTo(page: Page, name: string, max = 60): Promise<void> {
  const target = page.getByRole('button', { name, exact: true })
  for (let i = 0; i < max; i++) {
    // Düğme DOM'da yokken evaluate eylem zaman aşımı boyunca bekler; önce varlığı denetlenir.
    if ((await target.count()) > 0 && (await target.evaluate((el) => el === document.activeElement).catch(() => false))) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`"${name}" düğmesine Tab ile ulaşılamadı`)
}

async function press(page: Page, name: string): Promise<void> {
  await tabTo(page, name)
  await page.keyboard.press('Enter')
}

test('host akışı yalnızca klavyeyle tamamlanır', async ({ browser }) => {
  const { competitionId, pin } = freshSeed()
  const ctx = await newScreen(browser)
  const host = await ctx.newPage()
  try {
    await host.goto(`/host/${competitionId}`)
    await host.getByLabel('Host PIN').focus()
    await host.keyboard.type(pin)
    await host.keyboard.press('Enter') // form gönderimi
    await expect(host.getByRole('heading', { name: 'Pick a stage' })).toBeVisible()

    await press(host, 'Open session')
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    await press(host, 'Show question')
    await expect(host.getByRole('heading', { name: 'Question ready' })).toBeVisible()
    await press(host, 'Start timer')
    await expect(host.getByRole('heading', { name: 'Timer running' })).toBeVisible()
    await press(host, 'Lock')
    await expect(host.getByRole('heading', { name: 'Locked' })).toBeVisible()

    // Cevabı aç: basılı tutma düğmesi klavyede Space basılı tutularak çalışır.
    await tabTo(host, 'Reveal answer (hold)')
    await host.keyboard.down('Space')
    await expect(host.getByRole('heading', { name: 'Answer revealed' })).toBeVisible()
    await host.keyboard.up('Space')

    await press(host, 'Scoreboard')
    await press(host, 'Show question')
    await press(host, 'Start timer')
    await press(host, 'Lock')
    await tabTo(host, 'Reveal answer (hold)')
    await host.keyboard.down('Space')
    await expect(host.getByRole('heading', { name: 'Answer revealed' })).toBeVisible()
    await host.keyboard.up('Space')
    await press(host, 'Scoreboard')
    await press(host, 'End stage')
    await expect(host.getByRole('heading', { name: 'Stage results' })).toBeVisible()
    await press(host, 'Finalize stage')
    await press(host, 'Yes, continue')
    await expect(host.getByRole('listitem').filter({ hasText: '1. Etap' })).toContainText('Completed')
  } finally {
    await ctx.close()
  }
})
