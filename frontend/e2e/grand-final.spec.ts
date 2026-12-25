import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import {
  API,
  adminToken,
  bearer,
  createCompetition,
  createQuiz,
  createTeams,
  enterHost,
  hostAct,
  importQuestions,
  joinWithCode,
  newScreen,
  openGame,
  optionButton,
  uniq,
  type OpenedGame,
  type TeamInfo,
} from './helpers.ts'

interface Room {
  host: Page
  display: Page
  phones: Page[]
}

async function openRoom(screen: () => Promise<Page>, game: OpenedGame, teams: TeamInfo[]): Promise<Room> {
  const phones: Page[] = []
  for (const team of teams) {
    const phone = await screen()
    await joinWithCode(phone, team.join_code)
    phones.push(phone)
  }
  const host = await screen()
  await enterHost(host, game)
  const ticket = await host.request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} })
  const display = await screen()
  await display.goto(((await ticket.json()) as { data: { display_url: string } }).data.display_url)
  await display.getByRole('button', { name: 'Start', exact: true }).click()
  return { host, display, phones }
}

async function expectAccessible(page: Page): Promise<void> {
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)))
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
}

// Büyük final: 4 soruluk oyunda son soru kapalı; perde → yarış → 3. → 2. → 1. → podyum, hepsi Boşluk tuşuyla.
test('büyük final: puanlar kapanır, perde iner, sıralar Boşluk ile açılır', async ({ browser, request }) => {
  const quizId = await createQuiz(request, `E2E final ${uniq()}`)
  await importQuestions(request, quizId, 4)
  const competitionId = await createCompetition(request, quizId, { title: `E2E final ${uniq()}` })
  const teams = await createTeams(request, competitionId, ['Alpha', 'Beta', 'Gamma'])
  const game = await openGame(request, { competitionId, teamIds: teams.map((t) => t.id) })
  const ctxs: BrowserContext[] = []
  const screen = async (): Promise<Page> => {
    const c = await newScreen(browser, { viewport: { width: 1920, height: 1080 } })
    ctxs.push(c)
    return c.newPage()
  }
  try {
    const { host, display, phones } = await openRoom(screen, game, teams)
    // Alpha hepsini, Beta ilk ikisini, Gamma yalnız ilkini bilir: 40 / 20 / 10.
    for (const [q, letters] of ['AAA', 'AAB', 'ABB', 'ABB'].entries()) {
      await hostAct(request, game.hostToken, 'show_question')
      await hostAct(request, game.hostToken, 'start_timer')
      for (const [i, phone] of phones.entries()) await optionButton(phone, letters[i] ?? '').click()
      await hostAct(request, game.hostToken, 'reveal')
      if (q < 3) {
        await expect((phones[0] as Page).getByText('+10 pts')).toBeVisible()
        await hostAct(request, game.hostToken, 'show_scoreboard')
        await expect(display.getByTestId('scores-closed')).toHaveCount(0)
      }
    }
    // Son soru: doğru bilen görünür, puan görünmez.
    const [alpha, beta] = phones as [Page, Page]
    await expect(alpha.getByText('Scores are closed', { exact: true })).toBeVisible()
    await expect(alpha.getByText('+10 pts')).toHaveCount(0)
    await hostAct(request, game.hostToken, 'show_scoreboard')
    await expect(display.getByTestId('scores-closed')).toBeVisible()
    await expectAccessible(display)
    await hostAct(request, game.hostToken, 'end_stage')
    await expect(host.getByRole('heading', { name: 'Stage results' })).toBeVisible()
    await expect(display.getByTestId('scores-closed')).toBeVisible()
    await hostAct(request, game.hostToken, 'finalize')

    await expect(display.getByTestId('curtain')).toBeVisible()
    await expect(alpha.getByRole('main').getByText('Look at the screen')).toBeVisible()
    await expect(host.getByRole('button', { name: 'Start the score race' })).toBeVisible()
    await host.keyboard.press('Space')

    // Yarış yenilemede kaldığı kareden sürer, azaltılmış harekette son karede durur.
    const race = display.getByTestId('race')
    await expect(race).toHaveAttribute('data-frame', '2', { timeout: 20_000 })
    await display.reload()
    await expect(race).toBeVisible()
    expect(Number(await race.getAttribute('data-frame'))).toBeGreaterThanOrEqual(2)
    await display.emulateMedia({ reducedMotion: 'reduce' })
    await expect(race).toHaveAttribute('data-frame', '3')
    await expect(race).toContainText('Scores are closed')
    await expect(race.getByRole('listitem').first()).toContainText('Alpha')
    await expectAccessible(display)

    for (const [button, place, name] of [['Reveal 3rd place', '3', 'Gamma'], ['Reveal 2nd place', '2', 'Beta']] as const) {
      await expect(host.getByRole('button', { name: button })).toBeEnabled()
      await host.keyboard.press('Space')
      await expect(display.getByTestId('place')).toHaveAttribute('data-place', place)
      await expect(display.getByTestId('place')).toContainText(name)
      await expect(display.getByText('Alpha')).toHaveCount(0)
      await expect(alpha.getByRole('main').getByText('Look at the screen')).toBeVisible()
    }
    await expectAccessible(display)
    await expect(host.getByRole('button', { name: 'Reveal the winner' })).toBeEnabled()
    await host.keyboard.press('Space')
    await expect(display.getByTestId('winner')).toContainText('Alpha')
    await expect(alpha.getByTestId('won')).toBeVisible()
    await expect(beta.getByText('Competition complete')).toBeVisible()
    await expectAccessible(display)
    await expectAccessible(alpha)

    await expect(host.getByRole('button', { name: 'Show the podium' })).toBeEnabled()
    await host.keyboard.press('Space')
    await expect(display.getByTestId('podium')).toBeVisible()
    await expect(host.getByRole('button', { name: 'Show summary', exact: true })).toBeVisible()
  } finally {
    for (const c of ctxs) await c.close()
  }
})

