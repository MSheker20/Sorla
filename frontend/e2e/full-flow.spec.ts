import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { control, holdReveal, joinWithCode, newScreen, optionButton, questionsCsv, sessionToken, uniq, API, adminToken, bearer } from './helpers.ts'

// ROADMAP Faz 4.5 kabul: tek yönetici sıfırdan quiz kurar, CSV ile 20 soru yükler, 4 hazır grup ve
// 2 etaplı plan (ilk 2 grup finale) ile oyunu açar ve baştan sona oynatır.

async function questionRound(host: Page, players: { page: Page; letter: string }[]): Promise<void> {
  await control(host, 'Show question')
  await expect(host.getByRole('heading', { name: 'Question ready' })).toBeVisible()
  await control(host, 'Start timer')
  await expect(host.getByRole('heading', { name: 'Timer running' })).toBeVisible()
  for (const p of players) {
    await optionButton(p.page, p.letter).click()
    await expect(p.page.getByText('Your answer is received and locked')).toBeVisible()
  }
  await control(host, 'Lock')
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
    await expect(host.getByRole('heading', { name: 'Quizzes' })).toBeVisible()
    await host.getByRole('link', { name: 'New quiz' }).first().click()
    await host.getByLabel(/^Title \(English\)/).fill(title)
    await host.getByRole('button', { name: 'Create', exact: true }).click()
    await expect(host.getByRole('heading', { name: title })).toBeVisible()

    // 2) CSV ile 20 soru.
    await host.getByRole('button', { name: 'Import from CSV' }).click()
    await host.getByLabel('CSV file').setInputFiles({ name: 'questions.csv', mimeType: 'text/csv', buffer: Buffer.from(questionsCsv(20)) })
    await host.getByRole('button', { name: 'Preview' }).click()
    await expect(host.getByText('No errors: 20 questions can be imported.')).toBeVisible()
    await host.getByRole('button', { name: 'Import (20 questions)' }).click()
    await expect(host.getByText('20 questions imported.')).toBeVisible()

    // 3) 4 hazır grup.
    await host.getByRole('link', { name: 'Prepared teams' }).click()
    for (const [i, name] of names.entries()) {
      await host.getByRole('button', { name: 'Add team' }).click()
      await host.getByLabel(/^Team name \(English\)/).fill(name)
      await host.getByRole('button', { name: 'Save', exact: true }).click()
      await expect(host.getByRole('list', { name: 'Teams' }).getByRole('listitem')).toHaveCount(i + 1)
    }
    // Kodlar yalnız yönetici ucunda okunur (ekranda da vardır; burada ayrıştırma gerekmez).
    const adminTok = await sessionToken(host, 'admin')
    const quizUrl = host.url().replace(/\/teams$/, '')
    const quizId = quizUrl.slice(quizUrl.lastIndexOf('/') + 1)
    const teams = (await (await host.request.get(`${API}/quizzes/${quizId}/teams`, { headers: bearer(adminTok) })).json()) as {
      data: { name: { en: string }; join_code: string }[]
    }
    const codes = teams.data.map((t) => t.join_code)
    expect(codes).toHaveLength(4)

    // 4) "Oyna": hazır gruplar + 2 etap (3 + 2 soru; ilk etaptan 2 grup ilerler).
    await host.getByRole('button', { name: 'Play', exact: true }).click()
    const dialog = host.getByRole('dialog')
    await dialog.getByRole('radio', { name: /Prepared teams/ }).check()
    await dialog.getByRole('button', { name: 'Add stage' }).click()
    await dialog.getByLabel(/^Stage 1 name/).fill('Qualifier')
    await dialog.getByLabel(/^Stage 2 name/).fill('Final')
    await dialog.getByLabel('Stage 1 question count').fill('3')
    await dialog.getByLabel('Stage 2 question count').fill('2')
    await dialog.getByLabel('Top X teams advance from stage 1').fill('2')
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
        await expect(p3.getByText('✕ Wrong')).toBeVisible()
      }
      await control(host, 'Scoreboard')
      if (q < 3) await expect(host.getByRole('button', { name: 'Show question', exact: true })).toBeVisible()
    }
    await control(host, 'End stage')
    await expect(host.getByRole('heading', { name: 'Stage results' })).toBeVisible()
    await control(host, 'Finalize stage')
    await control(host, 'Yes, continue')
    await expect(host.getByRole('listitem').filter({ hasText: 'Qualifier' })).toContainText('Completed')

    // 7) Final etabı: yalnız ilk iki grup oynar (3 ve 4 elendi). İki soru.
    await host.getByRole('button', { name: 'Open session' }).click()
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    for (const q of [1, 2]) {
      await questionRound(host, [
        { page: p1, letter: 'A' },
        { page: p2, letter: 'B' },
      ])
      await control(host, 'Scoreboard')
      if (q < 2) await expect(host.getByRole('button', { name: 'Show question', exact: true })).toBeVisible()
    }
    await control(host, 'End stage')
    await expect(host.getByRole('heading', { name: 'Stage results' })).toBeVisible()
    await control(host, 'Finalize stage')
    await control(host, 'Yes, continue')
    await expect(host.getByRole('listitem').filter({ hasText: 'Final' })).toContainText('Completed')
    await expect(p1.getByText('Competition complete')).toBeVisible()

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
