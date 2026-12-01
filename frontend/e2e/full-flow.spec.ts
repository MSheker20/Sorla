import { expect, test, type Page } from '@playwright/test'

import { API, bearer, collectSse, createDisplayKey, newScreen, readEnvelope, recordResponses, seed, sessionToken } from './helpers.ts'

// Demo seed sorularının doğru şıkları (backend/cmd/seed/demo.go). Display oturum diliyle (tr) açılır;
// play ekranı arayüz dili content_locales içinde olduğundan kendi dilini (en) seçer (PC §10.3).
// Metinle eşleştirilir; kimlik dosyaya yazılmaz.
const QUESTIONS = [
  { text: "Türkiye'nin başkenti neresidir?", textEn: 'What is the capital of Turkey?', correct: 'Ankara', wrong: 'Istanbul' },
  { text: 'Dünyanın en büyük okyanusu hangisidir?', textEn: 'Which is the largest ocean in the world?', correct: 'Pacific Ocean', wrong: 'Atlantic Ocean' },
]

async function hostLogin(page: Page, competitionId: string, pin: string): Promise<void> {
  await page.goto(`/host/${competitionId}`)
  await page.getByLabel('Host PIN').fill(pin)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pick a stage' })).toBeVisible()
}

async function control(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name, exact: true }).click()
}

async function holdReveal(page: Page): Promise<void> {
  const btn = page.getByRole('button', { name: 'Reveal answer (hold)' })
  await btn.hover()
  await page.mouse.down()
  await expect(page.getByRole('heading', { name: 'Answer revealed' })).toBeVisible()
  await page.mouse.up()
}

test.describe.configure({ mode: 'serial' })

