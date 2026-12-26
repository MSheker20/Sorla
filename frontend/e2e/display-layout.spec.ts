import { expect, test, type Page } from '@playwright/test'

import { API, adminToken, bearer, createCompetition, createQuiz, createTeams, hostAct, newScreen, openGame, png, readEnvelope, setupGame, stageLayout, uniq, uploadImage } from './helpers.ts'

// ROADMAP Faz 4.5 kabul: display düzeni 1080p ve 4K'da aynı oranda; dikey, yatay ve çok küçük görsel taşmaz.

const SIZES = [
  { name: '1080p', width: 1920, height: 1080 },
  { name: '4K', width: 3840, height: 2160 },
] as const

const IMAGES = [
  { name: 'portrait.png', w: 300, h: 900 },
  { name: 'landscape.png', w: 1600, h: 300 },
  { name: 'tiny.png', w: 16, h: 16 },
] as const

async function box(page: Page, testId: string): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await page.getByTestId(testId).boundingBox()
  if (b === null) throw new Error(`${testId} kutusu yok`)
  return b
}

test('display düzeni: QR kartı oranı ve görsel kutusu 1080p/4K', async ({ browser, request }) => {
  const token = await adminToken(request)
  const quizId = await createQuiz(request, `Layout ${uniq()}`)
  for (const [i, img] of IMAGES.entries()) {
    const assetId = await uploadImage(request, `${uniq()}-${img.name}`, png(img.w, img.h))
    const res = await request.post(`${API}/quizzes/${quizId}/questions`, {
      headers: bearer(token),
      data: {
        text: { en: `Image question ${String(i + 1)}` },
        image_asset_id: assetId,
        explanation: { en: 'A longer explanation that needs two lines on the projector. '.repeat(3) },
        options: [
          { text: { en: 'Yes' }, is_correct: true },
          { text: { en: 'No' }, is_correct: false },
        ],
      },
    })
    expect((await readEnvelope(res)).body.success).toBe(true)
  }
  const competitionId = await createCompetition(request, quizId, { title: `Layout ${uniq()}` })
  const teams = await createTeams(request, competitionId, ['Layout A', 'Layout B'])
  const game = await openGame(request, { competitionId, teamIds: teams.map((t) => t.id) })

  const ticket = await readEnvelope<{ display_url: string }>(
    await request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} }),
  )
  const ctx = await newScreen(browser, { viewport: { width: 1920, height: 1080 } })
  const display = await ctx.newPage()
  try {
    await display.goto(ticket.body.data?.display_url ?? '')

    // Lobi: QR kartı iki çözünürlükte de ≤ %30 genişlik, ≤ %45 yükseklik ve aynı oran.
    await expect(display.getByTestId('qr-card')).toBeVisible()
    const ratios: number[] = []
    for (const s of SIZES) {
      await display.setViewportSize({ width: s.width, height: s.height })
      await expect(display.getByTestId('qr-card')).toBeVisible()
      await expect.poll(async () => (await box(display, 'qr-card')).width / s.width, { message: `${s.name} genişlik oranı` }).toBeLessThanOrEqual(0.3)
      const b = await box(display, 'qr-card')
      expect(b.height / s.height, `${s.name} yükseklik oranı`).toBeLessThanOrEqual(0.45)
      ratios.push(b.width / s.width)
      // Lobi taşmaz: grup paneli ve alt bilgi ekranın içinde kalır (THEME_AUDIT D1).
      const footer = await display.getByText(/grup bağlandı|teams connected/).boundingBox()
      expect((footer?.y ?? Infinity) + (footer?.height ?? 0), `${s.name} lobi alt bilgisi`).toBeLessThanOrEqual(s.height)
    }
    expect(Math.abs((ratios[0] ?? 0) - (ratios[1] ?? 1))).toBeLessThan(0.03)

    // Görselli sorular: kutu sabit boyutta kalır, görsel kutudan taşmaz.
    const sizes: { width: number; height: number }[] = []
    for (const [i, img] of IMAGES.entries()) {
      if (i > 0) {
        for (const a of ['start_timer', 'close']) await hostAct(request, game.hostToken, a)
        await expect(display.locator('main[data-status="locked"]')).toBeAttached()
        const before = await stageLayout(display)
        await hostAct(request, game.hostToken, 'reveal')
        await expect(display.locator('[data-verdict="correct"]')).toHaveCount(1)
        expect(await stageLayout(display), 'açıklama gelince sahne yeniden ölçeklenmez').toEqual(before)
        await hostAct(request, game.hostToken, 'show_question')
      } else await hostAct(request, game.hostToken, 'show_question')
      await expect(display.getByRole('heading', { name: `Image question ${String(i + 1)}` })).toBeVisible()
      for (const s of SIZES) {
        await display.setViewportSize({ width: s.width, height: s.height })
        const frame = display.getByTestId('question-image')
        await expect(frame).toBeVisible()
        const image = frame.locator('img')
        await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), { message: `${img.name} yüklendi` }).toBe(true)
        // Kutu ve görsel aynı karede ölçülür: soru bloğu `d-enter` ile kayarken iki ayrı ölçüm arasında konum değişir.
        const [f, im] = await frame.evaluate((el) => {
          const img = el.querySelector('img')
          if (img === null) throw new Error('görsel kutusu yok')
          const r = (n: Element) => {
            const b = n.getBoundingClientRect()
            return { x: b.x, y: b.y, width: b.width, height: b.height }
          }
          return [r(el), r(img)] as const
        })
        expect(im.x, `${img.name} ${s.name} sol`).toBeGreaterThanOrEqual(f.x - 1)
        expect(im.y, `${img.name} ${s.name} üst`).toBeGreaterThanOrEqual(f.y - 1)
        expect(im.x + im.width, `${img.name} ${s.name} sağ`).toBeLessThanOrEqual(f.x + f.width + 1)
        expect(im.y + im.height, `${img.name} ${s.name} alt`).toBeLessThanOrEqual(f.y + f.height + 1)
        expect(f.width, `${img.name} ${s.name} kutu genişliği`).toBeLessThanOrEqual(s.width * 0.4 + 1)
        expect(f.height, `${img.name} ${s.name} kutu yüksekliği`).toBeLessThanOrEqual(s.height * 0.4 + 1)
        if (s.name === '1080p') sizes.push({ width: f.width, height: f.height })
        // İçerik ölçeklenip kırpılmaz.
        await expect(display.locator('[data-clipped="true"]')).toHaveCount(0)
      }
    }
    const first = sizes[0]
    for (const sz of sizes) {
      expect(Math.abs(sz.width - (first?.width ?? 0))).toBeLessThan(2)
      expect(Math.abs(sz.height - (first?.height ?? 0))).toBeLessThan(2)
    }
  } finally {
    await ctx.close()
  }
})

