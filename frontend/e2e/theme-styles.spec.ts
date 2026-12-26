import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type TestInfo } from '@playwright/test'

import { API, adminToken, bearer, createQuiz, hostAct, importQuestions, joinWithPin, newScreen, openGame, optionButton, readEnvelope, recordResponses, stageLayout, uniq } from './helpers.ts'

// Tema stilleri (DESIGN §4.1a): stil cevabı ele vermez, ekran 1080p/4K'da kırpılmaz, telefonla ekran aynı şık kimliğini gösterir.

const STYLES = [
  { style: 'minimal', theme: 'Sorla Minimal' },
  { style: 'chalk', theme: 'Sorla Kara Tahta' },
  { style: 'cyberpunk', theme: 'Sorla Cyberpunk' },
  { style: 'arcade', theme: 'Sorla Arcade' },
  { style: 'studio', theme: 'Sorla TV Stüdyosu' },
  { style: 'space', theme: 'Sorla Uzay' },
] as const

async function settle(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished)),
  )
}

async function shoot(info: TestInfo, page: Page, name: string): Promise<void> {
  await info.attach(name, { body: await page.screenshot(), contentType: 'image/png' })
}

/** Şık kartlarının metin, renk ve gecikme dışında birbirinden farkı: açılıştan önce hiç olmamalı. */
async function optionLooks(display: Page): Promise<string[]> {
  return display.locator('[data-option-id]').evaluateAll((cards) =>
    cards.map((card) => {
      const parts = [card, ...card.querySelectorAll('*')].map((el) => {
        const looks = ['', '::before', '::after'].map((pseudo) => {
          const s = getComputedStyle(el, pseudo)
          return [s.animationName, s.animationDuration, s.opacity, s.borderTopWidth, s.content].join('/')
        })
        return `${el.tagName}.${el.getAttribute('class') ?? ''}|${looks.join('|')}`
      })
      return parts.join('\n')
    }),
  )
}

for (const { style, theme } of STYLES) {
  test(`stil ${style}: sızıntı yok, düzen ve erişilebilirlik tamam`, async ({ browser, request }, info) => {
    const headers = bearer(await adminToken(request))
    const themes = (await readEnvelope<{ id: string; name: string; style: string }[]>(await request.get(`${API}/themes`, { headers }))).body.data
    const ready = themes?.find((t) => t.name === theme)
    expect(ready?.style, 'hazır tema seed ile gelir').toBe(style)
    const quizId = await createQuiz(request, `Style ${uniq()}`)
    await importQuestions(request, quizId, 1)
    expect((await request.patch(`${API}/quizzes/${quizId}`, { headers, data: { theme_id: ready?.id } })).ok()).toBe(true)
    const game = await openGame(request, { quizId })

    const wide = await newScreen(browser, { viewport: { width: 1920, height: 1080 } })
    const narrow = await newScreen(browser, { viewport: { width: 375, height: 812 } })
    try {
      const display = await wide.newPage()
      const phone = await narrow.newPage()
      const rec = recordResponses(phone, ['/api/v1/play/'])
      const sizes = async (name: string): Promise<void> => {
        await settle(display)
        for (const [label, width, height] of [['4K', 3840, 2160], ['1080p', 1920, 1080]] as const) {
          await display.setViewportSize({ width, height })
          await expect(display.locator('[data-clipped="true"]')).toHaveCount(0)
          await shoot(info, display, `${name}-${label}`)
        }
        await shoot(info, phone, `${name}-telefon`)
      }
      const axe = async (page: Page, where: string): Promise<void> => {
        await settle(page)
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
        const severe = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
        expect(severe.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${where}: axe`).toEqual([])
      }

      await joinWithPin(phone, game.pin ?? '', 'Style One')
      const ticket = await readEnvelope<{ display_url: string }>(await request.post(`${API}/host/display-tickets`, { headers: bearer(game.hostToken), data: {} }))
      await display.goto(ticket.body.data?.display_url ?? '')
      await expect(display.getByTestId('game-pin')).toBeVisible()
      await expect(display.locator('html')).toHaveAttribute('data-style', style)
      // Telefon oyun başlayana dek uygulama görünümündedir.
      await expect(phone.locator('html')).not.toHaveAttribute('data-style')
      await axe(display, 'lobi')
      await sizes('lobi')

      await hostAct(request, game.hostToken, 'show_question')
      await expect(display.getByTestId('question-intro')).toHaveCount(0)
      await expect(display.locator('[data-option-id]')).toHaveCount(4)
      await expect(optionButton(phone, 'A')).toBeVisible()
      await expect(phone.locator('html')).toHaveAttribute('data-style', style)
      // Aynı harf, iki ekranda aynı şekil ve renk.
      for (const pos of ['0', '1', '2', '3']) {
        const look = (page: Page): Promise<[string | null, string]> =>
          page.locator(`[data-opt="${pos}"]`).evaluate((el) => [el.querySelector('path')?.getAttribute('d') ?? null, getComputedStyle(el).backgroundColor])
        expect(await look(phone), `şık ${pos}`).toEqual(await look(display))
      }
      await axe(display, 'soru')
      await axe(phone, 'telefon')
      await sizes('soru')

      for (const [action, where] of [['', 'question_shown'], ['start_timer', 'answering'], ['close', 'locked']] as const) {
        if (action !== '') await hostAct(request, game.hostToken, action)
        if (action !== '') await expect(display.locator(`[data-status="${where}"]`).first()).toBeAttached()
        const looks = await optionLooks(display)
        expect(looks).toHaveLength(4)
        expect(new Set(looks).size, `${where}: şıklar aynı biçimde`).toBe(1)
        await expect(display.locator('.d-mark, [data-verdict]')).toHaveCount(0)
        for (const b of rec.bodies()) expect(b, where).not.toMatch(/correct|quokka|walrus/i)
      }

      const before = await stageLayout(display)
      await hostAct(request, game.hostToken, 'reveal')
      await expect(display.locator('[data-verdict="correct"]')).toHaveCount(1)
      expect(await stageLayout(display), 'açılışta düzen kaymaz').toEqual(before)
      await sizes('cevap')
      await hostAct(request, game.hostToken, 'show_scoreboard')
      await expect(display.getByRole('heading', { level: 1 })).toBeVisible()
      await axe(display, 'puan tablosu')
      await sizes('puan')
    } finally {
      await Promise.all([wide.close(), narrow.close()])
    }
  })
}
