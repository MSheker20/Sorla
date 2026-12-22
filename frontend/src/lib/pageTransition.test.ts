import { createMemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { isBack, trackNavigation } from './pageTransition'

afterEach(() => {
  delete document.documentElement.dataset.nav
  vi.restoreAllMocks()
})

describe('sayfa geçişi yönü', () => {
  it.each([
    ['/', '/studio/quizzes', false],
    ['/studio/quizzes/1', '/studio/quizzes', true], // "‹ Quizler" bağlantısı
    ['/changelog', '/', true],
    ['/studio/quizzes', '/studio/quizzes-x', false],
  ])('%s → %s: geri=%s', (from, to, back) => {
    expect(isBack(from, to)).toBe(back)
  })

  it('yalnız yol değişince yazar; geç gelen paket hareketi kapatır', async () => {
    let load: () => void = () => undefined
    const router = createMemoryRouter([
      { path: '/' },
      { path: '/a' },
      {
        path: '/slow',
        loader: () =>
          new Promise<null>((resolve) => {
            load = () => {
              resolve(null)
            }
          }),
      },
    ])
    trackNavigation(router)
    const nav = (): string | undefined => document.documentElement.dataset.nav
    await router.navigate('/?q=x')
    expect(nav()).toBeUndefined()
    await router.navigate('/a')
    expect(nav()).toBe('forward')
    await router.navigate('/')
    expect(nav()).toBe('back')

    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const done = router.navigate('/slow')
    now.mockReturnValue(1301)
    load()
    await done
    expect(nav()).toBe('none')
  })
})
