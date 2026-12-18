import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'

import { BASE_URL } from './env.ts'
import { API, adminToken, bearer, createCompetition, createTeams, hostAct, openGame } from './helpers.ts'

// README ekran görüntüleri (docs/screenshots/). Olağan e2e koşusunda atlanır; yenilemek için:
//   README_SHOTS=1 npm --prefix frontend run test:e2e -- readme-shots
// Arayüz Türkçe açılır (tarayıcı dili tr-TR); içerik bu dosyada üretilir.

test.skip(process.env.README_SHOTS !== '1', 'yalnız README_SHOTS=1 ile')

const OUT = fileURLToPath(new URL('../../docs/screenshots/', import.meta.url))

const QUESTIONS: [string, string[], string][] = [
  ['Güneş sistemindeki en büyük gezegen hangisidir?', ['Satürn', 'Jüpiter', 'Neptün', 'Dünya'], 'B'],
  ['Suyun deniz seviyesinde kaynama noktası kaç °C’dir?', ['90', '110', '100', '120'], 'C'],
  ['Periyodik tabloda “Fe” simgesi hangi elementindir?', ['Demir', 'Flor', 'Fosfor', 'Kurşun'], 'A'],
  ['İstanbul’un fethi hangi yılda gerçekleşti?', ['1071', '1299', '1517', '1453'], 'D'],
  ['Bir üçgenin iç açıları toplamı kaç derecedir?', ['90', '180', '270', '360'], 'B'],
]
const TEAMS = ['Kuyruklu Yıldızlar', 'Bilge Baykuşlar', 'Kaşifler', 'Atomlar']

function csv(rows: [string, string[], string][]): string {
  const q = (s: string): string => `"${s.replaceAll('"', '""')}"`
  const lines = ['text_tr,option1_tr,option2_tr,option3_tr,option4_tr,correct']
  for (const [text, opts, correct] of rows) lines.push([text, ...opts].map(q).join(',') + `,${correct}`)
  return `${lines.join('\n')}\n`
}

async function api<T>(page: Page, method: 'get' | 'post', path: string, token: string, data?: unknown): Promise<T> {
  const res = await page.request[method](`${API}${path}`, { headers: bearer(token), data })
  const body = (await res.json()) as { success: boolean; data: T; error?: string }
  if (!body.success) throw new Error(`${method} ${path}: ${body.error ?? String(res.status())}`)
  return body.data
}

async function shot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(700) // giriş animasyonları otursun
  await page.screenshot({ path: `${OUT}${name}.png` })
}

