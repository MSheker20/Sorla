import { expect, test, type Page } from '@playwright/test'

import { adminToken, createQuiz, uniq } from './helpers.ts'

interface Shot {
  nav: string | undefined
  /** `sözde öğe + animasyon adı`; adlar React'in ürettiği kimlik içerir. */
  animations: string[]
}

/** Her görünüm geçişinde çalışan ::view-transition animasyonlarını kaydeder. */
async function recordTransitions(page: Page): Promise<() => Promise<Shot[]>> {
  await page.addInitScript(() => {
    const shots: unknown[] = []
    Object.assign(window, { shots })
    const start = document.startViewTransition.bind(document)
    document.startViewTransition = (arg) => {
      const vt = start(arg)
      void vt.ready.then(
        () =>
          shots.push({
            nav: document.documentElement.dataset.nav,
            animations: document.getAnimations().flatMap((a) => {
              const pseudo = a.effect instanceof KeyframeEffect ? a.effect.pseudoElement : null
              // CSSAnimation olmayanlar React'in kökü gizleyen sıfır süreli kayıtlarıdır.
              return pseudo?.startsWith('::view-transition') && a instanceof CSSAnimation ? [`${pseudo} ${a.animationName}`] : []
            }),
          }),
        () => undefined,
      )
      return vt
    }
  })
  // İlk açılışta `data-nav` yoktur; yalnız gezinmeler sayılır.
  return () => page.evaluate(() => (window as unknown as { shots: Shot[] }).shots.filter((s) => s.nav !== undefined))
}

const has = (shot: Shot | undefined, pattern: RegExp): boolean => shot?.animations.some((a) => pattern.test(a)) ?? false

test('giriş sayfasından ileri ve geri geçiş animasyonlu, yönü doğru', async ({ page }) => {
  const shots = await recordTransitions(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'Studio' }).click()
  await expect(page).toHaveURL(/\/studio\/quizzes$/)
  await expect.poll(async () => (await shots()).length).toBe(1) // yönlendirme ikinci geçiş üretmez
  expect((await shots())[0]).toMatchObject({ nav: 'forward' })
  expect(has((await shots())[0], /new\(.+ page-in$/)).toBe(true)
  expect(has((await shots())[0], /old\(.+ page-out$/)).toBe(true)

  // Tarayıcının geri tuşu anında döner (React popstate'te geçişi atlar), sayfa yine çizilir.
  await page.goBack()
  await expect(page.getByRole('link', { name: 'Studio' })).toBeVisible()
  await expect(page).toHaveURL(/\/$/)

  await page.locator('a[href="/changelog"]').click()
  await page.locator('a[href="/"]').click()
  await expect(page.getByRole('link', { name: 'Studio' })).toBeVisible()
  await expect.poll(async () => (await shots()).at(-1)?.nav).toBe('back')
})

test('/studio doğrudan açılınca geri tuşu önceki sayfaya döner', async ({ page }) => {
  await page.goto('/changelog')
  await page.goto('/studio')
  await expect(page).toHaveURL(/\/studio\/quizzes$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/changelog$/)
})

test('stüdyo: kart başlığı düzenleyiciye büyür, menü yerinde kalır', async ({ page, request }) => {
  const title = `Morph ${uniq()}`
  await createQuiz(request, title)
  const token = await adminToken(request)
  const shots = await recordTransitions(page)
  await page.goto('/')
  await page.evaluate((t) => {
    sessionStorage.setItem('sorla.session.admin', JSON.stringify({ token: t, gameId: null }))
  }, token)
  await page.goto('/studio/quizzes')
  await page.locator('aside').evaluate((el) => {
    el.dataset.kept = 'yes'
  })
  await page.getByRole('link', { name: title }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect.poll(async () => (await shots()).length).toBe(1)
  expect(has((await shots())[0], /group\(quiz-/)).toBe(true)
  await expect(page.locator('aside')).toHaveAttribute('data-kept', 'yes')

  await page.getByRole('navigation', { name: 'Studio' }).getByRole('link', { name: 'Themes' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Themes' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0) // önceki geçiş bitsin
  await page.getByRole('button', { name: /^New theme from template/ }).first().click()
  await expect.poll(async () => has((await shots()).at(-1), /group\(theme-/)).toBe(true)
  await expect(page.getByLabel(/^Theme name/)).toBeFocused()
})

test('hareketi azalt açıkken geçiş animasyonu yok', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const shots = await recordTransitions(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'Studio' }).click()
  await expect(page).toHaveURL(/\/studio\/quizzes$/)
  await page.goBack()
  await page.locator('a[href="/play"]').click()
  await expect(page.locator('#play-input')).toBeVisible()
  expect((await shots()).flatMap((s) => s.animations)).toEqual([])
})
