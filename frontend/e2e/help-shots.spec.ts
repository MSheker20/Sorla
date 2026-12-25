import { mkdirSync, readFileSync } from 'node:fs'

import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'

import { BASE_URL } from './env.ts'
import { API, adminToken, bearer, createCompetition, createTeams, hostAct, sessionToken, uploadImage } from './helpers.ts'

// Yardım sayfasının ekran görüntüleri; HELP_SHOTS çıktı klasörüdür. Olağan e2e koşusunda atlanır.
// Kendi veritabanı ve portlarıyla çalıştırma: video/yardim/README.md.
const OUT = process.env.HELP_SHOTS ?? ''
/** Görüntülerde yerel adres yerine görünen adres. */
const SITE = 'sorla.msheker.dev'
test.skip(OUT === '', 'yalnız HELP_SHOTS=<klasör> ile')

type Row = [string, string[], string]
const CONTENT = {
  tr: {
    locale: 'tr-TR',
    quizzes: ['Tarih Kulübü Finali', 'Fen Bilimleri Haftası', 'Genel Kültür Turnuvası'],
    questions: [
      ['Güneş sistemindeki en büyük gezegen hangisidir?', ['Satürn', 'Jüpiter', 'Neptün', 'Dünya'], 'B'],
      ['Periyodik tabloda “Fe” simgesi hangi elementindir?', ['Demir', 'Flor', 'Fosfor', 'Kurşun'], 'A'],
      ['Bir üçgenin iç açıları toplamı kaç derecedir?', ['90', '180', '270', '360'], 'B'],
      ['İstanbul’un fethi hangi yılda gerçekleşti?', ['1071', '1299', '1517', '1453'], 'D'],
    ] as Row[],
    teams: ['Yıldızlar', 'Bilge Baykuşlar', 'Kaşifler', 'Atomlar'],
    stages: ['Yarı final', 'Final'],
    slide: 'Kısa bir ara!',
    images: [['🪐', 'Gezegenler'], ['🧪', 'Deney'], ['🏰', 'Tarih']],
  },
  en: {
    locale: 'en-US',
    quizzes: ['History Club Final', 'Science Week', 'General Knowledge Cup'],
    questions: [
      ['Which is the largest planet in the solar system?', ['Saturn', 'Jupiter', 'Neptune', 'Earth'], 'B'],
      ['Which element has the symbol “Fe”?', ['Iron', 'Fluorine', 'Phosphorus', 'Lead'], 'A'],
      ['What do the angles of a triangle add up to?', ['90°', '180°', '270°', '360°'], 'B'],
      ['In which year did the Berlin Wall fall?', ['1961', '1975', '1991', '1989'], 'D'],
    ] as Row[],
    teams: ['Comets', 'Wise Owls', 'Explorers', 'Atoms'],
    stages: ['Semifinal', 'Final'],
    slide: 'Time for a short break!',
    images: [['🪐', 'Planets'], ['🧪', 'Experiment'], ['🏰', 'History']],
  },
}

type Tree = { [key: string]: string | Tree }
/** Düğme adları çeviri dosyasından okunur: metin değişince betik bozulmaz. */
function texts(lang: string, ns: string): (key: string) => string {
  const tree = JSON.parse(readFileSync(new URL(`../src/locales/${lang}/${ns}.json`, import.meta.url), 'utf8')) as Tree
  return (key) => key.split('.').reduce<string | Tree>((node, k) => (node as Tree)[k] ?? '', tree) as string
}