test('tam akış: host, display ve iki grup; cevap sızıntısı yok', async ({ browser }) => {
  const { competitionId, pin, codes } = seed()
  const [hostCtx, dispCtx, p1Ctx, p2Ctx] = await Promise.all([newScreen(browser), newScreen(browser), newScreen(browser), newScreen(browser)])
  const host = await hostCtx.newPage()
  const display = await dispCtx.newPage()
  const p1 = await p1Ctx.newPage()
  const p2 = await p2Ctx.newPage()

  try {
    // Host UI girişi, display anahtarı (host API), gruplar #c= ile.
    await hostLogin(host, competitionId, pin)
    const hostToken = await sessionToken(host, 'host')
    const key = await createDisplayKey(hostCtx.request, hostToken)

    const displayRec = recordResponses(display, ['/display/state'])
    const p1Rec = recordResponses(p1, ['/play/state'])
    const p2Rec = recordResponses(p2, ['/play/state'])

    await display.goto(`/display#k=${key}`)
    await p1.goto(`/play#c=${codes[0] ?? ''}`)
    await p2.goto(`/play#c=${codes[1] ?? ''}`)
    // Hall ekranı oturum açılınca içerik diline (tr) geçer; bu yüzden sonraki kontroller metin yerine durum öznitelikleriyle yapılır.
    await expect(display.getByRole('heading', { name: 'The competition has not started yet' })).toBeVisible()
    await expect(p1.getByText('Waiting for a session')).toBeVisible()
    await expect(p2.getByText('Waiting for a session')).toBeVisible()

    const sse = [
      collectSse('/display/events', await sessionToken(display, 'display')),
      collectSse('/play/events', await sessionToken(p1, 'play')),
      collectSse('/play/events', await sessionToken(p2, 'play')),
    ]

    // Oturum başlat -> ilk soru.
    await host.getByRole('button', { name: 'Open session' }).click()
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    await control(host, 'Show question')
    await expect(host.getByRole('heading', { name: 'Question ready' })).toBeVisible()
    const q1 = QUESTIONS[0]
    if (q1 === undefined) throw new Error('soru yok')
    await expect(p1.getByRole('heading', { name: q1.textEn })).toBeVisible()
    await expect(display.getByRole('heading', { name: q1.text })).toBeVisible()

    // Doğru şık kimliğini host API'den al (yalnız karşılaştırma için).
    const hostState = await readEnvelope<{ question: { correct_option_id: string } }>(
      await hostCtx.request.get(`${API}/host/game/state`, { headers: bearer(hostToken) }),
    )
    const correctId = hostState.body.data?.question.correct_option_id ?? ''
    expect(correctId).toMatch(/^[0-9a-f-]{36}$/)

    await control(host, 'Start timer')
    await expect(host.getByRole('heading', { name: 'Timer running' })).toBeVisible()

    // Grup 1 doğru, grup 2 yanlış.
    const answeredSlots = display.getByTestId('answer-strip').locator('[data-answered="true"]')
    await p1.getByRole('button', { name: new RegExp(q1.correct) }).click()
    await expect(p1.getByText('Your answer is received and locked')).toBeVisible()
    await expect(answeredSlots).toHaveCount(1)
    await p2.getByRole('button', { name: new RegExp(q1.wrong) }).click()
    await expect(p2.getByText('Your answer is received and locked')).toBeVisible()
    await expect(answeredSlots).toHaveCount(2)

    // Aynı grubun ikinci cevabı reddedilir (arayüz kilitli; API de reddeder).
    await expect(p1.getByRole('button', { name: new RegExp(q1.wrong) })).toHaveAttribute('aria-disabled', 'true')
    const p1Token = await sessionToken(p1, 'play')
    const stateRes = await readEnvelope<{ question: { sq_id: string; options: { id: string }[] }; my_answer: { option_id: string } }>(
      await p1Ctx.request.get(`${API}/play/state`, { headers: bearer(p1Token) }),
    )
    const pq = stateRes.body.data
    if (pq === undefined) throw new Error('play state yok')
    const other = pq.question.options.find((o) => o.id !== pq.my_answer.option_id)
    if (other === undefined) throw new Error('ikinci şık yok')
    const second = await readEnvelope(
      await p1Ctx.request.post(`${API}/play/answers`, {
        headers: bearer(p1Token),
        data: { sq_id: pq.question.sq_id, option_id: other.id, request_id: crypto.randomUUID() },
      }),
    )
    expect(second.body.success).toBe(false)
    expect(second.status).toBeGreaterThanOrEqual(400)
    expect(second.body.error).toBeTruthy()

    // Reveal ÖNCESİ sızıntı yok: DOM, yanıt gövdeleri ve SSE.
    await control(host, 'Lock')
    await expect(host.getByRole('heading', { name: 'Locked' })).toBeVisible()
    await expect(p1.getByText('Your answer is received and locked')).toBeVisible()
    // Şık kimlikleri (data-option-id) doğal olarak DOM'dadır; sızıntı = doğru şıkkın ayırt edilebilir olması.
    // Bu yüzden "correct" işareti/alanı ve DOM'da doğru şıkka özgü işaret aranır.
    for (const page of [p1, p2, display]) {
      const html = await page.content()
      expect(html).not.toMatch(/correct/i)
      await expect(page.getByText(/^(CORRECT|Doğru|DOĞRU)$/)).toHaveCount(0)
    }
    for (const rec of [displayRec, p1Rec, p2Rec]) {
      expect(rec.bodies().length).toBeGreaterThan(0)
      for (const b of rec.bodies()) {
        expect(b).not.toMatch(/correct/i)
      }
    }
    for (const s of sse) {
      expect(s.text()).not.toMatch(/correct/i)
      expect(s.text()).not.toContain(correctId)
    }

    // Host doğruyu açar.
    await holdReveal(host)
    await expect(p1.getByRole('button', { name: new RegExp(`${q1.correct}.*Correct answer`) })).toBeVisible()
    await expect(p1.getByText('+10 pts')).toBeVisible()
    await expect(p2.getByRole('button', { name: new RegExp(`${q1.wrong}.*Your wrong answer`) })).toBeVisible()
    await expect(p2.getByRole('button', { name: new RegExp(`${q1.correct}.*Correct answer`) })).toBeVisible()
    await expect(p2.getByText('No points on this question')).toBeVisible()
    await expect(display.locator('main')).toHaveAttribute('data-status', 'revealed')

    // Puan tablosu: grup 1 = 10, grup 2 = 0.
    await control(host, 'Scoreboard')
    await expect(display.locator('main')).toHaveAttribute('data-status', 'scoreboard')
    await expect(display.getByRole('group', { name: 'Grup 1' }).locator('span').last()).toHaveText('10')
    await expect(display.getByRole('group', { name: 'Grup 2' }).locator('span').last()).toHaveText('0')

    // İkinci (son) soru: cevapsız geç; etap sonucu ve kesinleştirme.
    await control(host, 'Show question')
    const q2 = QUESTIONS[1]
    if (q2 === undefined) throw new Error('soru yok')
    await expect(p1.getByRole('heading', { name: q2.textEn })).toBeVisible()
    await control(host, 'Start timer')
    await control(host, 'Lock')
    await holdReveal(host)
    await control(host, 'Scoreboard')
    await control(host, 'End stage')
    await expect(host.getByRole('heading', { name: 'Stage results' })).toBeVisible()
    await expect(display.locator('main')).toHaveAttribute('data-status', 'stage_results')
    await control(host, 'Finalize stage')
    await control(host, 'Yes, continue')
    await expect(host.getByRole('listitem').filter({ hasText: '1. Etap' })).toContainText('Completed')

    sse.forEach((s) => { s.stop() })
  } finally {
    await Promise.all([hostCtx.close(), dispCtx.close(), p1Ctx.close(), p2Ctx.close()])
  }
})

// Kilit testi akış testinden SONRA koşar: kilit yarışma satırında kalır (her koşuda DB sıfırlanır).
test('host PIN 5 yanlış denemeden sonra kilitlenir (423)', async ({ browser }) => {
  const { competitionId } = seed()
  const ctx = await newScreen(browser)
  const page = await ctx.newPage()
  try {
    await page.goto(`/host/${competitionId}`)
    const status: number[] = []
    page.on('response', (res) => {
      if (res.url().endsWith('/host/sessions') && res.request().method() === 'POST') status.push(res.status())
    })
    // Yanlış PIN (gerçek PIN'den farklı olduğu garanti: rastgele PIN 6 hane, bu sabit tekrar eden dizi).
    for (let i = 0; i < 5; i++) {
      await page.getByLabel('Host PIN').fill('000000')
      await page.getByRole('button', { name: 'Sign in' }).click()
      await expect.poll(() => status.length).toBe(i + 1)
    }
    expect(status.slice(0, 4).every((s) => s === 401 || s === 403)).toBe(true)
    await expect(page.getByRole('alert').filter({ hasText: 'Too many wrong attempts' })).toBeVisible()
    expect(status[4]).toBe(423)
  } finally {
    await ctx.close()
  }
})
