import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

import { adminToken, bearer, API, newScreen, uniq } from './helpers.ts'

// Tema galerisi ve tanıtım penceresi (DESIGN §5.4): gerçek sahne çerçevesi, ses, taşma ve erişilebilirlik.

async function openThemes(page: Page, token: string): Promise<void> {
  await page.goto('/')
  await page.evaluate((t) => {
    sessionStorage.setItem('sorla.session.admin', JSON.stringify({ token: t, gameId: null }))
  }, token)
  await page.goto('/studio/themes')
  await expect(page.getByRole('list', { name: 'Ready-made themes' }).getByRole('listitem')).toHaveCount(7)
}

async function check(page: Page, where: string): Promise<void> {
  // Renk geçişi bitmeden ölçülen kontrast yanıltır.
  await page.evaluate(() => Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => null)),
    ))
  const wide = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('[role="dialog"]')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .flatMap((root) => [...root.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > innerWidth + 1).map((el) => `${el.tagName} ${(el.getAttribute('class') ?? '').slice(0, 80)}`)),
  )
  expect(wide, `${where}: yatay taşma`).toEqual([])
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).exclude('iframe').analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${where}: axe`).toEqual([])
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
  test(`galeri ve tanıtım ${String(viewport.width)} px: taşma yok, erişilebilir`, async ({ browser, request }, info) => {
    const ctx = await newScreen(browser, { viewport })
    try {
      const page = await ctx.newPage()
      await openThemes(page, await adminToken(request))
      await check(page, 'galeri')
      const chalk = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Chalkboard: open preview' }) })
      await chalk.scrollIntoViewIfNeeded()
      await expect(chalk.locator('[data-frame][data-style="chalk"]')).toBeVisible()
      // Durgun önizlemede silgi örtüsü soruyu kapatmaz.
      expect(await chalk.locator('.d-question').evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none')
      await info.attach('galeri', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })

      await page.getByRole('button', { name: 'Sorla: open preview' }).click()
      const dialog = page.getByRole('dialog', { name: 'Sorla' })
      const scene = page.frameLocator('iframe[src="/theme-scene"]')
      await expect(scene.locator('[data-option-id]')).toHaveCount(4)
      await dialog.getByRole('button', { name: 'Ink' }).click()
      await expect.poll(() => scene.locator('main').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(20, 17, 13)')
      await check(page, 'tanıtım')
      await info.attach('tanitim', { body: await page.screenshot(), contentType: 'image/png' })
      await page.keyboard.press('Escape')
      await expect(page.getByRole('button', { name: 'Sorla: open preview' })).toBeFocused()
    } finally {
      await ctx.close()
    }
  })
}

test('sesli oynatma temanın kendi seslerini çalar; sahne düğmesi sessizdir; durdurunca susar', async ({ browser, request }) => {
  const ctx = await newScreen(browser, { viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(() => {
    const log: string[] = []
    const live = new Set<HTMLMediaElement>()
    // eslint-disable-next-line @typescript-eslint/unbound-method -- her çağrıda `this` verilir
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      return play.call(this).then(() => {
        log.push(this.src)
        live.add(this)
      })
    }
    Object.assign(window, { soundLog: log, sounding: () => [...live].filter((a) => !a.paused).length })
  })
  try {
    const page = await ctx.newPage()
    await openThemes(page, await adminToken(request))
    await page.getByRole('button', { name: 'Space: open preview' }).click()
    const dialog = page.getByRole('dialog', { name: 'Space' })
    const scene = page.frameLocator('iframe[src="/theme-scene"]')
    await expect(scene.locator('[data-option-id]')).toHaveCount(4)
    const sounds = (): Promise<number> => scene.locator('html').evaluate(() => (window as unknown as { soundLog: string[] }).soundLog.length)

    await dialog.getByRole('button', { name: 'Lobby' }).click()
    await expect(scene.locator('main')).toHaveAttribute('data-view', 'lobby')
    await expect(dialog.getByRole('button', { name: 'Lobby' })).toHaveAttribute('aria-pressed', 'true')
    await page.waitForTimeout(1500)
    expect(await sounds()).toBe(0)

    await dialog.getByRole('button', { name: 'Play with sound' }).click()
    await expect.poll(sounds).toBeGreaterThanOrEqual(5)
    await expect(scene.locator('main')).toHaveAttribute('data-view', 'question')
    await expect(scene.locator('[data-verdict="correct"]')).toHaveCount(1, { timeout: 25_000 })
    await dialog.getByRole('button', { name: 'Stop sound' }).click()
    await expect.poll(() => scene.locator('html').evaluate(() => (window as unknown as { sounding: () => number }).sounding())).toBe(0)
  } finally {
    await ctx.close()
  }
})

for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
  test(`düzenleyici yalnızca klavyeyle, ${String(viewport.width)} px: sekmeler, önizleme, kayıt`, async ({ browser, request }, info) => {
    const ctx = await newScreen(browser, { viewport })
    const token = await adminToken(request)
    const name = `Klavye ${uniq()}`
    try {
      const page = await ctx.newPage()
      const tabTo = async (role: 'button' | 'tab' | 'radio' | 'link', target: string): Promise<void> => {
        const el = page.getByRole(role, { name: target, exact: true })
        for (let i = 0; i < 60; i += 1) {
          if (await el.evaluate((n) => n === document.activeElement)) return
          await page.keyboard.press('Tab')
        }
        throw new Error(`klavyeyle ulaşılamadı: ${target}`)
      }
      await openThemes(page, token)
      await tabTo('link', 'New theme')
      await page.keyboard.press('Enter')
      await expect(page.getByLabel(/^Theme name/)).toBeFocused()
      await page.keyboard.type(name)
      const scene = page.frameLocator('iframe[src="/theme-scene"]')
      await expect(scene.locator('[data-option-id]')).toHaveCount(4)
      await check(page, 'renk')
      await info.attach('renk', { body: await page.screenshot(), contentType: 'image/png' })
      await tabTo('button', 'Night')
      await page.keyboard.press('Space')
      await expect.poll(() => scene.locator('main').evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgb(251, 247, 238)')
      await page.getByText('Advanced', { exact: true }).focus()
      await page.keyboard.press('Enter')
      // Yarısı sabit alanın altında kalan düğme "küçük hedef" sayılmasın.
      await page.evaluate(() => {
        window.scrollTo(0, 0)
      })
      await check(page, 'gelişmiş')
      // Kaydırınca ad, Kaydet ve önizleme görünür kalır.
      await page.getByLabel('Highlight', { exact: true }).or(page.getByLabel('Accent', { exact: true })).first().focus()
      await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeInViewport()
      await expect(page.locator('iframe[src="/theme-scene"]')).toBeInViewport({ ratio: 0.9 })
      // Geriye doğru gezerken odak sabit alanın altında kalmaz.
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Shift+Tab')
      expect(
        await page.evaluate(() => {
          const el = document.activeElement
          const r = el?.getBoundingClientRect()
          return el !== null && r !== undefined && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + 4))
        }),
      ).toBe(true)
      await info.attach('gelismis', { body: await page.screenshot(), contentType: 'image/png' })
      await page.getByRole('tab', { name: 'Color' }).focus()
      for (const next of ['Font', 'Images', 'Sound']) {
        await page.keyboard.press('ArrowRight')
        await expect(page.getByRole('tab', { name: next })).toBeFocused()
        await expect(page.getByRole('tab', { name: next })).toHaveAttribute('aria-selected', 'true')
        await check(page, next)
      }
      await expect(page.getByRole('radio')).toHaveCount(5)
      await info.attach('ses', { body: await page.screenshot(), contentType: 'image/png' })
      await page.getByRole('radio', { name: 'Stamp' }).focus()
      await page.keyboard.press('ArrowDown')
      await page.getByLabel(/^Theme name/).focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('heading', { name: 'Themes', exact: true })).toBeVisible()
      await expect(page.getByRole('list', { name: 'My themes' }).getByText(name, { exact: true })).toBeVisible()
    } finally {
      // Diğer testler boş hesap bekler.
      const res = await request.get(`${API}/themes`, { headers: bearer(token) })
      const { data } = (await res.json()) as { data: { id: string; name: string }[] }
      for (const th of data.filter((x) => x.name === name)) await request.delete(`${API}/themes/${th.id}`, { headers: bearer(token) })
      await ctx.close()
    }
  })
}
