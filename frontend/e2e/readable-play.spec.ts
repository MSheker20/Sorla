import { expect, test, type Locator } from '@playwright/test'

import {
  API,
  adminToken,
  bearer,
  createCompetition,
  createQuiz,
  createTeams,
  enterHost,
  hostAct,
  joinWithCode,
  newScreen,
  openGame,
  optionButton,
  readEnvelope,
  setupGame,
  skipToPodium,
  uniq,
} from './helpers.ts'

// Oyun anında okunurluk: yatay telefonda bütün şıklar ekranda, uzun grup adları podyumda kesilmeden.

const LONG_NAMES = [
  'Matematik Kaşifleri 7/AB',
  '8-B Bilge Baykuşlar Okul',
  'Kuyruklu Yıldızlar Takım',
  'Ormanın Kartalları 6-C/D',
  'Fen Bilimleri Kulübü 8-A',
  'Satranç Ustaları Grubu 5',
  'Kütüphane Dostları 7-C/E',
  'Robotik Atölyesi 6-A/B/C',
  'Gökyüzü Gözlemcileri 8-D',
  'Tarih Meraklıları 7-F/G1',
]

/** Görünür alanın dışına çıkan öğelerin metni; boş dizi = hepsi ekranda. */
function offscreen(items: Locator): Promise<string[]> {
  return items.evaluateAll((els) =>
    els
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return r.top < 0 || r.left < 0 || r.bottom > window.innerHeight || r.right > window.innerWidth
      })
      .map((el) => el.textContent),
  )
}

/** Metni "…" ile kesilen öğelerin metni; boş dizi = hepsi tam okunur. */
function truncated(items: Locator): Promise<string[]> {
  return items.evaluateAll((els) =>
    els.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).map((el) => el.textContent),
  )
}

for (const count of [4, 6]) {
  test(`yatay telefon: ${String(count)} şıkkın hepsi kaydırmadan görünür`, async ({ browser, request }) => {
    const quizId = await createQuiz(request, `Landscape ${uniq()}`)
    const res = await request.post(`${API}/quizzes/${quizId}/questions`, {
      headers: bearer(await adminToken(request)),
      data: {
        text: { en: 'Landscape question' },
        options: Array.from({ length: count }, (_, i) => ({ text: { en: `Choice ${String(i + 1)}` }, is_correct: i === 0 })),
      },
    })
    expect((await readEnvelope(res)).body.success).toBe(true)
    const competitionId = await createCompetition(request, quizId, { title: `Landscape ${uniq()}` })
    const teams = await createTeams(request, competitionId, LONG_NAMES.slice(0, 2))
    const game = await openGame(request, { competitionId, teamIds: teams.map((t) => t.id) })
    const ctx = await newScreen(browser, { viewport: { width: 740, height: 320 } })
    try {
      const phone = await ctx.newPage()
      await joinWithCode(phone, teams[0]?.join_code ?? '')
      await hostAct(request, game.hostToken, 'show_question')
      await hostAct(request, game.hostToken, 'start_timer')
      await expect(optionButton(phone, 'A')).toBeEnabled()
      const buttons = phone.getByRole('group', { name: 'Answer options' }).getByRole('button')
      await expect(buttons).toHaveCount(count)
      for (const size of [
        { width: 740, height: 320 },
        { width: 844, height: 390 },
      ]) {
        await phone.setViewportSize(size)
        expect(await offscreen(buttons), `${String(size.width)}×${String(size.height)}`).toEqual([])
      }
      await phone.screenshot({ path: test.info().outputPath('landscape.png') })
    } finally {
      await ctx.close()
    }
  })
}

test('podyum: 10 grubun uzun adları kesilmez, başlığa taşmaz', async ({ browser, request }) => {
  const game = await setupGame(request, { questions: 3, mode: 'teams', teams: LONG_NAMES })
  const big = await newScreen(browser, { viewport: { width: 1920, height: 1080 } })
  const phoneCtxs = await Promise.all([0, 1, 2].map(() => newScreen(browser)))
  try {
    const host = await big.newPage()
    await enterHost(host, game)
    const phones = await Promise.all(phoneCtxs.map((c) => c.newPage()))
    for (const [i, phone] of phones.entries()) await joinWithCode(phone, game.teams[i]?.join_code ?? '')
    // İlk üç grup 3, 2 ve 1 doğruyla ayrışır; kalan yedisi 4. sırada eşittir.
    for (let q = 0; q < 3; q++) {
      await hostAct(request, game.hostToken, 'show_question')
      await hostAct(request, game.hostToken, 'start_timer')
      for (const phone of phones.slice(0, 3 - q)) {
        await optionButton(phone, 'A').click()
        await expect(phone.getByText('A sent, locked')).toBeVisible()
      }
      await hostAct(request, game.hostToken, 'close')
      await hostAct(request, game.hostToken, 'reveal')
    }
    await hostAct(request, game.hostToken, 'end_stage')
    await hostAct(request, game.hostToken, 'finalize')
    const ticket = await readEnvelope<{ display_url: string }>(
      await request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} }),
    )
    const display = await big.newPage()
    await display.goto(ticket.body.data?.display_url ?? '')
    await display.getByRole('button', { name: 'Start', exact: true }).click()
    await host.bringToFront()
    await skipToPodium(host)
    await display.bringToFront()
    const podium = display.getByTestId('podium')
    await expect(podium).toBeVisible()
    await display.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished)))
    await display.screenshot({ path: test.info().outputPath('podium.png') })

    const names = display.locator('[data-testid="podium"] [lang], [data-testid="podium"] ~ ul [lang]')
    await expect(names).toHaveCount(LONG_NAMES.length)
    expect(await offscreen(names)).toEqual([])
    expect(await truncated(names)).toEqual([])
    const banner = await display.getByTestId('final-banner').boundingBox()
    const marks = await podium.getByRole('img').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
    expect(Math.min(...marks)).toBeGreaterThanOrEqual((banner?.y ?? Infinity) + (banner?.height ?? 0))
    // Basamaklar ezilmez: 1 > 2 > 3 ve rakam kutusuna sığar.
    const steps = await podium.locator('.d-slot-filled').evaluateAll((els) =>
      els.map((el) => ({ place: el.textContent, height: el.clientHeight, content: el.scrollHeight })).sort((a, b) => a.place.localeCompare(b.place)),
    )
    expect(steps.map((s) => s.place)).toEqual(['1', '2', '3'])
    expect(steps[0]?.height).toBeGreaterThan((steps[1]?.height ?? Infinity) + 16)
    expect(steps[1]?.height).toBeGreaterThan((steps[2]?.height ?? Infinity) + 16)
    expect(steps.every((s) => s.content <= s.height + 1)).toBe(true)
  } finally {
    await Promise.all([big, ...phoneCtxs].map((c) => c.close()))
  }
})