test('README ekran görüntüleri', async ({ browser }) => {
  test.setTimeout(180_000)
  mkdirSync(OUT, { recursive: true })
  const ctxs: BrowserContext[] = []
  const screen = async (b: Browser, viewport: { width: number; height: number }, mobile = false): Promise<Page> => {
    const c = await b.newContext({ baseURL: BASE_URL, locale: 'tr-TR', viewport, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile })
    ctxs.push(c)
    return c.newPage()
  }
  try {
    const desk = await screen(browser, { width: 1440, height: 900 })
    const token = await adminToken(desk.request)

    // İçerik: birkaç quiz (liste dolu görünsün), asıl quiz'de 5 soru ve yarışmada 4 hazır grup.
    for (const title of ['Fen Bilimleri Haftası', 'Tarih Kulübü Finali']) {
      const q = await api<{ id: string }>(desk, 'post', '/quizzes', token, { title: { tr: title }, content_locales: ['tr'], default_locale: 'tr' })
      await desk.request.post(`${API}/quizzes/${q.id}/questions/import`, {
        headers: bearer(token), params: { mode: 'commit' },
        multipart: { file: { name: 'q.csv', mimeType: 'text/csv', buffer: Buffer.from(csv(QUESTIONS.slice(0, 3))) } },
      })
    }
    const quiz = await api<{ id: string }>(desk, 'post', '/quizzes', token, {
      title: { tr: 'Genel Kültür Turnuvası' }, description: { tr: 'Okullar arası bilgi yarışması' },
      content_locales: ['tr'], default_locale: 'tr',
    })
    await desk.request.post(`${API}/quizzes/${quiz.id}/questions/import`, {
      headers: bearer(token), params: { mode: 'commit' },
      multipart: { file: { name: 'q.csv', mimeType: 'text/csv', buffer: Buffer.from(csv(QUESTIONS)) } },
    })
    const competitionId = await createCompetition(desk.request, quiz.id, { title: 'Genel Kültür Turnuvası', locale: 'tr' })
    const teams = await createTeams(desk.request, competitionId, TEAMS, 'tr')

    // 1) Ana sayfa ve stüdyo.
    await desk.goto('/')
    await shot(desk, '01-landing')
    await desk.evaluate((t) => { sessionStorage.setItem('sorla.session.admin', JSON.stringify({ token: t, gameId: null })) }, token)
    await desk.goto('/studio/quizzes')
    await expect(desk.getByText('Genel Kültür Turnuvası').first()).toBeVisible()
    await shot(desk, '02-studio-quizzes')
    await desk.goto(`/studio/quizzes/${quiz.id}`)
    await expect(desk.getByText('Güneş sistemindeki en büyük gezegen hangisidir?').first()).toBeVisible()
    await shot(desk, '03-studio-editor')
    await desk.goto(`/studio/competitions/${competitionId}`)
    await desk.getByRole('tab', { name: 'Hazır gruplar' }).click()
    const fixedTeams = desk.getByRole('region', { name: 'Hazır gruplar', exact: true })
    await expect(fixedTeams.getByText('Kuyruklu Yıldızlar')).toBeVisible()
    await fixedTeams.evaluate((section) => { section.scrollIntoView({ block: 'start' }) })
    await shot(desk, '04-studio-teams')

    // 2) Oyun: hazır gruplar; ilk etap oturumu lobide açılır.
    const game = await openGame(desk.request, { competitionId, teamIds: teams.map((t) => t.id) })
    const host = await screen(browser, { width: 1440, height: 900 })
    await host.goto('/')
    await host.evaluate(([t, g]) => { sessionStorage.setItem('sorla.session.host', JSON.stringify({ token: t, gameId: g })) }, [game.hostToken, game.gameId] as const)
    await host.goto(`/host/${game.gameId}`)

    const ticket = await api<{ display_url: string }>(host, 'post', '/host/display-tickets', game.hostToken, {})
    const display = await screen(browser, { width: 1920, height: 1080 })
    await display.goto(ticket.display_url.replace(/^https?:\/\/[^/]+/, ''))
    // Display ses ve tam ekran için bir dokunuş ister.
    await display.getByRole('button', { name: /başlat/i }).click()

    const players: Page[] = []
    for (const t of teams) {
      const p = await screen(browser, { width: 390, height: 844 }, true)
      await p.goto(`/play#c=${t.join_code.replace('-', '')}`)
      players.push(p)
    }
    const [p1, p2, p3] = players as [Page, Page, Page, Page]
    await p1.waitForTimeout(1500) // son grup lobiye düşsün
    await shot(display, '05-display-lobby')

    // 3) Soru: üç grup cevaplar, biri düşünüyor.
    await hostAct(desk.request, game.hostToken, 'show_question')
    await hostAct(desk.request, game.hostToken, 'start_timer')
    const opt = (p: Page, letter: string) => p.getByRole('group', { name: 'Cevap şıkları' }).getByRole('button', { name: `Şık ${letter}` })
    await expect(opt(p1, 'A')).toBeEnabled()
    await shot(p1, '06-play-options')
    await opt(p1, 'B').click()
    await opt(p2, 'B').click()
    await opt(p3, 'C').click()
    await shot(p1, '07-play-locked')
    await shot(display, '08-display-question')
    await shot(host, '09-host-panel')

    // 4) Cevap ve puan tablosu.
    await hostAct(desk.request, game.hostToken, 'close')
    await hostAct(desk.request, game.hostToken, 'reveal')
    await shot(display, '10-display-reveal')
    await hostAct(desk.request, game.hostToken, 'show_scoreboard')
    await shot(display, '11-display-scoreboard')
    const phone = await screen(browser, { width: 390, height: 844 }, true)
    await phone.goto('/')
    await phone.evaluate(([t, g]) => { sessionStorage.setItem('sorla.session.host', JSON.stringify({ token: t, gameId: g })) }, [game.hostToken, game.gameId] as const)
    await phone.goto(`/host/${game.gameId}`)
    await shot(phone, '12-host-phone')
  } finally {
    await Promise.all(ctxs.map((c) => c.close()))
  }
})