// TIEBREAK.md: birincilik eşitliğini host çözer; tur başlayana kadar salon eşitliği bilmez.
test('birincilik eşitliği: tur oynanır, eşitlik sürerse ortak birincilik seçilir', async ({ browser, request }) => {
  const title = `E2E shared ${uniq()}`
  const quizId = await createQuiz(request, title)
  await importQuestions(request, quizId, 1)
  const poolId = await createQuiz(request, `${title} pool`)
  await importQuestions(request, poolId, 1)
  const competitionId = await createCompetition(request, quizId, { title })
  const patch = await request.patch(`${API}/competitions/${competitionId}`, {
    headers: bearer(await adminToken(request)),
    data: { tiebreak_quiz_id: poolId },
  })
  expect(patch.status()).toBe(200)
  const teams = await createTeams(request, competitionId, ['Alpha', 'Beta', 'Gamma'])
  const game = await openGame(request, { competitionId, teamIds: teams.map((t) => t.id) })
  const ctxs: BrowserContext[] = []
  const screen = async (): Promise<Page> => {
    const c = await newScreen(browser)
    ctxs.push(c)
    return c.newPage()
  }
  try {
    const { host, display, phones } = await openRoom(screen, game, teams)
    const [alpha, beta, gamma] = phones as [Page, Page, Page]
    await hostAct(request, game.hostToken, 'show_question')
    await hostAct(request, game.hostToken, 'start_timer')
    await optionButton(alpha, 'A').click()
    await optionButton(beta, 'A').click()
    await optionButton(gamma, 'B').click()
    await hostAct(request, game.hostToken, 'reveal')
    await hostAct(request, game.hostToken, 'end_stage')

    await expect(host.getByTestId('tiebreak-note')).toHaveText('1 tiebreak question left. Start a round or choose first place here.')
    await expect(display.getByTestId('scores-closed')).toBeVisible()
    await expect(display.getByText(/tie/i)).toHaveCount(0)
    await expect(alpha.getByText(/tie/i)).toHaveCount(0)

    await host.getByRole('button', { name: 'Start tiebreak round', exact: true }).click()
    await expect(display.getByText('Tiebreak round 1 for first place')).toBeVisible()
    await expect(display.getByTestId('tie-teams')).toContainText('Alpha')
    await expect(display.getByTestId('tie-teams')).not.toContainText('Gamma')
    await expect(gamma.getByText('Tiebreak round 1 for first place: you are watching this round')).toBeVisible()
    await hostAct(request, game.hostToken, 'start_timer')
    await optionButton(alpha, 'A').click()
    await optionButton(beta, 'A').click()
    await hostAct(request, game.hostToken, 'reveal')
    await hostAct(request, game.hostToken, 'end_stage')

    await expect(host.getByTestId('tiebreak-note')).toHaveText('There are no tiebreak questions. Choose first place here.')
    await expect(display.getByTestId('scores-closed')).toBeVisible()
    await expect(host.getByRole('button', { name: 'Finalize stage', exact: true })).toBeDisabled()
    await host.getByRole('radio', { name: 'Shared first place' }).check()
    await host.getByRole('button', { name: 'Finalize stage', exact: true }).click()
    await host.getByRole('button', { name: 'Finalize', exact: true }).click()

    // Tek puanlı soru: yarış yok; ortak birincilikte ikinci sıra da yok.
    await expect(display.getByTestId('curtain')).toBeVisible()
    await host.getByRole('button', { name: 'Reveal 3rd place' }).click()
    await expect(display.getByTestId('place')).toContainText('Gamma')
    await host.getByRole('button', { name: 'Reveal the winner' }).click()
    await expect(display.getByTestId('winner')).toContainText('Shared first place')
    await expect(alpha.getByTestId('won')).toBeVisible()
    await expect(beta.getByTestId('won')).toBeVisible()
    await expect(gamma.getByTestId('won')).toHaveCount(0)
  } finally {
    for (const c of ctxs) await c.close()
  }
})
