import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import {
  API,
  bearer,
  collectSse,
  hostAct,
  hostState,
  joinWithPin,
  newScreen,
  optionButton,
  readEnvelope,
  recordResponses,
  sessionToken,
  setupGame,
} from './helpers.ts'

// L9 (ROADMAP Faz 4.5): play ekranının DOM'unda ve /api/v1/play/* yanıtlarında soru ya da şık metni yoktur;
// doğru cevap reveal öncesi play'e gitmez. Metin belirteçleri helpers.ts'te: "Quokka" (soru), "Walrus" (şık).

const FORBIDDEN = /quokka|walrus/i

async function expectClean(play: Page, rec: { bodies: () => string[] }, where: string): Promise<void> {
  expect(await play.content(), `${where}: DOM`).not.toMatch(FORBIDDEN)
  expect(await play.locator('body').innerText(), `${where}: görünen metin`).not.toMatch(FORBIDDEN)
  for (const b of rec.bodies()) expect(b, `${where}: yanıt gövdesi`).not.toMatch(FORBIDDEN)
}

test('L9: play DOM ve yanıtları soru/şık metni taşımaz; display taşır', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 2, mode: 'open' })
  const ctxs: BrowserContext[] = []
  const screen = async (): Promise<Page> => {
    const c = await newScreen(browser)
    ctxs.push(c)
    return c.newPage()
  }
  try {
    const p1 = await screen()
    const p2 = await screen()
    const rec = recordResponses(p1, ['/api/v1/play/'])
    await joinWithPin(p1, game.pin ?? '', 'Leak One')
    await joinWithPin(p2, game.pin ?? '', 'Leak Two')
    await expect(p1.getByText('Waiting for a question')).toBeVisible()
    await expect(p2.getByText('Waiting for a question')).toBeVisible()
    const sse = collectSse('/play/events', await sessionToken(p1, 'play'))

    const ticket = await readEnvelope<{ display_url: string }>(
      await request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} }),
    )
    const display = await screen()
    await display.goto(ticket.body.data?.display_url ?? '')
    await expect(display.getByTestId('game-pin')).toBeVisible()

    // Durum başına: play temiz, display metni gösterir (kontrol boş geçmesin).
    await hostAct(request, game.hostToken, 'show_question')
    await expect(display.getByRole('heading', { name: /Quokka riddle 1/ })).toBeVisible()
    await expect(optionButton(p1, 'A')).toBeVisible()
    await expectClean(p1, rec, 'question_shown')

    await hostAct(request, game.hostToken, 'start_timer')
    await expect(optionButton(p1, 'A')).toBeEnabled()
    await optionButton(p1, 'A').click()
    await expect(p1.getByText('Your answer is received and locked')).toBeVisible()
    await expectClean(p1, rec, 'answering')

    await hostAct(request, game.hostToken, 'close')
    await expect(p1.getByText('Your answer is received and locked')).toBeVisible()
    // Reveal öncesi: doğru cevap alanı ne play yanıtında ne SSE'de (şık kimlikleri doğal olarak vardır;
    // sızıntı, doğru şıkkın işaretlenmesidir). Host ucu doğru şıkkı bilir: kontrol anlamlı olsun.
    const correctId = (await hostState(request, game.hostToken)).question?.correct_option_id ?? ''
    expect(correctId).toMatch(/^[0-9a-f-]{36}$/)
    await expectClean(p1, rec, 'locked')
    expect(rec.bodies().length).toBeGreaterThan(0)
    for (const b of rec.bodies()) {
      expect(b).not.toMatch(/correct/i)
    }
    expect(sse.text()).not.toMatch(/correct/i)
    expect(sse.text()).not.toMatch(FORBIDDEN)

    await hostAct(request, game.hostToken, 'reveal')
    await expect(p1.getByText('+10 pts')).toBeVisible()
    // Reveal sonrası play yalnız harf/sonuç gösterir; metin yine yok.
    await expectClean(p1, rec, 'revealed')
    sse.stop()
  } finally {
    await Promise.all(ctxs.map((c) => c.close()))
  }
})
