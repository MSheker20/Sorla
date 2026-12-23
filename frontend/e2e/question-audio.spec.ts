import { expect, test } from '@playwright/test'

import { API, adminToken, bearer, createQuiz, enterHost, importQuestions, joinWithPin, newScreen, openGame, readEnvelope } from './helpers.ts'

/** Sessiz WAV (8 bit mono, 8 kHz). */
function wav(seconds: number): Buffer {
  const n = seconds * 8000
  const b = Buffer.alloc(44 + n, 128)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24)
  b.writeUInt32LE(8000, 28)
  b.writeUInt16LE(1, 32)
  b.writeUInt16LE(8, 34)
  b.write('data', 36)
  b.writeUInt32LE(n, 40)
  return b
}

test('soru sesi: editörde aralık ve başlatma, host çalar/durdurur, display aralığı çalar', async ({ browser }) => {
  const studio = await (await newScreen(browser)).newPage()
  const token = await adminToken(studio.request)
  const quizId = await createQuiz(studio.request, 'Audio quiz')
  await importQuestions(studio.request, quizId, 1)
  const up = await readEnvelope<{ id: string }>(
    await studio.request.post(`${API}/media`, { headers: bearer(token), multipart: { file: { name: 'song.wav', mimeType: 'audio/wav', buffer: wav(30) }, label: 'Song' } }),
  )
  expect(up.body.success).toBe(true)

  // Editör: ses seç, aralığı yaz, başlatmayı host'a bırak.
  await studio.goto('/')
  await studio.evaluate((t) => { sessionStorage.setItem('sorla.session.admin', JSON.stringify({ token: t, gameId: null })) }, token)
  await studio.goto(`/studio/quizzes/${quizId}`)
  await studio.getByRole('button', { name: 'Media', exact: true }).click()
  await studio.getByRole('button', { name: /^Question audio/ }).click()
  await studio.getByRole('button', { name: 'Choose: Question audio' }).click()
  await studio.getByRole('button', { name: 'Select file: Song' }).click()
  await studio.getByRole('textbox', { name: 'Start', exact: true }).fill('10')
  await studio.getByRole('textbox', { name: 'End', exact: true }).fill('0:13')
  await studio.getByRole('button', { name: /^Who starts the audio/ }).click()
  await studio.getByRole('button', { name: 'Host starts it' }).click()
  await expect
    .poll(async () => {
      const res = await readEnvelope(
        await studio.request.get(`${API}/quizzes/${quizId}/questions`, { headers: bearer(token) }),
      )
      return JSON.stringify(res.body)
    })
    .toMatch(/"audio_start_sec":10,"audio_end_sec":13,"audio_manual":true/)

  const game = await openGame(studio.request, { quizId })
  const host = await (await newScreen(browser)).newPage()
  await enterHost(host, game)
  const display = await (await newScreen(browser)).newPage()
  // Ses öğeleri DOM'a eklenmez; ölçmek için oluşturulanlar toplanır.
  await display.addInitScript(() => {
    const made: HTMLAudioElement[] = []
    const Native = window.Audio
    window.Audio = class extends Native {
      constructor(src?: string) {
        super(src)
        if (src?.includes('/uploads/') === true) made.push(this)
      }
    }
    Object.assign(window, { __audio: made })
  })
  const ticket = await readEnvelope<{ display_url: string }>(await host.request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} }))
  await display.goto((ticket.body.data?.display_url ?? '').replace(/^https?:\/\/[^/]+/, ''))
  await display.getByRole('button', { name: /start/i }).click()
  const audio = () => display.evaluate(() => (window as unknown as { __audio: HTMLAudioElement[] }).__audio.map((a) => ({ at: a.currentTime, paused: a.paused })))

  const players = await Promise.all(['Owls', 'Foxes'].map(async (name) => {
    const p = await (await newScreen(browser)).newPage()
    await joinWithPin(p, game.pin ?? '', name)
    return p
  }))
  await expect(host.getByText('Foxes')).toBeVisible()
  await host.getByRole('button', { name: 'Show first question' }).click()
  const play = host.getByRole('button', { name: /Play audio/ })
  await expect(play).toBeVisible()
  await expect(display.getByText('Quokka riddle 1')).toBeVisible()
  await display.waitForTimeout(1500)
  expect(await audio()).toEqual([])

  await play.click()
  await expect.poll(async () => (await audio())[0]?.at ?? 0).toBeGreaterThan(10)
  await host.getByRole('button', { name: /Pause audio/ }).click()
  await expect.poll(async () => (await audio())[0]?.paused).toBe(true)
  const held = (await audio())[0]?.at ?? 0

  await host.getByRole('button', { name: /Play audio/ }).click()
  await expect.poll(async () => (await audio())[0]?.at ?? 0).toBeGreaterThan(Math.max(held, 12.9))
  await expect.poll(async () => (await audio())[0]?.paused).toBe(true)
  const end = await audio()
  expect(end).toHaveLength(1)
  expect(end[0]?.at).toBeLessThan(14)
  await Promise.all([studio, host, display, ...players].map((p) => p.context().close()))
})
