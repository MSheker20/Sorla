import { expect, test, type Browser, type BrowserContext, type FrameLocator, type Locator, type Page } from '@playwright/test'

import { adminToken, API, bearer, createCompetition, createQuiz, createTeams, importQuestions, joinWithCode, newScreen, openGame, readEnvelope, uniq } from './helpers.ts'

interface Demo {
  ctx: BrowserContext
  page: Page
  display: FrameLocator
  phones: Locator
  primary: Locator
}

/** Demoyu başlatır; yarışma ekranı "Start" ile açılmış, oyun lobidedir. */
async function startDemo(browser: Browser, token: string, path: string, teams: number): Promise<Demo> {
  const ctx = await newScreen(browser, { viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  await page.goto('/studio')
  await page.evaluate((t) => {
    sessionStorage.setItem('sorla.session.admin', JSON.stringify({ token: t, gameId: null }))
  }, token)
  await page.goto(path)
  const news = page.getByRole('dialog').getByRole('button').last()
  if (await news.isVisible().catch(() => false)) await news.click()
  await page.getByRole('button', { name: 'Start the demo' }).click()
  const display = page.frameLocator('iframe[title="The big screen"]')
  const phones = page.getByRole('region', { name: "The teams' phones" })
  await expect(phones.getByRole('listitem')).toHaveCount(teams)
  await display.getByRole('button', { name: 'Start', exact: true }).click()
  return { ctx, page, display, phones, primary: page.frameLocator('iframe[title="Your controls"]').getByTestId('primary-action') }
}

/** İlk soruyu gösterip süreyi başlatır. */
async function ask(primary: Locator): Promise<void> {
  await primary.click()
  await expect(primary).toHaveText('Start timer')
  await primary.click()
}

async function leave(page: Page): Promise<void> {
  const gone = page.waitForResponse((r) => r.url().endsWith('/api/v1/demo') && r.request().method() === 'DELETE')
  await page.getByRole('link', { name: 'Quizzes' }).first().click()
  expect((await gone).status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'Quizzes', level: 1 })).toBeVisible()
}

/** Canlı demo (PC S52): host ve display aynı sekmede çerçevelidir; oturum düşmez, çıkınca iz kalmaz. */
test('canlı demo oynanır ve iz bırakmaz', async ({ browser, request }) => {
  const token = await adminToken(request)
  const quizzes = async (): Promise<number> => (await readEnvelope<unknown[]>(await request.get(`${API}/quizzes`, { headers: bearer(token) }))).body.data?.length ?? -1
  const before = await quizzes()

  const { ctx, page, display, phones, primary } = await startDemo(browser, token, '/studio/demo', 4)
  try {
    await ask(primary)
    await expect(phones.getByText(/^Answered: [A-D]$/)).toHaveCount(4, { timeout: 15_000 })
    await expect(display.locator('[data-option-id]')).toHaveCount(4)
    expect(await quizzes()).toBe(before)
    await leave(page)
  } finally {
    await ctx.close()
  }
})

test('kendi quizinin demosu gerçek oyunu açıkken de oynanır, quiz ve oyunu değişmez', async ({ browser, request }) => {
  const token = await adminToken(request)
  const quizId = await createQuiz(request, `Demo own ${uniq()}`)
  await importQuestions(request, quizId, 2)
  const real = await openGame(request, { quizId })

  const { ctx, page, phones, display, primary } = await startDemo(browser, token, `/studio/demo?quiz=${quizId}`, 4)
  try {
    await ask(primary)
    await expect(display.getByText('Quokka riddle 1')).toBeVisible()
    await expect(phones.getByText(/^Answered: [A-D]$/)).toHaveCount(4, { timeout: 15_000 })
    await leave(page)
    const games = await readEnvelope<{ id: string; status: string }[]>(await request.get(`${API}/quizzes/${quizId}/games`, { headers: bearer(token) }))
    expect(games.body.data?.map((g) => [g.id, g.status])).toEqual([[real.gameId, 'open']])
  } finally {
    await ctx.close()
  }
})

test('yarışma demosunda kartla katılan gerçek telefonun grubunda sahte cevap verilmez', async ({ browser, request }) => {
  const token = await adminToken(request)
  const quizId = await createQuiz(request, `Demo cup quiz ${uniq()}`)
  await importQuestions(request, quizId, 2)
  const competitionId = await createCompetition(request, quizId, { title: `Demo cup ${uniq()}` })
  const [mine] = await createTeams(request, competitionId, ['Real phone', 'Pretend'])

  const { ctx, page, phones, primary } = await startDemo(browser, token, `/studio/demo?competition=${competitionId}`, 2)
  const phoneCtx = await newScreen(browser, { viewport: { width: 390, height: 844 } })
  try {
    await joinWithCode(await phoneCtx.newPage(), mine?.join_code ?? '')
    await ask(primary)
    await expect(phones.getByRole('listitem').filter({ hasText: 'Pretend' })).toContainText(/Answered: [A-D]/, { timeout: 15_000 })
    // Sahte grup en geç 9 sn'de cevap verir; gerçek telefonunki o süre dolunca da boştur.
    await page.waitForTimeout(8_000)
    await expect(phones.getByRole('listitem').filter({ hasText: 'Real phone' })).toContainText('Thinking…')
    await leave(page)
    const games = await readEnvelope<unknown[]>(await request.get(`${API}/competitions/${competitionId}/games`, { headers: bearer(token) }))
    expect(games.body.data).toEqual([])
  } finally {
    await phoneCtx.close()
    await ctx.close()
  }
})
