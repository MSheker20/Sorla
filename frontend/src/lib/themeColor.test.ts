import { afterEach, describe, expect, it } from 'vitest'

import { syncThemeColor } from './themeColor'

const metas = (): HTMLMetaElement[] => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]

describe('syncThemeColor', () => {
  afterEach(() => {
    for (const m of metas()) m.remove()
    document.body.removeAttribute('style')
  })

  it('açık ve koyu etiketleri, zeminin rengini taşıyan tek etikete indirir', () => {
    for (const scheme of ['light', 'dark']) {
      const meta = document.createElement('meta')
      meta.name = 'theme-color'
      meta.media = `(prefers-color-scheme: ${scheme})`
      document.head.append(meta)
    }
    document.body.style.backgroundColor = 'rgb(1, 2, 3)'
    syncThemeColor()
    expect(metas().map((m) => [m.content, m.hasAttribute('media')])).toEqual([['rgb(1, 2, 3)', false]])
  })
})
