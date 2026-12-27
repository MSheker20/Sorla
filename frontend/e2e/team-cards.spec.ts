import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { createCompetition, createQuiz, createTeams, importQuestions, newScreen, signIn, uniq } from './helpers.ts'

// Grup kartları A4'e tam oturur; PDF ve zip gerçek dosyadır, içlerinde her gruptan bir kart vardır.

const count = (pdf: Buffer, pattern: RegExp): number => pdf.toString('latin1').match(pattern)?.length ?? 0
const pages = (pdf: Buffer): number => count(pdf, /\/Type \/Page\b/g)

async function download(page: Page, button: string): Promise<{ name: string; bytes: Buffer }> {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()])
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) }
}

test('grup kartları: A4 sayfaları, PDF, zip ve tek kart', async ({ browser, request }) => {
  const quizId = await createQuiz(request, `Cards ${uniq()}`)
  await importQuestions(request, quizId, 1)
  const competitionId = await createCompetition(request, quizId, { title: `Cards ${uniq()}` })
  const names = ['8-B Bilge Baykuşlar Okul', 'WWWWWWWWWWWWWWWWWWWWWWWW', ...Array.from({ length: 8 }, (_, i) => `Kartal ${String(i + 3)}`)]
  await createTeams(request, competitionId, names)
  const ctx = await newScreen(browser)
  const page = await ctx.newPage()
  try {
    // Koyu ekranda da kart beyaz kâğıttır.
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/studio')
    await signIn(page, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD)
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
    await page.goto(`/studio/competitions/${competitionId}/teams/cards`)
    const cards = page.getByTestId('team-card')
    await expect(cards).toHaveCount(names.length)
    await expect(cards.first()).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await page.evaluate(() => document.fonts.ready)
    expect(await cards.evaluateAll((els) => els.filter((el) => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth).length)).toBe(0)

    for (const [option, sheets] of [['8 small cards per page', 2], ['2 large cards per page', 5]] as const) {
      await page.getByRole('radio', { name: option }).check()
      expect(pages(await page.pdf({ preferCSSPageSize: true })), option).toBe(sheets)
      const pdf = await download(page, 'Download PDF')
      expect(pdf.name).toMatch(/^sorla-cards-.*\.pdf$/)
      expect(pages(pdf.bytes), option).toBe(sheets)
      expect(count(pdf.bytes, /\/Subtype \/Image/g)).toBe(names.length)
    }

    const zip = await download(page, 'All images (.zip)')
    expect(zip.name).toMatch(/\.zip$/)
    // Zip'in merkezî dizininde her dosya için bir kayıt vardır.
    expect(zip.bytes.toString('latin1').split('PK\x01\x02')).toHaveLength(names.length + 1)
    const one = await download(page, 'Download image: Kartal 3')
    expect(one.name).toBe('sorla-03-kartal-3.png')
    expect(one.bytes.subarray(1, 4).toString()).toBe('PNG')

    await page.setViewportSize({ width: 360, height: 740 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  } finally {
    await ctx.close()
  }
})
