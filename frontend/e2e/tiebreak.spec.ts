import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import {
  API,
  adminToken,
  bearer,
  control,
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
} from './helpers.ts'

// PC §4.3 start_tiebreak, §4.7: kesmede eşitlik → host turu başlatır; yalnız eşit gruplar cevaplar, diğerleri izler.
test('eşitlik turu: host başlatır, eşit grup cevaplar, diğeri izler, eşitlik çözülür', async ({ browser, request }) => {
  const title = `E2E tie ${uniq()}`
  const quizId = await createQuiz(request, title)
  await importQuestions(request, quizId, 2)
  const poolId = await createQuiz(request, `${title} pool`)
  await importQuestions(request, poolId, 2)
  const competitionId = await createCompetition(request, quizId, { title, stages: [{ question_count: 1, advance_count: 2 }, { question_count: 1 }] })
  const patch = await request.patch(`${API}/competitions/${competitionId}`, {
    headers: bearer(await adminToken(request)),
    data: { tiebreak_quiz_id: poolId },
  })
  expect(patch.status()).toBe(200)
  const teams = await createTeams(request, competitionId, ['Lead', 'Tie One', 'Tie Two'])
  const game = await openGame(request, { competitionId, teamIds: teams.map((t) => t.id) })

  const ctxs: BrowserContext[] = []
  const screen = async (): Promise<Page> => {
    const c = await newScreen(browser)
    ctxs.push(c)
    return c.newPage()
  }
  try {
    const lead = await screen()
    const tied = await screen()
    await joinWithCode(lead, teams[0]?.join_code ?? '')
    await joinWithCode(tied, teams[1]?.join_code ?? '')
    const host = await screen()
    await enterHost(host, game)
    const ticket = await request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} })
    const display = await screen()
    await display.goto(((await ticket.json()) as { data: { display_url: string } }).data.display_url)

    // Lead doğru, Tie One yanlış, Tie Two cevapsız → 2. sırada 0–0 eşitlik, 1 slot.
    await hostAct(request, game.hostToken, 'show_question')
    await hostAct(request, game.hostToken, 'start_timer')
    await optionButton(lead, 'A').click()
    await optionButton(tied, 'B').click()
    await hostAct(request, game.hostToken, 'reveal')
    await hostAct(request, game.hostToken, 'end_stage')

    await expect(host.getByTestId('tiebreak-note')).toHaveText('2 tiebreak questions left. Start a round or pick manually.')
    await expect(tied.getByText('There is a tie. The host may start a tiebreak round.')).toBeVisible()
    await control(host, 'Start tiebreak round')

    await expect(host.getByTestId('tiebreak-badge')).toBeVisible()
    await expect(lead.getByText('Tiebreak round 1: you are watching this round')).toBeVisible()
    await expect(optionButton(lead, 'A')).toHaveCount(0)
    await expect(tied.getByText(/Tiebreak round 1/)).toBeVisible()
    await expect(display.getByText('Tiebreak round 1')).toBeVisible()

    await hostAct(request, game.hostToken, 'start_timer')
    await optionButton(tied, 'A').click()
    // Yanıt şeridi yalnız eşit grupları sayar.
    await expect(display.getByText('1 / 2 answered')).toBeVisible()
    await hostAct(request, game.hostToken, 'reveal')
    // Tur sorusundan yalnız sonuçlara dönülür (show_question/scoreboard yok).
    await expect(host.getByRole('button', { name: 'End stage', exact: true })).toBeVisible()
    await expect(host.getByRole('button', { name: 'Show scoreboard', exact: true })).toHaveCount(0)
    await control(host, 'End stage')

    // Eşitlik çözüldü: panel kalkar, eşitlik puanı sütunu görünür, yeniden açma yok.
    await expect(host.getByRole('button', { name: 'Finalize stage', exact: true })).toBeVisible()
    await expect(host.getByTestId('tiebreak-note')).toHaveCount(0)
    await expect(host.getByText('Tiebreak 10')).toBeVisible()
    await expect(host.getByRole('button', { name: 'Reopen stage', exact: true })).toHaveCount(0)
  } finally {
    for (const c of ctxs) await c.close()
  }
})
