import { expect, test } from '@playwright/test'

import { freshSeed, newScreen } from './helpers.ts'

// SSE kopup bağlanınca durum toparlanır (ROADMAP Faz 4): play çevrimdışıyken host soru gösterir;
// ağ dönünce `online` olayı geri çekilmeyi beklemeden akışı yeniden kurar ve güncel durum çekilir (PC E11).
test('play çevrimdışı kalıp dönünce güncel soruyu hemen gösterir', async ({ browser }) => {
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

    // Play ağdan kopar; kopukken host soruyu gösterir.
    await playCtx.setOffline(true)
    await host.getByRole('button', { name: 'Show question', exact: true }).click()
    await expect(host.getByRole('heading', { name: 'Question ready' })).toBeVisible()
    // Geri çekilme birkaç deneme büyüsün diye kopukluk sürer.
    await play.waitForTimeout(4000)
    await expect(play.getByRole('heading', { name: 'What is the capital of Turkey?' })).toHaveCount(0)

    // Ağ döner: en geç birkaç saniyede soru görünür (geri çekilme tavanı 8 sn'yi beklemeden).
    await playCtx.setOffline(false)
    await expect(play.getByRole('heading', { name: 'What is the capital of Turkey?' })).toBeVisible({ timeout: 3500 })
  } finally {
    await Promise.all([hostCtx.close(), playCtx.close()])
  }
})
