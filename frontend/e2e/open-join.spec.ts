import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import { API, control, enterHost, holdReveal, hostAct, joinWithPin, newScreen, optionButton, readEnvelope, setupGame, showQuestion, skipToPodium } from './helpers.ts'

// ROADMAP Faz 4.5 kabul: açık giriş + "Ekranı aç" (bilet, sessionStorage'da host token'ı yok) + tek etapta bitiş.

test('açık giriş: ekranı aç, PIN ile katılım, ad çakışması, grup çıkarma, bitişte PIN geçersiz', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 2, mode: 'open' })
  const pin = game.pin ?? ''
  expect(pin).toMatch(/^\d{6}$/)

  const ctxs: BrowserContext[] = []
  const screen = async (): Promise<{ ctx: BrowserContext; page: Page }> => {
    const ctx = await newScreen(browser)
    ctxs.push(ctx)
    return { ctx, page: await ctx.newPage() }
  }
  try {
    const { ctx: hostCtx, page: host } = await screen()
    await enterHost(host, game)
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    await expect(host.getByTestId('game-pin')).toHaveText(pin)

    // "Ekranı aç": ikinci pencere biletle açılır, host token'ı taşımaz.
    await host.getByRole('button', { name: 'Open display' }).click()
    const [display] = await Promise.all([hostCtx.waitForEvent('page'), host.getByRole('button', { name: 'Open on this computer' }).click()])
    await expect(display.getByTestId('game-pin')).toHaveText(pin)
    await expect(display.getByRole('img', { name: 'QR code for the join page' })).toBeVisible()
    const stored = await display.evaluate(() => ({
      host: sessionStorage.getItem('sorla.session.host'),
      admin: sessionStorage.getItem('sorla.session.admin'),
      display: sessionStorage.getItem('sorla.session.display'),
    }))
    expect(stored.host).toBeNull()
    expect(stored.admin).toBeNull()
    expect(stored.display).not.toBeNull()

    // İki grup PIN ve adla girer; aynı ad ikinci kez reddedilir.
    const { page: p1 } = await screen()
    await joinWithPin(p1, pin, 'Alpha Team')
    await expect(p1.getByText('Waiting for a question')).toBeVisible()
    const { page: dup } = await screen()
    await joinWithPin(dup, pin, 'Alpha Team')
    await expect(dup.getByRole('alert')).toContainText('That team name is taken.')
    const { page: p2 } = await screen()
    await joinWithPin(p2, pin, 'Beta Team')
    await expect(p2.getByText('Waiting for a question')).toBeVisible()
    const { page: p3 } = await screen()
    await joinWithPin(p3, pin, 'Gamma Team')
    await expect(p3.getByText('Waiting for a question')).toBeVisible()

    // Host'a "display bağlı" bilgisi bir sonraki durum güncellemesinde (grup katılımı) düşer.
    await expect(host.getByTestId('display-chip')).toContainText('Display connected')

    // Host lobide bir grubu çıkarır; display'in yuvası ve host listesi güncellenir.
    const gamma = host.getByRole('listitem').filter({ hasText: 'Gamma Team' })
    await expect(gamma).toBeVisible()
    await gamma.getByRole('button', { name: 'Gamma Team' }).click()
    await host.getByRole('button', { name: 'Remove team', exact: true }).click()
    await host.getByRole('button', { name: 'Yes, remove' }).click()
    await expect(host.getByRole('listitem').filter({ hasText: 'Gamma Team' })).toHaveCount(0)
    await expect(display.getByText('2 / 2 teams connected')).toBeVisible()

    // Tek etap: bir soru oynanır, "Oyunu bitir" ve tek onayla biter.
    await showQuestion(host)
    await control(host, 'Start timer')
    await optionButton(p1, 'A').click()
    await expect(p1.getByText('Your answer is received and locked')).toBeVisible()
    await optionButton(p2, 'B').click()
    await expect(p2.getByText('Your answer is received and locked')).toBeVisible()
    await control(host, 'Lock answers')
    await holdReveal(host)
    await expect(p1.getByText('+10 pts')).toBeVisible()
    // Bir soru daha var: bitirme menüdedir, onay sorulmamış soruyu söyler; "etap" geçmez.
    await control(host, 'More actions')
    await host.getByRole('menuitem', { name: 'Finish game' }).click()
    await expect(host.getByRole('dialog')).toContainText('The remaining questions will not be played.')
    await expect(host.getByText(/stage/i)).toHaveCount(0)
    await expect(p1.getByText(/stage/i)).toHaveCount(0)
    await host.getByRole('dialog').getByRole('button', { name: 'Finish', exact: true }).click()
    await expect(p1.getByRole('main').getByText('Look at the screen')).toBeVisible()
    await skipToPodium(host)
    await expect(p1.getByTestId('won')).toBeVisible()
    await expect(p2.getByText('Competition complete')).toBeVisible()

    // Oyun bitti: PIN geçersiz (API ve katılım ekranı).
    const res = await readEnvelope(await request.post(`${API}/play/pin`, { data: { pin } }))
    expect(res.status).toBe(404)
    expect(res.body.error).toBe('invalid_pin')
    const { page: late } = await screen()
    await late.goto(`/play#p=${pin}`)
    await expect(late.getByRole('alert')).toContainText('No open game has this PIN.')
  } finally {
    await Promise.all(ctxs.map((c) => c.close()))
  }
})

