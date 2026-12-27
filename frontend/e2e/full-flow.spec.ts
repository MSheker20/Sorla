import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { control, holdReveal, joinWithCode, newScreen, optionButton, questionsCsv, sessionToken, showQuestion, skipToPodium, uniq, API, adminToken, bearer } from './helpers.ts'

// ROADMAP Faz 4.5 kabul: tek yönetici sıfırdan quiz kurar, CSV ile 20 soru yükler, 4 hazır grup ve
// 2 etaplı plan (ilk 2 grup finale) ile oyunu açar ve baştan sona oynatır.

async function questionRound(host: Page, players: { page: Page; letter: string }[]): Promise<void> {
  await showQuestion(host)
  await expect(host.getByRole('heading', { name: 'Question on screen' })).toBeVisible()
  await control(host, 'Start timer')
  await expect(host.getByRole('heading', { name: 'Timer running' })).toBeVisible()
  for (const p of players) {
    await optionButton(p.page, p.letter).click()
    await expect(p.page.getByText('Your answer is received and locked')).toBeVisible()
  }
  await control(host, 'Lock answers')
  await expect(host.getByRole('heading', { name: 'Locked' })).toBeVisible()
  await holdReveal(host)
}

test('hazır gruplar: stüdyoda kurulum, 2 etaplı plan, baştan sona oyun', async ({ browser }) => {
  test.setTimeout(240_000)
  const title = `Prepared ${uniq()}`
  const names = ['Red Foxes', 'Blue Owls', 'Green Frogs', 'Gold Bees']
  const ctxs: BrowserContext[] = []
  const screen = async (): Promise<Page> => {
    const c = await newScreen(browser)
    ctxs.push(c)
    return c.newPage()
  }
  try {
    const host = await screen()

    // 1) Stüdyo girişi ve quiz oluşturma.
    await host.goto('/studio')
    await host.getByLabel('Email').fill(E2E_ADMIN_EMAIL)
    await host.getByLabel('Password').fill(E2E_ADMIN_PASSWORD)
    await host.getByRole('button', { name: 'Sign in' }).click()
    await expect(host.getByRole('heading', { name: 'Home' })).toBeVisible()
    await host.getByRole('link', { name: 'New quiz' }).first().click()
    await host.getByLabel(/^Title \(English\)/).fill(title)
    await host.getByRole('button', { name: 'Create', exact: true }).click()
    await expect(host.getByRole('heading', { name: title })).toBeVisible()

    // 2) CSV ile 20 soru.
    await host.getByRole('button', { name: 'More ways to add' }).click()
    await host.getByRole('menuitem', { name: 'Import from Excel' }).click()
    await host.getByLabel('Excel or CSV file').setInputFiles({ name: 'questions.csv', mimeType: 'text/csv', buffer: Buffer.from(questionsCsv(20)) })
    await host.getByRole('region', { name: 'Import from Excel' }).getByRole('button', { name: 'Preview' }).click()
    await expect(host.getByText('No errors: 20 questions can be imported.')).toBeVisible()
    await host.getByRole('button', { name: 'Import (20 questions)' }).click()
    await expect(host.getByText('20 questions imported.')).toBeVisible()

    // 3) Yarışma: aynı quiz'den 3 + 2 soru, ilk etaptan 2 grup ilerler.
    const quizId = new URL(host.url()).pathname.split('/').at(-1) ?? ''
    await host.getByRole('link', { name: 'Competitions', exact: true }).click()
    await host.getByRole('link', { name: 'New competition' }).click()
    const competitionTitle = `Cup ${uniq()}`
    await host.getByLabel(/^Title \(English\)/).fill(competitionTitle)
    await host.getByRole('button', { name: 'Create', exact: true }).click()
    await expect(host.getByRole('heading', { name: competitionTitle })).toBeVisible()

    await host.getByRole('tab', { name: 'Stages' }).click()
    const stages = host.getByRole('region', { name: 'Stages' })
    for (const [name, count] of [['Qualifier', '3'], ['Final', '2']] as const) {
      await stages.getByRole('button', { name: 'Add stage' }).click()
      const row = stages.getByRole('listitem').last()
      await row.getByRole('combobox', { name: 'Quiz' }).selectOption(quizId)
      await row.getByLabel(/^Stage name \(English,/).fill(name)
      await row.getByLabel('Number of questions').fill(count)
    }
    await stages.getByLabel('Top teams that advance').fill('2')
    await stages.getByRole('button', { name: 'Save stages' }).click()
    await expect(stages.getByText('Saved.', { exact: true })).toBeVisible()

    await host.getByRole('tab', { name: 'Fixed teams' }).click()
    const fixedTeams = host.getByRole('region', { name: 'Fixed teams' })
    for (const [i, name] of names.entries()) {
      await fixedTeams.getByRole('button', { name: 'Add team' }).click()
      const form = fixedTeams.getByRole('form', { name: 'New team' })
      await form.getByLabel(/^Team name \(English\)/).fill(name)
      await form.getByRole('button', { name: 'Save', exact: true }).click()
      await expect(fixedTeams.getByRole('list', { name: 'Teams' }).getByRole('listitem')).toHaveCount(i + 1)
    }
    // Kodlar yalnız yönetici ucunda okunur (ekranda da vardır; burada ayrıştırma gerekmez).
    const adminTok = await sessionToken(host, 'admin')
    const competitionId = new URL(host.url()).pathname.split('/').at(-1) ?? ''
    const teams = (await (await host.request.get(`${API}/competitions/${competitionId}/teams`, { headers: bearer(adminTok) })).json()) as {
      data: { name: { en: string }; join_code: string }[]
    }
    const codes = teams.data.map((t) => t.join_code)
    expect(codes).toHaveLength(4)

    // 4) "Oyna": dört hazır grubun tamamı seçili.
    await host.getByRole('button', { name: 'Play', exact: true }).click()
    const dialog = host.getByRole('dialog', { name: 'Start the competition' })
    for (const name of names) await expect(dialog.getByRole('checkbox', { name })).toBeChecked()
    await dialog.getByRole('button', { name: 'Start', exact: true }).click()
    // Oyun açılınca ilk etabın oturumu sistem tarafından lobide açılır.
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()

    // 5) Dört grup kendi kodlarıyla girer.
    const players: Page[] = []
    for (const code of codes) {
      const p = await screen()
      await joinWithCode(p, code)
      players.push(p)
    }
    const [p1, p2, p3, p4] = players as [Page, Page, Page, Page]

    // 6) Etap 1: grup 1 ve 2 doğru (A), grup 3 ve 4 yanlış (B). Üç soru.
    for (const q of [1, 2, 3]) {
      await questionRound(host, [
        { page: p1, letter: 'A' },
        { page: p2, letter: 'A' },
        { page: p3, letter: 'B' },
        { page: p4, letter: 'B' },
      ])
      if (q === 1) {
        await expect(p1.getByText('+10 pts')).toBeVisible()
        await expect(p3.locator('[data-result="wrong"]')).toBeVisible()
      }
      await control(host, 'Show scoreboard')
      if (q < 3) await expect(host.getByRole('button', { name: 'Show next question', exact: true })).toBeVisible()
    }
    await control(host, 'End stage')
    await expect(host.getByRole('heading', { name: 'Stage results' })).toBeVisible()
    await control(host, 'Finalize stage')
    await control(host, 'Finalize')
    await expect(host.getByRole('listitem').filter({ hasText: 'Qualifier' })).toContainText('Completed')

    // 7) Final etabı: yalnız ilk iki grup oynar (3 ve 4 elendi). İki soru.
    await host.getByRole('button', { name: 'Open session' }).click()
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    for (const q of [1, 2]) {
      await questionRound(host, [
        { page: p1, letter: 'A' },
        { page: p2, letter: 'B' },
      ])
      await control(host, 'Show scoreboard')
      if (q < 2) await expect(host.getByRole('button', { name: 'Show next question', exact: true })).toBeVisible()
    }
    // Oyun bitince yeni bilet verilmez: ekran bitişten önce açılır.
    const display = await screen()
    const ticket = (await (await host.request.post(`${API}/host/display-tickets`, { headers: bearer(await sessionToken(host, 'host')), data: {} })).json()) as {
      data: { display_url: string }
    }
    const displayUrl = new URL(ticket.data.display_url)
    await display.goto(`${displayUrl.pathname}${displayUrl.hash}`)
    await display.getByRole('button', { name: 'Start', exact: true }).click()
    await control(host, 'End stage')
    await expect(host.getByRole('heading', { name: 'Stage results' })).toBeVisible()
    await control(host, 'Finalize stage')
    await control(host, 'Finalize')
    await expect(host.getByRole('heading', { name: 'Game over' })).toBeVisible()
    // Büyük final: perde iner, telefon sonucu söylemez; host doğrudan podyuma geçer (adımlar: grand-final.spec).
    await expect(display.getByTestId('curtain')).toBeVisible()
    await expect(p1.getByRole('main').getByText('Look at the screen')).toBeVisible()
    await skipToPodium(host)
    await expect(p1.getByTestId('won')).toBeVisible()
    await expect(p2.getByText('Competition complete')).toBeVisible()

    // 8) Oyun özeti: bulgular host'un düğmesiyle display'de sırayla açılır, sonra podyuma dönülür.
    await expect(display.getByTestId('podium')).toBeVisible()
    await control(host, 'Show summary')
    await expect(display.getByRole('heading', { name: 'Toughest question' })).toBeVisible()
    await expect(display.getByTestId('final-finding').getByText(/Quokka riddle/)).toBeVisible()
    await control(host, 'Next finding')
    await expect(display.getByRole('heading', { name: 'Lightning' })).toBeVisible()
    await control(host, 'Next finding')
    await expect(display.getByRole('heading', { name: 'Unstoppable' })).toBeVisible()
    await expect(display.getByText('5 correct in a row')).toBeVisible()
    await control(host, 'Back to podium')
    await expect(display.getByTestId('podium')).toBeVisible()
    // Telefon: kendi bulguları; soru metni yok. İlk etapta elenen grup da özetini görür.
    await expect(p1.getByTestId('team-summary')).toContainText('toughest question')
    await expect(p1.getByTestId('team-summary')).toContainText('5/5')
    await expect(p3.getByTestId('team-summary')).toContainText('0/3')
    await expect(p1.getByText(/Quokka riddle/)).toHaveCount(0)
    // Sonuç kartı tarayıcıda çizilir; masaüstü tarayıcıda iner (telefonda paylaşma menüsü).
    const download = p1.waitForEvent('download')
    await p1.getByRole('button', { name: 'Download card' }).click()
    expect((await download).suggestedFilename()).toMatch(/^sorla-.+\.png$/)

    // Yönetici ucundan: oyun sonuçları iki etap ve dört grup içerir.
    const token = await adminToken(host.request)
    const gameId = host.url().split('/host/')[1] ?? ''
    expect(gameId).not.toBe('')
    const detail = (await (await host.request.get(`${API}/games/${gameId}`, { headers: bearer(token) })).json()) as {
      data: { stages: { status: string }[]; team_count: number }
    }
    expect(detail.data.stages).toHaveLength(2)
    expect(detail.data.team_count).toBe(4)
  } finally {
    await Promise.all(ctxs.map((c) => c.close()))
  }
})
