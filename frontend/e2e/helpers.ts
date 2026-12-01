import { execFileSync } from 'node:child_process'

import type { APIRequestContext, Browser, BrowserContext, Page } from '@playwright/test'

import { BASE_URL } from './env.ts'
import { seedCompetition, type SeedInfo } from './seed-competition.ts'

export const API = `${BASE_URL}/api/v1`

/** Seed'in çalışma zamanında verdiği değerler (global-setup process.env'e yazar; dosyaya gömülmez). */
export function seed(): { competitionId: string; pin: string; codes: string[] } {
  const competitionId = process.env.E2E_COMPETITION_ID
  const pin = process.env.E2E_PIN
  const codes = process.env.E2E_CODES
  if (!competitionId || !pin || !codes) throw new Error('e2e seed değerleri yok (global-setup çalışmadı)')
  return { competitionId, pin, codes: JSON.parse(codes) as string[] }
}

/**
 * Durumu değiştiren testler için yeni bir demo yarışması üretir. Dikkat: mevcut "Sorla Demo"
 * yarışmasını yeniden adlandırır (ona bağlı testlerin elindeki kimlikler geçerli kalır ama başlıkla
 * aranırsa bulunamaz); yalnız yeni üretilen yarışma bu testin kendisinindir.
 */
export function freshSeed(): SeedInfo {
  // seed idempotenttir (başlığa göre bulur); mevcut demoyu yeniden adlandırınca yenisini üretir.
  // Yalnız e2e test-db'sine dokunur (sorla-test-db, tmpfs).
  const used = `e2e-used-${crypto.randomUUID()}`
  execFileSync('docker', [
    'exec', 'sorla-test-db', 'psql', '-U', 'sorla', '-d', 'sorla_test', '-v', 'ON_ERROR_STOP=1',
    '-c', `UPDATE competitions SET title = jsonb_set(title, '{tr}', to_jsonb('${used}'::text)) WHERE title ->> 'tr' = 'Sorla Demo'`,
  ])
  return seedCompetition()
}

/** Her ekran ayrı bağlam: sessionStorage oturumları birbirine karışmaz. */
export function newScreen(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: BASE_URL, locale: 'en-US' })
}

interface Envelope<T> {
  success: boolean
  data?: T
  error?: string
}

export async function readEnvelope<T>(res: { status(): number; json(): Promise<unknown> }): Promise<{ status: number; body: Envelope<T> }> {
  return { status: res.status(), body: (await res.json()) as Envelope<T> }
}

export async function sessionToken(page: Page, role: 'host' | 'play' | 'display'): Promise<string> {
  const token = await page.evaluate((r) => {
    const raw = sessionStorage.getItem(`sorla.session.${r}`)
    return raw === null ? null : (JSON.parse(raw) as { token: string }).token
  }, role)
  if (token === null) throw new Error(`${role} oturumu yok`)
  return token
}

export function bearer(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` }
}

export async function createDisplayKey(request: APIRequestContext, hostToken: string): Promise<string> {
  const res = await request.post(`${API}/host/display-keys`, { headers: bearer(hostToken), data: {} })
  const { status, body } = await readEnvelope<{ key: string }>(res)
  if (status !== 201 || body.data === undefined) throw new Error(`display anahtarı üretilemedi: ${String(status)} ${body.error ?? ''}`)
  return body.data.key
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

/** Sayfanın aldığı JSON yanıt gövdelerini (yalnız verilen yol parçalarına uyanları) biriktirir. */
export function recordResponses(page: Page, parts: string[]): { bodies: () => string[] } {
  const bodies: string[] = []
  page.on('response', (res) => {
    const url = res.url()
    if (!parts.some((p) => url.includes(p))) return
    void res.text().then((t) => bodies.push(t), () => undefined)
  })
  return { bodies: () => bodies }
}