test('açık giriş: sekmesi kapanan telefon grubuna döner, çıkan yalnız yeni adla girer', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 2, mode: 'open' })
  const pin = game.pin ?? ''
  const ctx = await newScreen(browser)
  try {
    const first = await ctx.newPage()
    await joinWithPin(first, pin, 'Alpha Team')
    await expect(first.getByText('Waiting for a question')).toBeVisible()
    await first.close()

    // Aynı telefon QR'ı yeniden okutur: ad sorulmaz.
    const phone = await ctx.newPage()
    await phone.goto(`/play#p=${pin}`)
    await expect(phone.getByText('Alpha Team')).toBeVisible()

    await hostAct(request, game.hostToken, 'show_question')
    await hostAct(request, game.hostToken, 'start_timer')
    await optionButton(phone, 'A').click()
    await expect(phone.getByText('Your answer is received and locked')).toBeVisible()

    await phone.getByRole('button', { name: 'Leave game' }).click()
    await phone.getByRole('button', { name: 'Leave', exact: true }).click()
    const name = phone.getByRole('textbox', { name: 'Team name' })
    await name.fill('Alpha Team')
    await name.press('Enter')
    await expect(phone.getByRole('alert')).toContainText('That team name is taken.')
    await name.fill('Omega Team')
    await name.press('Enter')
    await expect(phone.getByText('Omega Team')).toBeVisible()
    await expect(phone.getByRole('group', { name: 'Answer options' })).toBeVisible()
  } finally {
    await ctx.close()
  }
})

test('açık giriş: başka telefon host onayıyla gruba döner; host oyunu sonuçlarla bitirir', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 2, mode: 'open' })
  const pin = game.pin ?? ''
  const ctxs = await Promise.all([newScreen(browser), newScreen(browser), newScreen(browser)])
  try {
    const [host, old, fresh] = (await Promise.all(ctxs.map((c) => c.newPage()))) as [Page, Page, Page]
    await enterHost(host, game)
    await joinWithPin(old, pin, 'Alpha Team')
    await expect(old.getByText('Waiting for a question')).toBeVisible()
    await showQuestion(host)
    await control(host, 'Start timer')
    await optionButton(old, 'A').click()
    await expect(old.getByText('Your answer is received and locked')).toBeVisible()

    // Yeni telefon aynı adı yazar; host onaylayana kadar giremez, sonra grubun durumunu görür ve eski telefon düşer.
    await joinWithPin(fresh, pin, 'Alpha Team')
    await fresh.getByRole('button', { name: 'This is my team, I changed phones' }).click()
    await expect(fresh.getByText('Waiting for the host to approve')).toBeVisible()
    await host.getByRole('button', { name: /^Approve/ }).click()
    await expect(fresh.getByText('Your answer is received and locked')).toBeVisible()
    await expect(old.getByText('Your answer is received and locked')).toBeHidden()

    await control(host, 'Lock answers')
    await holdReveal(host)
    await host.getByRole('button', { name: 'Fix and settings' }).click()
    await host.getByRole('button', { name: 'End game' }).click()
    await host.getByRole('button', { name: /^Show the results/ }).click()
    // Oyunu bitirmek büyük finali atlar: doğrudan podyum.
    await expect(fresh.getByTestId('won')).toBeVisible()
  } finally {
    await Promise.all(ctxs.map((c) => c.close()))
  }
})
