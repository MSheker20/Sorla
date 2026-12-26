import { deflateSync, crc32 } from 'node:zlib'

import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test'

import { BASE_URL, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'

export const API = `${BASE_URL}/api/v1`

interface Envelope<T> {
  success: boolean
  data?: T
  error?: string
}

/** Her ekran ayrı bağlam: sessionStorage oturumları birbirine karışmaz. */
export function newScreen(browser: Browser, opts: { viewport?: { width: number; height: number } } = {}): Promise<BrowserContext> {
  return browser.newContext({ baseURL: BASE_URL, locale: 'en-US', ...opts })
}

export function bearer(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` }
}

export async function readEnvelope<T>(res: { status(): number; json(): Promise<unknown> }): Promise<{ status: number; body: Envelope<T> }> {
  return { status: res.status(), body: (await res.json()) as Envelope<T> }
}

/** Başarılı zarf verisini döner; başarısızlıkta testi anlamlı mesajla düşürür. */
async function ok<T>(res: Awaited<ReturnType<APIRequestContext['get']>>, what: string): Promise<T> {
  const { status, body } = await readEnvelope<T>(res)
  if (!body.success || body.data === undefined) throw new Error(`${what}: ${String(status)} ${body.error ?? ''}`)
  return body.data
}

export async function sessionToken(page: Page, role: 'admin' | 'host' | 'play' | 'display'): Promise<string> {
  const token = await page.evaluate((r) => {
    const raw = (r === 'play' ? localStorage : sessionStorage).getItem(`sorla.session.${r}`)
    return raw === null ? null : (JSON.parse(raw) as { token: string }).token
  }, role)
  if (token === null) throw new Error(`${role} oturumu yok`)
  return token
}

// ---- Yönetici API'si (hızlı kurulum; arayüz akışı olmayan testlerde) ----

let cachedAdmin: string | null = null

export async function adminToken(request: APIRequestContext): Promise<string> {
  if (cachedAdmin !== null) return cachedAdmin
  const res = await request.post(`${API}/auth/login`, { data: { email: E2E_ADMIN_EMAIL, password: E2E_ADMIN_PASSWORD } })
  cachedAdmin = (await ok<{ token: string }>(res, 'yönetici girişi')).token
  return cachedAdmin
}

/** Stüdyoya arayüzden giriş. */
export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/studio')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

let seq = 0
/** Testler arası çakışmayan kısa ek (başlıklar ve ad çakışmaları için). */
export function uniq(): string {
  seq += 1
  return `${Date.now().toString(36)}${String(seq)}`
}

/** Soru metni ve şıklar bilerek ayırt edilir: sızıntı testi bu belirteçleri arar. */
export const questionText = (n: number): string => `Quokka riddle ${String(n)}`
export const optionText = (n: number, letter: string): string => `Walrus ${String(n)}${letter}`

/** Doğru şık hep A'dır. Yalnız `en` içeriği: quiz `en`-tek dillidir. */
export function questionsCsv(count: number): string {
  const rows = ['text_en,option1_en,option2_en,option3_en,option4_en,correct']
  for (let n = 1; n <= count; n++) {
    rows.push([questionText(n), optionText(n, 'A'), optionText(n, 'B'), optionText(n, 'C'), optionText(n, 'D'), 'A'].join(','))
  }
  return `${rows.join('\n')}\n`
}

/** `as`: başka hesabın token'ı; verilmezse site sahibi. */
export async function createQuiz(request: APIRequestContext, title: string, as?: string): Promise<string> {
  const token = as ?? (await adminToken(request))
  const res = await request.post(`${API}/quizzes`, {
    headers: bearer(token),
    data: { title: { en: title }, content_locales: ['en'], default_locale: 'en' },
  })
  return (await ok<{ id: string }>(res, 'quiz oluşturma')).id
}

export async function importQuestions(request: APIRequestContext, quizId: string, count: number, as?: string): Promise<void> {
  const token = as ?? (await adminToken(request))
  const res = await request.post(`${API}/quizzes/${quizId}/questions/import`, {
    headers: bearer(token),
    params: { mode: 'commit' },
    multipart: { file: { name: 'questions.csv', mimeType: 'text/csv', buffer: Buffer.from(questionsCsv(count)) } },
  })
  await ok(res, 'CSV içe aktarma')
}

interface StageOptions {
  title?: Record<string, string>
  question_count?: number | null
  advance_count?: number | null
  carry_points?: boolean
  answer_mode?: 'players' | 'host' | 'both' | null
  scoring_rule?: string
}

/** Aynı quiz'den sıralı dilimler; plan verilmezse tek etapta tüm sorular. */
export async function createCompetition(
  request: APIRequestContext,
  quizId: string,
  { title, locale = 'en', stages = [{}] }: { title: string; locale?: string; stages?: StageOptions[] },
): Promise<string> {
  const headers = bearer(await adminToken(request))
  const res = await request.post(`${API}/competitions`, {
    headers,
    data: { title: { [locale]: title }, content_locales: [locale], default_locale: locale },
  })
  const { id } = await ok<{ id: string }>(res, 'yarışma oluşturma')
  const plan = await request.put(`${API}/competitions/${id}/stages`, {
    headers,
    data: { stages: stages.map((stage) => ({ ...stage, quiz_id: quizId })) },
  })
  await ok(plan, 'etapları kaydetme')
  return id
}

export interface TeamInfo {
  id: string
  join_code: string
  name: Record<string, string>
}

export async function createTeams(request: APIRequestContext, competitionId: string, names: string[], locale = 'en'): Promise<TeamInfo[]> {
  const token = await adminToken(request)
  const out: TeamInfo[] = []
  for (const name of names) {
    const res = await request.post(`${API}/competitions/${competitionId}/teams`, { headers: bearer(token), data: { name: { [locale]: name } } })
    out.push(await ok<TeamInfo>(res, 'grup oluşturma'))
  }
  return out
}

export interface OpenedGame {
  gameId: string
  hostToken: string
  pin: string | null
}

export async function openGame(
  request: APIRequestContext,
  source: { quizId: string } | { competitionId: string; teamIds: string[] },
): Promise<OpenedGame> {
  const token = await adminToken(request)
  const path = 'quizId' in source ? `quizzes/${source.quizId}` : `competitions/${source.competitionId}`
  const res = await request.post(`${API}/${path}/games`, {
    headers: bearer(token),
    data: { request_id: crypto.randomUUID(), ...('teamIds' in source ? { team_ids: source.teamIds } : {}) },
  })
  const data = await ok<{ game: { id: string }; host_token: string }>(res, 'oyun açma')
  const detail = await ok<{ pin?: string | null }>(await request.get(`${API}/games/${data.game.id}`, { headers: bearer(token) }), 'oyun ayrıntısı')
  return { gameId: data.game.id, hostToken: data.host_token, pin: detail.pin ?? null }
}

/** Hızlı oyun quiz'den, hazır gruplu oyun yarışmadan açılır. */
export async function setupGame(
  request: APIRequestContext,
  opts: { questions: number; title?: string } & ({ mode: 'open' } | { mode: 'teams'; teams: string[]; stages?: StageOptions[] }),
): Promise<OpenedGame & { quizId: string; teams: TeamInfo[] }> {
  const title = opts.title ?? `E2E ${uniq()}`
  const quizId = await createQuiz(request, title)
  await importQuestions(request, quizId, opts.questions)
  if (opts.mode === 'open') return { quizId, teams: [], ...(await openGame(request, { quizId })) }

  const competitionId = await createCompetition(request, quizId, { title, stages: opts.stages })
  const teams = await createTeams(request, competitionId, opts.teams)
  const game = await openGame(request, { competitionId, teamIds: teams.map((t) => t.id) })
  return { quizId, teams, ...game }
}

// ---- Host ----

/** Host token'ını sayfanın oturum deposuna yazıp host paneline gider (stüdyo "Oyna" akışının kısa yolu). */
export async function enterHost(page: Page, game: Pick<OpenedGame, 'gameId' | 'hostToken'>): Promise<void> {
  await page.goto('/')
  await page.evaluate(
    ([token, gameId]) => {
      sessionStorage.setItem('sorla.session.host', JSON.stringify({ token, gameId }))
    },
    [game.hostToken, game.gameId] as const,
  )
  await page.goto(`/host/${game.gameId}`)
}

export interface HostStateLite {
  session: { id: string; version: number; status: string } | null
  question?: { sq_id: string; correct_option_id?: string }
}

export async function hostState(request: APIRequestContext, token: string): Promise<HostStateLite> {
  return ok<HostStateLite>(await request.get(`${API}/host/game/state`, { headers: bearer(token) }), 'host durumu')
}

/** Host eylemini API'den uygular (durum sürümü okunur). `startStage` ile önce oturum açılır. */
export async function hostAct(request: APIRequestContext, token: string, action: string, params: Record<string, unknown> = {}): Promise<void> {
  const st = await hostState(request, token)
  if (st.session === null) throw new Error('açık oturum yok')
  const res = await request.post(`${API}/host/game/${st.session.id}/actions/${action}`, {
    headers: bearer(token),
    data: { ...params, from_version: st.session.version, request_id: crypto.randomUUID() },
  })
  await ok(res, `host eylemi ${action}`)
}

export async function control(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name, exact: true }).click()
}

/** Büyük finali atlar: "Podyuma geç" ve onayı. */
export async function skipToPodium(page: Page): Promise<void> {
  await control(page, 'Skip to podium')
  await page.getByRole('dialog').getByRole('button', { name: 'Skip to podium', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Show summary', exact: true })).toBeVisible()
}

/** Birincil düğme: lobide "ilk", sonra "sonraki" soru. */
export async function showQuestion(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Show (first|next) question$/ }).click()
}

/** "Cevabı aç" basılı tutulur. */
export async function holdReveal(page: Page): Promise<void> {
  const btn = page.getByRole('button', { name: 'Reveal answer', exact: true })
  await expect(btn).toBeEnabled()
  await btn.hover()
  await page.mouse.down()
  await expect(page.getByRole('heading', { name: 'Answer revealed' })).toBeVisible()
  await page.mouse.up()
}

// ---- Play ----

/** Hazır grup: `#c=` ile otomatik katılır; açık girişte `#p=` + grup adı. */
export async function joinWithCode(page: Page, code: string): Promise<void> {
  await page.goto(`/play#c=${code.replace('-', '')}`)
  await expect(page.getByText(/Waiting for a (session|question)/)).toBeVisible()
}

export async function joinWithPin(page: Page, pin: string, teamName: string): Promise<void> {
  await page.goto(`/play#p=${pin}`)
  await page.getByLabel('Team name').fill(teamName)
  await page.getByRole('button', { name: 'Join', exact: true }).click()
}

export function optionButton(page: Page, letter: string): ReturnType<Page['getByRole']> {
  return page.getByRole('group', { name: 'Answer options' }).getByRole('button', { name: `Option ${letter}` })
}

// ---- Yardımcılar ----

/** Soru sahnesinin yatay düzeni ve soru kutusunun boyu: kilitten cevap açılışına hiçbiri değişmemeli (tek karelik sıçrama). */
export async function stageLayout(display: Page): Promise<number[][]> {
  await display.evaluate(() =>
    Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished)),
  )
  return display.locator('[data-testid="pin-chip"], .d-question, [data-option-id] [lang]:not([data-team-id] *)').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect()
      // Şık kartı açılışta kalkar/düşer: orada yalnız yatay konum ve genişlik karşılaştırılır.
      return (el.closest('[data-option-id]') === null ? [r.x, r.y, r.width, r.height] : [(el as HTMLElement).offsetLeft, (el as HTMLElement).offsetWidth]).map(Math.round)
    }),
  )
}