test('display lobisi: hazır gruplar + çok etap ekrana sığar (BACKLOG P2 2026-12-06)', async ({ browser, request }) => {
  const game = await setupGame(request, {
    questions: 4,
    mode: 'teams',
    teams: ['Etap A', 'Etap B', 'Etap C', 'Etap D'],
    stages: [
      { title: { en: 'Heats' }, question_count: 2, advance_count: 2, carry_points: false, scoring_rule: 'fixed' },
      { title: { en: 'Final' }, question_count: 2, advance_count: null, carry_points: false, scoring_rule: 'fixed' },
    ],
  })
  const ticket = await readEnvelope<{ display_url: string }>(
    await request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} }),
  )
  const ctx = await newScreen(browser, { viewport: { width: 1920, height: 1080 } })
  const display = await ctx.newPage()
  try {
    await display.goto(ticket.body.data?.display_url ?? '')
    await expect(display.getByTestId('stage-intro')).toBeVisible()
    for (const s of [...SIZES, { name: '2000×1120', width: 2000, height: 1120 }]) {
      await display.setViewportSize({ width: s.width, height: s.height })
      await expect(display.getByTestId('qr-card')).toBeVisible()
      const qr = await box(display, 'qr-card')
      // QR kartı alttan kesilmez; altında güvenli alan payı kalır.
      expect(qr.y + qr.height, `${s.name} QR kartı alt kenarı`).toBeLessThanOrEqual(s.height * 0.95)
      const intro = await box(display, 'stage-intro')
      expect(intro.y, `${s.name} etap başlığı üstte görünür`).toBeGreaterThanOrEqual(0)
    }
  } finally {
    await ctx.close()
  }
})