for (const lang of ['tr', 'en'] as const) {
  test(`yardım görüntüleri (${lang})`, async ({ browser }) => {
    test.setTimeout(150_000)
    const c = CONTENT[lang]
    const [studio, hostT, play, displayT] = ['studio', 'host', 'play', 'display'].map((ns) => texts(lang, ns)) as [
      (k: string) => string, (k: string) => string, (k: string) => string, (k: string) => string,
    ]
    mkdirSync(`${OUT}/${lang}`, { recursive: true })
    const ctxs: BrowserContext[] = []
    const screen = async (width: number, height: number, scale: number, mobile = false): Promise<Page> => {
      const ctx = await browser.newContext({
        baseURL: BASE_URL, locale: c.locale, colorScheme: 'light', viewport: { width, height },
        deviceScaleFactor: scale, isMobile: mobile, hasTouch: mobile,
      })
      ctxs.push(ctx)
      // Katılım adresi ve kart QR'ı tarayıcının konumundan yazılır; çekimde gerçek adres görünsün.
      await ctx.route(/\/(LobbyView|TeamCardsPage)\.tsx/, async (route) => {
        const res = await route.fetch()
        const body = (await res.text()).replaceAll('window.location.host', `'${SITE}'`).replaceAll('window.location.origin', `'https://${SITE}'`)
        await route.fulfill({ response: res, body })
      })
      // "Yönetim" menüsünü yalnız site sahibi görür.
      await ctx.route('**/api/v1/me', async (route) => {
        const res = await route.fetch()
        await route.fulfill({ response: res, body: (await res.text()).replace('"is_platform_owner":true', '"is_platform_owner":false') })
      })
      return ctx.newPage()
    }
    /** Basılacak yer çerçeveyle gösterilir. */
    const shot = async (page: Page, name: string, target?: Locator): Promise<void> => {
      await page.waitForTimeout(900) // giriş animasyonları otursun
      const mark = 'outline: 5px solid var(--c-accent) !important; outline-offset: 4px !important'
      await target?.evaluate((el, css) => { el.setAttribute('style', css) }, mark)
      await expect(page.locator('body')).not.toContainText(/127\.0\.0\.1|localhost/)
      await page.screenshot({ path: `${OUT}/${lang}/${name}.png` })
      await target?.evaluate((el) => { el.removeAttribute('style') })
    }
    const button = (page: Page, name: string): Locator => page.getByRole('button', { name }).first()

    try {
      const desk = await screen(1280, 720, 1.5)
      const token = await adminToken(desk.request)
      const headers = bearer(token)
      const q = (s: string): string => `"${s.replaceAll('"', '""')}"`
      const csv = [
        ['text', ...[1, 2, 3, 4].map((n) => `option${String(n)}`)].map((h) => `${h}_${lang}`).join(',') + ',correct',
        ...c.questions.map(([text, options, correct]) => [text, ...options].map(q).join(',') + `,${correct}`),
      ].join('\n')
      let quizId = ''
      for (const title of c.quizzes) {
        const res = await desk.request.post(`${API}/quizzes`, { headers, data: { title: { [lang]: title }, content_locales: [lang], default_locale: lang } })
        quizId = ((await res.json()) as { data: { id: string } }).data.id
        const imported = await desk.request.post(`${API}/quizzes/${quizId}/questions/import`, {
          headers, params: { mode: 'commit' }, multipart: { file: { name: 'q.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) } },
        })
        expect(imported.ok()).toBe(true)
      }

      // Quiz hazırlama
      await desk.goto('/')
      await desk.evaluate((t) => { sessionStorage.setItem('sorla.session.admin', JSON.stringify({ token: t, gameId: null })) }, token)
      await desk.goto('/studio/quizzes')
      await expect(desk.getByText(c.quizzes[2] ?? '').first()).toBeVisible()
      await shot(desk, 'quiz-list', desk.getByRole('link', { name: studio('quizzes.create') }).or(button(desk, studio('quizzes.create'))).first())
      const openQuiz = async (): Promise<void> => {
        await desk.goto(`/studio/quizzes/${quizId}`)
        await expect(desk.getByText(c.questions[0]?.[0] ?? '').first()).toBeVisible()
      }
      await openQuiz()
      await shot(desk, 'quiz')

      // Soru tipleri, medya, slaytlar
      const more = desk.getByRole('button', { name: studio('question.chip_more'), exact: true })
      await shot(desk, 'types-button', more)
      await more.click()
      await button(desk, studio('question.type')).click()
      await shot(desk, 'types')
      await button(desk, studio('question.chip_media')).click()
      await shot(desk, 'media')
      const art = await screen(640, 400, 1)
      for (const [emoji, name] of c.images) {
        await art.setContent(`<body style="margin:0;display:grid;place-items:center;height:100vh;font-size:220px;background:#f3e9d8">${emoji ?? ''}</body>`)
        await uploadImage(desk.request, name ?? '', await art.screenshot())
      }
      await desk.goto('/studio/media')
      await desk.waitForTimeout(800)
      await shot(desk, 'media-library')
      await openQuiz()
      const addSlide = button(desk, studio('slide.add'))
      await shot(desk, 'slides-add', addSlide)
      await addSlide.click()
      await desk.getByRole('textbox').first().fill(c.slide)
      await shot(desk, 'slides')

      // Temalar, ayarlar, içe aktarma
      await desk.goto('/studio/themes')
      const theme = desk.getByRole('region', { name: studio('theme.gallery.ready') }).getByRole('button', { name: studio('theme.style_name.space') }).first()
      await theme.scrollIntoViewIfNeeded()
      await desk.waitForTimeout(1500)
      await shot(desk, 'themes')
      await theme.click()
      await desk.waitForTimeout(2500)
      await shot(desk, 'themes-preview')
      await desk.goto(`/studio/quizzes/${quizId}/settings`)
      await desk.waitForTimeout(800)
      await shot(desk, 'settings')
      const extra = desk.locator('summary')
      if ((await extra.count()) > 0) await extra.first().click()
      await desk.getByText(studio('form.answer_mode')).first().evaluate((el) => { el.scrollIntoView({ block: 'start' }) })
      await shot(desk, 'settings-more')
      const openMore = async (item: string): Promise<void> => {
        await openQuiz()
        await button(desk, studio('editor.more_add')).click()
        await desk.getByRole('menuitem', { name: item }).click()
      }
      await openMore(studio('paste.title'))
      await button(desk, studio('paste.sample')).click()
      await shot(desk, 'import')
      await openMore(studio('import.open'))
      await shot(desk, 'import-excel')
      await openQuiz()

      // Oyunu başlatma
      await button(desk, studio('play.open')).click()
      const start = desk.getByRole('dialog').getByRole('button', { name: studio('play.start') })
      await expect(start).toBeEnabled()
      await shot(desk, 'start-play', start)
      await start.click()
      await desk.waitForURL(/\/host\//)
      await button(desk, hostT('display.open')).click()
      await shot(desk, 'start', button(desk, hostT('display.here_pc')))
      await desk.keyboard.press('Escape')
      const hostToken = await sessionToken(desk, 'host')
      const gameId = new URL(desk.url()).pathname.split('/')[2] ?? ''
      const { pin } = ((await (await desk.request.get(`${API}/games/${gameId}`, { headers })).json()) as { data: { pin: string } }).data
      const ticket = (await (await desk.request.post(`${API}/host/display-tickets`, { headers: bearer(hostToken), data: {} })).json()) as { data: { display_url: string } }
      const display = await screen(1920, 1080, 1)
      await display.goto(ticket.data.display_url.replace(/^https?:\/\/[^/]+/, ''))
      await display.getByRole('button', { name: displayT('start.button') }).click()

      // Katılım
      const phones: Page[] = []
      for (const team of c.teams) {
        const phone = await screen(390, 760, 2, true)
        await phone.goto(`/play#p=${pin}`)
        await phone.getByRole('textbox', { name: play('join.name_label') }).fill(team)
        const join = button(phone, play('join.submit'))
        if (phones.length === 0) await shot(phone, 'join-name', join)
        await join.click()
        await expect(join).toHaveCount(0)
        phones.push(phone)
      }
      await expect(display.getByText(c.teams[3] ?? '')).toBeVisible()
      await shot(display, 'join')

      // Oyunu yönetme: ilk sorunun adımları görüntülenir, kalan sorular hızla oynanır.
      const act = (action: string): Promise<void> => hostAct(desk.request, hostToken, action)
      await shot(desk, 'host-first', button(desk, hostT('controls.first_question')))
      for (const [i, letters] of ['BBCA', 'AAAB', 'BBCB', 'DADB'].entries()) {
        await act('show_question')
        await act('start_timer')
        for (const [p, phone] of phones.entries()) {
          const option = phone.getByRole('group', { name: play('option.group') }).getByRole('button', { name: play('option.name').replace('{{letter}}', letters[p] ?? '') })
          await expect(option).toBeEnabled()
          if (i === 0 && p === 0) await shot(phone, 'join-answer')
          if (i === 0 && p === 3) {
            await shot(display, 'host-question')
            await shot(desk, 'host')
          }
          await option.click()
          // Kilitlenen telefonda düğme ya kapanır ya da yerini "cevap alındı" ekranına bırakır.
          await expect.poll(async () => (await option.count()) === 0 || (await option.isDisabled())).toBe(true)
        }
        await act('reveal')
        if (i === 0) {
          await shot(display, 'host-reveal')
          const fix = button(desk, hostT('panel.title'))
          await shot(desk, 'fix-button', fix)
          await fix.click()
          await shot(desk, 'fix')
          await desk.keyboard.press('Escape')
          await button(desk, hostT('pair.open')).click()
          await shot(desk, 'phone')
          await desk.keyboard.press('Escape')
          const remote = await screen(390, 760, 2, true)
          await remote.goto('/')
          await remote.evaluate(([t, g]) => { sessionStorage.setItem('sorla.session.host', JSON.stringify({ token: t, gameId: g })) }, [hostToken, gameId] as const)
          await remote.goto(`/host/${gameId}`)
          await shot(remote, 'phone-host')
        }
        await act('show_scoreboard')
        if (i === 0) {
          await display.waitForTimeout(2500) // puanlar sayılarak artar
          await shot(display, 'host-scores')
        }
      }

      // Büyük final
      await act('end_stage')
      await act('finalize')
      for (const step of ['race', 'third', 'second', 'first', 'podium']) {
        const next = button(desk, hostT(`ceremony.open.${step}`))
        await expect(next).toBeEnabled({ timeout: 30_000 })
        if (step === 'first') await shot(desk, 'final-host', next)
        await next.click()
        if (step === 'first') {
          await expect(display.getByTestId('winner')).toBeVisible()
          await display.waitForTimeout(1500)
          await shot(display, 'final')
        }
      }
      await desk.goto(`/studio/quizzes/${quizId}/games`)
      await desk.waitForTimeout(800)
      const results = desk.getByText(studio('games.results').split(' (')[0] ?? '').first()
      await shot(desk, 'results-list', results)
      await results.click()
      await desk.waitForTimeout(800)
      await results.evaluate((el) => { el.scrollIntoView({ block: 'start' }) })
      await shot(desk, 'results')

      // Yarışma
      const competitionId = await createCompetition(desk.request, quizId, {
        title: c.quizzes[2] ?? '', locale: lang,
        stages: c.stages.map((title, i) => ({ title: { [lang]: title }, question_count: 2, advance_count: i === 0 ? 2 : null })),
      })
      await createTeams(desk.request, competitionId, c.teams, lang)
      await desk.goto(`/studio/competitions/${competitionId}`)
      await desk.getByRole('tab', { name: studio('competitions.stages_heading') }).click()
      await shot(desk, 'competition')
      await desk.getByRole('tab', { name: studio('competitions.teams_heading') }).click()
      await shot(desk, 'teams')
      await desk.goto(`/studio/competitions/${competitionId}/teams/cards`)
      await desk.waitForTimeout(800)
      await shot(desk, 'teams-cards')

      // Hesap
      await desk.goto('/studio/account')
      await desk.waitForTimeout(800)
      await shot(desk, 'account')
      await button(desk, studio('nav.account')).click()
      await shot(desk, 'account-menu')
    } finally {
      await Promise.all(ctxs.map((ctx) => ctx.close()))
    }
  })
}
