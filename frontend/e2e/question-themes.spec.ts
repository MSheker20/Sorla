import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

import { API, adminToken, bearer, createQuiz, hostAct, importQuestions, joinWithPin, newScreen, openGame, optionButton, readEnvelope, recordResponses, uniq } from './helpers.ts'

// Soru bazında tema (PC §3.8): stüdyoda seçilir; ekran ve telefon soruyla birlikte, araya başka tema girmeden değişir.

/** `<html data-style>` değerlerini sırayla toplar: iki soru arasında `stamp` görünürse titreme vardır. */
async function watchStyle(page: Page): Promise<() => Promise<(string | null)[]>> {
  await page.evaluate(() => {
    const seen: (string | null)[] = [document.documentElement.getAttribute('data-style')]
    new MutationObserver(() => {
      const now = document.documentElement.getAttribute('data-style')
      if (now !== seen.at(-1)) seen.push(now)
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-style'] })
    Object.assign(window, { styleLog: seen })
  })
  return () => page.evaluate(() => (window as unknown as { styleLog: (string | null)[] }).styleLog)
}

test('sorunun teması ekran ve telefonda soruyla değişir; arada Sorla görünmez, cevap sızmaz', async ({ browser, request }, info) => {
  const headers = bearer(await adminToken(request))
  const themes = (await readEnvelope<{ id: string; style: string; system: boolean }[]>(await request.get(`${API}/themes`, { headers }))).body.data ?? []
  const idOf = (style: string): string => themes.find((t) => t.system && t.style === style)?.id ?? ''
  const quizId = await createQuiz(request, `Soru teması ${uniq()}`)
  await importQuestions(request, quizId, 3)
  expect((await request.patch(`${API}/quizzes/${quizId}`, { headers, data: { theme_id: idOf('chalk') } })).ok()).toBe(true)
  const questions = (await readEnvelope<{ id: string }[]>(await request.get(`${API}/quizzes/${quizId}/questions`, { headers }))).body.data ?? []
  // 1. soru quiz teması, 2. uzay, 3. arcade.
  for (const [i, style] of [[1, 'space'], [2, 'arcade']] as const) {
    const res = await request.patch(`${API}/quizzes/${quizId}/questions`, { headers, data: { items: [{ id: questions[i]?.id, theme_id: idOf(style) }] } })
    expect(res.ok()).toBe(true)
  }

  const game = await openGame(request, { quizId })
  const wide = await newScreen(browser, { viewport: { width: 1920, height: 1080 } })
  const narrow = await newScreen(browser, { viewport: { width: 375, height: 812 } })
  try {
    const display = await wide.newPage()
    const phone = await narrow.newPage()
    const rec = recordResponses(phone, ['/api/v1/play/'])
    const screens = [display, phone]
    await joinWithPin(phone, game.pin ?? '', 'Theme One')
    const ticket = await readEnvelope<{ display_url: string }>(await request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} }))
    await display.goto(ticket.body.data?.display_url ?? '')
    await expect(display.getByTestId('game-pin')).toBeVisible()
    await expect(display.locator('html')).toHaveAttribute('data-style', 'chalk')
    // Telefon oyun başlayana dek uygulama görünümündedir.
    await expect(phone.locator('html')).not.toHaveAttribute('data-style')
    const logs = await Promise.all(screens.map(watchStyle))

    // Stil tören ortasında değişince geçiş animasyonları baştan başlamaz (perde ikinci kez kapanmaz).
    await display.evaluate(() => {
      const times: number[] = []
      Object.assign(window, { introTimes: times })
      new MutationObserver(() => {
        requestAnimationFrame(() => {
          for (const a of document.querySelector('[data-testid="question-intro"]')?.getAnimations({ subtree: true }) ?? []) times.push(Number(a.currentTime))
        })
      }).observe(document.documentElement, { attributeFilter: ['data-style'] })
    })

    for (const style of ['chalk', 'space', 'arcade']) {
      await hostAct(request, game.hostToken, 'show_question')
      await expect(display.locator('[data-option-id]')).toHaveCount(4)
      await expect(optionButton(phone, 'A')).toBeVisible()
      for (const page of screens) await expect(page.locator('html')).toHaveAttribute('data-style', style)
      await info.attach(`soru-${style}`, { body: await display.screenshot(), contentType: 'image/png' })
      await hostAct(request, game.hostToken, 'start_timer')
      await hostAct(request, game.hostToken, 'close')
      await hostAct(request, game.hostToken, 'reveal')
      await expect(display.locator('[data-verdict="correct"]')).toHaveCount(1)
      // Puan tablosu sorunun temasında kalır.
      await hostAct(request, game.hostToken, 'show_scoreboard')
      await expect(display.locator('[data-option-id]')).toHaveCount(0)
      for (const page of screens) await expect(page.locator('html')).toHaveAttribute('data-style', style)
    }
    // Cevap açılmadan önceki yanıtlar; açılan sorunun yanıtı doğru şıkkı zaten taşır.
    const closed = rec.bodies().filter((b) => /"status":"(question_shown|answering|locked)"/.test(b))
    expect(closed.length).toBeGreaterThanOrEqual(3)
    for (const b of closed) expect(b).not.toMatch(/correct/i)
    for (const b of rec.bodies()) expect(b).not.toMatch(/quokka|walrus/i)
    const introTimes = await display.evaluate(() => (window as unknown as { introTimes: number[] }).introTimes)
    expect(introTimes.length).toBeGreaterThan(0)
    expect(Math.min(...introTimes), 'tören kaldığı yerden sürer').toBeGreaterThan(600)
    expect(await logs[0]?.()).toEqual(['chalk', 'space', 'arcade'])
    expect(await logs[1]?.()).toEqual([null, 'chalk', 'space', 'arcade'])
  } finally {
    await Promise.all([wide.close(), narrow.close()])
  }
})

for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
  test(`editörde soru teması seçilir ve aralığa uygulanır (${String(viewport.width)} px)`, async ({ browser, request }, info) => {
    const token = await adminToken(request)
    const quizId = await createQuiz(request, `Tema seçimi ${uniq()}`)
    await importQuestions(request, quizId, 5)
    const ctx = await newScreen(browser, { viewport })
    try {
      const page = await ctx.newPage()
      await page.goto('/')
      await page.evaluate((t) => {
        sessionStorage.setItem('sorla.session.admin', JSON.stringify({ token: t, gameId: null }))
      }, token)
      await page.goto(`/studio/quizzes/${quizId}`)
      await page.getByRole('button', { name: 'Theme', exact: true }).click()
      const field = page.getByRole('region', { name: 'Theme for this question' })
      await field.getByRole('button', { name: /Space$/ }).click()
      await expect(field.getByRole('button', { name: 'Back to the quiz theme' })).toBeVisible()
      await page.getByLabel('Last question').fill('3')
      await page.getByRole('button', { name: 'Apply', exact: true }).click()
      await expect(page.getByText('Theme applied to 3 questions.')).toBeVisible()
      await expect(page.getByRole('list', { name: 'Questions' }).getByText('Space', { exact: true })).toHaveCount(3)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'yatay taşma').toBe(true)
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
      await info.attach('editor', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
    } finally {
      await ctx.close()
    }
  })
}