/** Bir SSE akışını arka planda okur ve ham metni biriktirir (sızıntı kontrolü için). */
export function collectSse(path: string, token: string): { text: () => string; stop: () => void } {
  const ctrl = new AbortController()
  let acc = ''
  void (async () => {
    try {
      const res = await fetch(`${API}${path}`, { headers: { ...bearer(token), Accept: 'text/event-stream' }, signal: ctrl.signal })
      if (res.body === null) return
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return
        acc += dec.decode(value, { stream: true })
      }
    } catch {
      // abort ya da bağlantı kapanışı: toplama biter.
    }
  })()
  return { text: () => acc, stop: () => { ctrl.abort() } }
}

/** Sayfanın aldığı yanıt gövdelerini (yalnız verilen yol parçalarına uyanları) biriktirir. */
export function recordResponses(page: Page, parts: string[]): { bodies: () => string[] } {
  const bodies: string[] = []
  page.on('response', (res) => {
    const url = res.url()
    if (!parts.some((p) => url.includes(p))) return
    void res.text().then((t) => bodies.push(t), () => undefined)
  })
  return { bodies: () => bodies }
}

/** Düz renkli RGB PNG (harici bağımlılık yok); yükleme fikstürleri testte üretilir. */
export function png(width: number, height: number, rgb: [number, number, number] = [200, 80, 40]): Buffer {
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x++) row.set(rgb, 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data])
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit derinliği
  ihdr[9] = 2 // RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

