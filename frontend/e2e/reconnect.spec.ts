import { expect, test, type Page } from '@playwright/test'

import { freshSeed, newScreen } from './helpers.ts'

const PLAY_API = '**/api/v1/play/**'
const PROBE_HEADER = 'x-e2e-probe'
const QUESTION = 'What is the capital of Turkey?'

/**
 * Play'in açık SSE akışını sunucu tarafında kapattırır: aynı cihaz belirteciyle 3 ek akış açılınca
 * hub belirteç başına sınırı (3) aşan en eski akışı, yani uygulamanınkini kapatır (PC §7.4).
 * `page.route` yalnız yeni istekleri keser; zaten açık akışı koparmak için bu gerekir. Ek akışlar
 * `PROBE_HEADER` ile route'tan geçer ve `window.__e2eProbe` ile sonra kapatılır.
 */
async function evictPlayStream(play: Page): Promise<void> {
  await play.evaluate(async (header) => {
    const raw = sessionStorage.getItem('sorla.session.play')
    if (raw === null) throw new Error('play oturumu yok')
    const { token } = JSON.parse(raw) as { token: string }
    const ctl = new AbortController()
    ;(window as unknown as { __e2eProbe?: AbortController }).__e2eProbe = ctl
    for (let i = 0; i < 3; i++) {
      const res = await fetch('/api/v1/play/events', {
        headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}`, [header]: '1' },
        cache: 'no-store',
        signal: ctl.signal,
      })
      if (!res.ok) throw new Error(`ek akış açılamadı: ${String(res.status)}`)
    }
  }, PROBE_HEADER)
}

async function closeProbes(play: Page): Promise<void> {
  await play.evaluate(() => {
    ;(window as unknown as { __e2eProbe?: AbortController }).__e2eProbe?.abort()
  })
}

// SSE kopup bağlanınca durum toparlanır (ROADMAP Faz 4, PC E11): play'in SSE ve durum çağrıları
// kesikken host soru gösterir; kesinti kalkıp `online` gelince geri çekilme beklemesi kısa kesilir,
// akış yeniden kurulur ve güncel durum çekilir.
test('play bağlantısı kopup dönünce güncel soruyu gösterir', async ({ browser }) => {
  const { competitionId, pin, codes } = freshSeed()
  const hostCtx = await newScreen(browser)
  const playCtx = await newScreen(browser)
  const host = await hostCtx.newPage()
  const play = await playCtx.newPage()
  try {
    await host.goto(`/host/${competitionId}`)
    await host.getByLabel('Host PIN').fill(pin)
    await host.getByRole('button', { name: 'Sign in' }).click()
    await expect(host.getByRole('heading', { name: 'Pick a stage' })).toBeVisible()
    await play.goto(`/play#c=${codes[0] ?? ''}`)
    await expect(play.getByText('Waiting for a session')).toBeVisible()
    await host.getByRole('button', { name: 'Open session' }).click()
    await expect(host.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    await expect(play.getByText('Waiting for a question')).toBeVisible()

    // Kesinti: play'in yeni SSE ve durum istekleri düşer; açık akış sunucuda kapattırılır.
    await play.route(PLAY_API, (route) =>
      route.request().headers()[PROBE_HEADER] === '1' ? route.continue() : route.abort(),
    )
    await evictPlayStream(play)
    const lost = play.getByRole('alert').filter({ hasText: 'Connection lost' })
    await expect(lost).toBeVisible()

    // Kopukken host soruyu gösterir; play eski (lobi) durumda kalır.
    await host.getByRole('button', { name: 'Show question', exact: true }).click()
    await expect(host.getByRole('heading', { name: 'Question ready' })).toBeVisible()
    await expect(play.getByText('Waiting for a question')).toBeVisible()
    await expect(play.getByRole('heading', { name: QUESTION })).not.toBeVisible()
    await expect(lost).toBeVisible()

    // Kesinti kalkar; `online` geri çekilme beklemesini kısa keser (8 sn tavanını beklemeden).
    await closeProbes(play)
    await play.unroute(PLAY_API)
    await play.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(play.getByRole('heading', { name: QUESTION })).toBeVisible({ timeout: 6_000 })
    // Bant yalnız SSE yeniden açılınca kalkar (yedek yoklama bağlantıyı "bağlı" yapmaz).
    await expect(lost).toBeHidden({ timeout: 6_000 })
  } finally {
    await Promise.all([hostCtx.close(), playCtx.close()])
  }
})