test('display sorusu: süre başlarken, biterken ve cevap açılırken soru ve şıklar yeniden boyutlanmaz', async ({ browser, request }) => {
  const headers = bearer(await adminToken(request))
  const image = await uploadImage(request, `${uniq()}.png`, png(800, 450))
  const long = 'Which of these planets is known for its rings and its many moons, is less dense than water and is the sixth planet from the Sun? Think carefully before you answer this one.'
  const layouts = [
    { name: 'kısa', data: {} },
    { name: 'uzun', data: { text: { en: long } } },
    { name: 'görsel yanda', data: { image_asset_id: image, image_layout: 'side' } },
    { name: 'görsel altta', data: { image_asset_id: image, image_layout: 'below' } },
    { name: 'pasaj', data: { passage: { en: long } } },
  ]
  const quizId = await createQuiz(request, `Stable ${uniq()}`)
  for (const { data } of layouts) {
    const options = ['Mars', 'Venus', 'Earth', 'Saturn'].map((en, i) => ({ text: { en }, is_correct: i === 3 }))
    const res = await request.post(`${API}/quizzes/${quizId}/questions`, { headers, data: { text: { en: 'Which planet is the largest one?' }, options, ...data } })
    expect((await readEnvelope(res)).body.success).toBe(true)
  }
  const competitionId = await createCompetition(request, quizId, { title: `Stable ${uniq()}` })
  const teams = await createTeams(request, competitionId, ['Stable A', 'Stable B'])
  const game = await openGame(request, { competitionId, teamIds: teams.map((team) => team.id) })
  const ticket = await readEnvelope<{ display_url: string }>(await request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} }))
  const ctx = await newScreen(browser, { viewport: { width: 1920, height: 1080 } })
  const display = await ctx.newPage()
  try {
    await display.goto(ticket.body.data?.display_url ?? '')
    await expect(display.getByTestId('qr-card')).toBeVisible()
    for (const { name } of layouts) {
      let first = ''
      for (const [action, status] of [['show_question', 'question_shown'], ['start_timer', 'answering'], ['pause', 'paused'], ['resume', 'answering'], ['close', 'locked'], ['reveal', 'revealed']] as const) {
        await hostAct(request, game.hostToken, action)
        await expect(display.locator(`.d-enter[data-status="${status}"]`)).toBeVisible()
        // Ekrandaki boy = yerleşim boyu × sahne ölçeği; hareketlerin (düşme, kalkma) dönüşümü sayılmaz.
        const size = await display.evaluate(() => {
          const stage = document.querySelector<HTMLElement>('.d-enter[data-status]')?.parentElement
          const boxes = [...document.querySelectorAll<HTMLElement>('.d-question, [data-option-id]')].map((el) => [el.offsetWidth, el.offsetHeight].join('x'))
          return [stage?.style.transform ?? '', ...boxes].join(' ')
        })
        if (first === '') first = size
        expect(size, `${name}: ${status}`).toBe(first)
        await expect(display.locator('[data-clipped="true"]'), `${name}: ${status} kırpılmaz`).toHaveCount(0)
      }
    }
  } finally {
    await ctx.close()
  }
})
