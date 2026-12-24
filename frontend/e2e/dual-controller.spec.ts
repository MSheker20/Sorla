import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import { API, bearer, enterHost, joinWithPin, newScreen, questionText, readEnvelope, sessionToken, setupGame } from './helpers.ts'

// ROADMAP Faz 4.5 kabul: çift kumanda, tek kullanımlık eşleştirme/display biletleri, cihaz çıkarma.

test('bilgisayar + telefon: çakışan eylem, tek kullanımlık biletler, cihaz çıkarma', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 2, mode: 'open' })
  const ctxs: BrowserContext[] = []
  const screen = async (opts: { viewport?: { width: number; height: number } } = {}): Promise<{ ctx: BrowserContext; page: Page }> => {
    const ctx = await newScreen(browser, opts)
    ctxs.push(ctx)
    return { ctx, page: await ctx.newPage() }
  }
  try {
    const { page: desktop } = await screen()
    await enterHost(desktop, game)
    await expect(desktop.getByRole('heading', { name: 'Lobby' })).toBeVisible()

    // Oturum için en az iki grup gerekir.
    for (const name of ['Team One', 'Team Two']) {
      const { page } = await screen()
      await joinWithPin(page, game.pin ?? '', name)
      await expect(page.getByText('Waiting for a question')).toBeVisible()
    }

    // Eşleştirme: diyalogdaki bilet (QR'ın taşıdığı adres) telefon bağlamında açılır.
    const [ticketRes] = await Promise.all([
      desktop.waitForResponse((r) => r.url().endsWith('/host/pairing-tickets') && r.request().method() === 'POST'),
      desktop.getByRole('button', { name: /Connect phone/ }).click(),
    ])
    const pairUrl = ((await ticketRes.json()) as { data: { pair_url: string } }).data.pair_url
    expect(pairUrl).toContain('/host/pair#t=')
    await expect(desktop.getByRole('img', { name: 'Phone pairing QR code' })).toBeVisible()

    const { page: phone } = await screen({ viewport: { width: 390, height: 844 } })
    await phone.goto(pairUrl)
    await expect(phone.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    await expect(desktop.getByText('Phone connected.')).toBeVisible()
    await desktop.keyboard.press('m')
    await expect(desktop.getByRole('button', { name: 'Other controllers: 1' })).toBeVisible()

    // Aynı eylem iki cihazdan: telefonun isteği, bilgisayarınki bitene dek bekletilir.
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    await phone.route('**/api/v1/host/game/*/actions/*', async (route) => {
      await gate
      await route.continue()
    })
    await phone.getByRole('button', { name: 'Show first question', exact: true }).click()
    await desktop.getByRole('button', { name: 'Show first question', exact: true }).click()
    await expect(desktop.getByRole('heading', { name: 'Question on screen' })).toBeVisible()
    release()
    await expect(phone.getByText(/Already done/)).toBeVisible()
    await expect(phone.getByRole('alert')).toHaveCount(0)
    await expect(phone.getByRole('heading', { name: 'Question on screen' })).toBeVisible()
    await phone.unroute('**/api/v1/host/game/*/actions/*')

    // Eşleştirme bileti tek kullanımlık: aynı adres üçüncü cihazda geçersiz.
    const { page: third } = await screen()
    await third.goto(pairUrl)
    await expect(third.getByRole('heading', { name: 'The pairing link is invalid, already used or expired' })).toBeVisible()

    // Display bileti tek kullanımlık: ikinci kullanım "oturum yok" gösterir.
    const hostToken = await sessionToken(desktop, 'host')
    const ticket = await readEnvelope<{ display_url: string }>(
      await request.post(`${API}/host/display-tickets`, { headers: bearer(hostToken), data: {} }),
    )
    const displayUrl = ticket.body.data?.display_url ?? ''
    expect(displayUrl).toContain('/display#t=')
    const { page: d1 } = await screen()
    await d1.goto(displayUrl)
    await expect(d1.getByRole('heading', { name: questionText(1) })).toBeVisible()
    const { page: d2 } = await screen()
    await d2.goto(displayUrl)
    await expect(d2.getByRole('heading', { name: 'No session found for this screen' })).toBeVisible()

    // Bilgisayar telefonu çıkarır; telefon yetkisini kaybeder.
    await desktop.keyboard.press('m')
    await desktop.getByRole('button', { name: 'Other controllers: 1' }).click()
    // Kumandalar ve ekranlar ayrı yüklenir; yalnız kumandalar bölümünden çıkarılır.
    const dialog = desktop.getByRole('dialog').getByRole('region', { name: 'Controllers' })
    await dialog.getByRole('button', { name: 'Remove' }).click()
    await dialog.getByRole('button', { name: 'Yes, remove' }).click()
    await expect(phone.getByRole('heading', { name: 'This device has no control access' })).toBeVisible()
    await expect(desktop.getByRole('heading', { name: 'Question on screen' })).toBeVisible()
  } finally {
    await Promise.all(ctxs.map((c) => c.close()))
  }
})
