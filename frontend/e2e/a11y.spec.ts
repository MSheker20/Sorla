import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { API, bearer, control, createCompetition, createTeams, enterHost, holdReveal, hostAct, joinWithCode, newScreen, openGame, optionButton, readEnvelope, setupGame, showQuestion, skipToPodium, uniq } from './helpers.ts'

// WCAG 2.2 AA axe taraması (ROADMAP Faz 4 / 4.5). Kabul: ciddi/kritik ihlal yok (display, host, play, stüdyo).
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function expectNoSevereViolations(page: Page, where: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  const severe = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  const summary = severe.map((v) => `${v.id} (${String(v.impact)}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
  expect(summary, `${where}: ciddi/kritik axe ihlalleri`).toEqual([])
}

test.describe.configure({ mode: 'serial' })

for (const lang of ['en-US', 'tr-TR']) {
  test(`axe: açılış, eşleştirme, play girişi, display ve stüdyo girişi (${lang})`, async ({ browser }) => {
    const ctx = await browser.newContext({ locale: lang })
    const page = await ctx.newPage()
    try {
      for (const path of ['/', '/host/pair', '/play', '/display', '/studio', '/set-password', '/set-password#t=x']) {
        await page.goto(path)
        await page.waitForLoadState('networkidle')
        await expectNoSevereViolations(page, path)
      }
    } finally {
      await ctx.close()
    }
  })
}

test('axe: host paneli ve display/play oturum ekranları', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 2, mode: 'teams', teams: ['Axe A', 'Axe B'] })
  const ctxs: BrowserContext[] = []
  const screen = async (): Promise<Page> => {
    const c = await newScreen(browser)
    ctxs.push(c)
    return c.newPage()
  }
  try {
    const host = await screen()
    const display = await screen()
    const play = await screen()
    await joinWithCode(play, game.teams[0]?.join_code ?? '')
    await expectNoSevereViolations(play, 'play: bekleme')

    await enterHost(host, game)
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: lobi')
    await host.getByRole('button', { name: /Connect phone/ }).click()
    await expect(host.getByRole('img', { name: 'Phone pairing QR code' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: telefonu bağla diyaloğu')
    await host.keyboard.press('Escape')
    await host.keyboard.press('w')
    await host.getByRole('button', { name: 'Create a link for another device' }).click()
    await expect(host.getByRole('img', { name: 'QR code of the display link' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: yansıtma ekranı diyaloğu')
    await host.keyboard.press('Escape')

    const ticket = await readEnvelope<{ display_url: string }>(
      await host.request.post(`${API}/host/display-tickets`, {
        headers: bearer(await host.evaluate(() => (JSON.parse(sessionStorage.getItem('sorla.session.host') ?? '{}') as { token: string }).token)),
        data: {},
      }),
    )
    await display.goto(ticket.body.data?.display_url ?? '')
    await expect(display.getByTestId('game-pin').or(display.getByRole('img', { name: 'QR code for the join page' }))).toBeVisible()
    await expectNoSevereViolations(display, 'display: lobi')

    await showQuestion(host)
    await expect(host.getByRole('heading', { name: 'Question on screen' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: soru hazır')
    await expect(display.locator('main')).toHaveAttribute('data-status', 'question_shown')
    await expectNoSevereViolations(display, 'display: soru')
    await expect(optionButton(play, 'A')).toBeVisible()
    await expectNoSevereViolations(play, 'play: soru')
    await control(host, 'Start timer')
    await expect(host.getByRole('heading', { name: 'Timer running' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: süre')
    await optionButton(play, 'A').click()
    await expect(play.getByText('Your answer is received and locked')).toBeVisible()
    await expectNoSevereViolations(play, 'play: cevap gönderildi')
  } finally {
    await Promise.all(ctxs.map((c) => c.close()))
  }
})

test('axe: stüdyo sayfaları ve "Oyna" diyaloğu', async ({ browser, request }) => {
  const title = `Axe ${uniq()}`
  const { quizId } = await setupGame(request, { questions: 2, mode: 'open', title })
  const competitionId = await createCompetition(request, quizId, { title })
  const teams = await createTeams(request, competitionId, ['Axe A', 'Axe B'])
  await openGame(request, { competitionId, teamIds: teams.map((t) => t.id) })
  const ctx = await newScreen(browser)
  const page = await ctx.newPage()
  try {
    await page.goto('/studio')
    await page.getByLabel('Email').fill(E2E_ADMIN_EMAIL)
    await page.getByLabel('Password').fill(E2E_ADMIN_PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
    const quiz = `/studio/quizzes/${quizId}`
    const competition = `/studio/competitions/${competitionId}`
    for (const path of [
      '/studio', '/studio/quizzes', '/studio/quizzes/new', quiz, `${quiz}/games`, `${quiz}/settings`,
      '/studio/competitions', '/studio/competitions/new', competition, `${competition}/teams/cards`, `${competition}/games`,
      '/studio/media', '/studio/themes', '/studio/account', '/studio/admin', '/studio/admin?bolum=bildirilenler', '/studio/admin?bolum=kaldirilanlar', '/studio/explore',
    ]) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      await expectNoSevereViolations(page, path)
    }
    // Açık oyun varken "Devam", yoksa "Oyna" diyaloğu: yeni quiz ile diyalog taranır.
    await page.goto('/studio/quizzes/new')
    await page.getByLabel(/^Title \(English\)/).fill(`Axe dialog ${uniq()}`)
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expectNoSevereViolations(page, 'oyna diyaloğu')
    // Tarama site sahibinin hız sınırını (60 istek + saniyede 5) bitirir; sonraki testler aynı hesabı kullanır.
    await page.waitForTimeout(12_000)
  } finally {
    await ctx.close()
  }
})

// Cevap açıldı / puan tablosu / etap sonucu / etap kesinleştirildikten sonraki (final) durumlar.
test('axe: cevap açıldı, puan tablosu, etap sonucu ve final durumları', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 2, mode: 'teams', teams: ['Axe A', 'Axe B'] })
  const ctxs: BrowserContext[] = []
  const screen = async (): Promise<Page> => {
    const c = await newScreen(browser)
    ctxs.push(c)
    return c.newPage()
  }
  try {
    const host = await screen()
    const display = await screen()
    const play = await screen()
    await enterHost(host, game)
    const hostToken = game.hostToken
    const ticket = await readEnvelope<{ display_url: string }>(
      await host.request.post(`${API}/host/display-tickets`, { headers: bearer(hostToken), data: {} }),
    )
    await display.goto(ticket.body.data?.display_url ?? '')
    await expect(display.getByTestId('game-pin').or(display.getByRole('img', { name: 'QR code for the join page' }))).toBeVisible()
    await joinWithCode(play, game.teams[0]?.join_code ?? '')

    await showQuestion(host)
    await control(host, 'Start timer')
    await expect(host.getByRole('heading', { name: 'Timer running' })).toBeVisible()
    await optionButton(play, 'A').click()
    await expect(play.getByText('Your answer is received and locked')).toBeVisible()
    await control(host, 'Lock answers')
    await expect(host.getByRole('heading', { name: 'Locked' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: kilitli')
    await expectNoSevereViolations(play, 'play: kilitli')

    await holdReveal(host)
    await expect(display.locator('main')).toHaveAttribute('data-status', 'revealed')
    await expect(play.getByText(/CORRECT|Wrong/).first()).toBeVisible()
    await expectNoSevereViolations(host, 'host: cevap açıldı')
    await host.keyboard.press('m')
    await expect(host.getByRole('region', { name: 'Fix and settings' })).toBeVisible()
    await expectNoSevereViolations(host, 'host: düzelt ve ayarlar')
    await host.keyboard.press('Escape')
    await expectNoSevereViolations(display, 'display: cevap açıldı')
    await expectNoSevereViolations(play, 'play: cevap açıldı')

    await control(host, 'Show scoreboard')
    await expect(display.locator('main')).toHaveAttribute('data-status', 'scoreboard')
    await expectNoSevereViolations(host, 'host: puan tablosu')
    await expectNoSevereViolations(display, 'display: puan tablosu')
    await expectNoSevereViolations(play, 'play: puan tablosu')

    // İkinci (son) soruyu cevapsız geç, etabı bitir.
    await showQuestion(host)
    await control(host, 'Start timer')
    await control(host, 'Lock answers')
    await holdReveal(host)
    // Etapsız oyunda sonuç ekranı yalnız eşitlikte açılır; tarama için API'den gidilir.
    await hostAct(request, game.hostToken, 'end_stage')
    await expect(host.getByRole('heading', { name: 'Results', exact: true })).toBeVisible()
    await expect(display.locator('main')).toHaveAttribute('data-status', 'stage_results')
    await expectNoSevereViolations(host, 'host: etap sonucu')
    await expectNoSevereViolations(display, 'display: etap sonucu')
    await expectNoSevereViolations(play, 'play: etap sonucu')

    // Final: etap kesinleştirilir; display/play bitiş durumunda.
    await control(host, 'Finish game')
    await control(host, 'Finish')
    await expect(host.getByRole('heading', { name: 'Game over' })).toBeVisible()
    await expect(play.getByRole('main').getByText('Look at the screen')).toBeVisible()
    await expectNoSevereViolations(host, 'host: perde')
    await expectNoSevereViolations(display, 'display: perde')
    await expectNoSevereViolations(play, 'play: perde')
    await skipToPodium(host)
    await expect(play.getByTestId('won')).toBeVisible()
    await expectNoSevereViolations(host, 'host: final')
    await expectNoSevereViolations(display, 'display: final')
    await expectNoSevereViolations(play, 'play: final')

    // Özet bulgusu: en zor soru ekranda.
    await control(host, 'Show summary')
    await expect(display.getByTestId('final-finding')).toBeVisible()
    await expectNoSevereViolations(display, 'display: özet bulgusu')
  } finally {
    await Promise.all(ctxs.map((c) => c.close()))
  }
})