export async function uploadImage(request: APIRequestContext, name: string, data: Buffer): Promise<string> {
  const token = await adminToken(request)
  const res = await request.post(`${API}/media`, {
    headers: bearer(token),
    multipart: { file: { name, mimeType: 'image/png', buffer: data }, label: name },
  })
  return (await ok<{ id: string }>(res, 'görsel yükleme')).id
}

export interface Account {
  name: string
  email: string
  password: string
  token: string
}

/** Site sahibi hesabı açar, kişi bağlantıdaki kodla şifresini belirler; arayüzü `admin.spec.ts` sınar. */
export async function createAccount(request: APIRequestContext, name: string): Promise<Account> {
  const email = `account-${uniq()}@example.test`
  const password = `e2e-local-pass-${uniq()}`
  const created = await request.post(`${API}/admin/accounts`, { headers: bearer(await adminToken(request)), data: { name, email, current_password: E2E_ADMIN_PASSWORD } })
  const { url } = await ok<{ url: string }>(created, 'hesap açma')
  const token = new URL(url).hash.replace('#t=', '')
  await ok(await request.post(`${API}/auth/password-link`, { data: { token, password } }), 'şifre belirleme')
  const login = await ok<{ token: string }>(await request.post(`${API}/auth/login`, { data: { email, password } }), 'hesap girişi')
  return { name, email, password, token: login.token }
}
