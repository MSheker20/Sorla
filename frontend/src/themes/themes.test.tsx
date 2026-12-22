import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { preloadStyles, THEME_STYLES, useThemeStyle, type ThemeStyle } from '.'
import { StyleBackdrop } from './StyleBackdrop'

const files = import.meta.glob<string>('./*/style.css', { query: '?raw', import: 'default', eager: true })
const sheets = new Map(Object.entries(files).map(([path, css]) => [path.split('/')[1] ?? '', css.replace(/\/\*[\s\S]*?\*\//g, '')]))
const packs = [...sheets.keys()]
const cssOf = (style: string): string => sheets.get(style) ?? ''

/** Süslü parantez eşleyerek `at` ile başlayan blokları ayırır: [bloklar, kalan]. */
function cut(css: string, at: RegExp): [string[], string] {
  const blocks: string[] = []
  let rest = css
  for (;;) {
    const m = at.exec(rest)
    if (m === null) return [blocks, rest]
    let depth = 0
    let i = rest.indexOf('{', m.index)
    do {
      if (rest[i] === '{') depth++
      if (rest[i] === '}') depth--
      i++
    } while (depth > 0)
    blocks.push(rest.slice(m.index, i))
    rest = rest.slice(0, m.index) + rest.slice(i)
  }
}

describe('tema stilleri', () => {
  it('her paketin klasörü seçilebilir listede, listedeki her stilin paketi var', () => {
    expect([...packs].sort()).toEqual(THEME_STYLES.filter((s) => s !== 'stamp').sort())
  })

  it('stil dosyaları gerçekten okunur (boş dosya aşağıdaki denetimleri boşa düşürür)', () => {
    for (const style of packs) expect(cssOf(style).length, style).toBeGreaterThan(200)
  })

  it('bilinmeyen stil yüklenmez, stamp kalır', async () => {
    const { result } = renderHook(() => useThemeStyle('neon"]{}'))
    await act(() => Promise.resolve())
    expect(result.current).toBe('stamp')
  })

  it('stamp arka plan çizmez', () => {
    render(<StyleBackdrop style="stamp" />)
    expect(screen.queryByTestId('style-backdrop')).toBeNull()
  })

  it('inmiş pakete geçişte arada stamp görünmez (soru soru değişen tema)', async () => {
    preloadStyles()
    const [a, b] = packs as [ThemeStyle, ThemeStyle]
    const seen: string[] = []
    const { result, rerender } = renderHook(
      ({ style }) => {
        const got = useThemeStyle(style)
        seen.push(got)
        return got
      },
      { initialProps: { style: a } },
    )
    await waitFor(() => {
      expect(result.current).toBe(a)
    })
    const other = renderHook(() => useThemeStyle(b))
    await waitFor(() => {
      expect(other.result.current).toBe(b)
    })
    seen.length = 0
    rerender({ style: b })
    expect(new Set(seen)).toEqual(new Set([b]))
  })

  describe.each(packs)('%s', (style) => {
    it('yüklenince etkin olur', async () => {
      const { result } = renderHook(() => useThemeStyle(style as ThemeStyle))
      await waitFor(() => {
        expect(result.current).toBe(style)
      })
    })

    it('hareket yalnız "Hareketi azalt" kapalıyken; animasyonlar yalnız transform, opacity, stroke-dashoffset', () => {
      const [frames, noFrames] = cut(cssOf(style), /@keyframes/)
      const [, always] = cut(noFrames, /@media \(prefers-reduced-motion: no-preference\)/)
      const moving = [...always.matchAll(/(?<![\w-])(animation(?:-name)?|transition|--dur-[\w-]+)\s*:\s*([^;}]+)/g)].filter((m) => m[2]?.trim() !== 'none')
      expect(moving.map((m) => m[0])).toEqual([])
      const props = new Set(frames.flatMap((f) => [...f.matchAll(/(?:^|[;{\s])([a-z-]+)\s*:/g)].map((m) => m[1])))
      for (const ok of ['transform', 'opacity', 'stroke-dashoffset', 'animation-timing-function']) props.delete(ok)
      expect([...props]).toEqual([])
    })

    it('kurallar yalnız kendi stiline yazılır; şık kimliği ve anlamsal renkler ezilmez', () => {
      const [, css] = cut(cut(cssOf(style), /@keyframes/)[1], /@font-face/)
      const flat = css.replace(/@(media|supports)[^{]*\{/g, '')
      const selectors = [...flat.matchAll(/([^{};]+)\{/g)].map((m) => m[1]?.trim() ?? '')
      for (const s of selectors) expect(s).toContain(`[data-style='${style}']`)
      expect(css).not.toMatch(/--(c-(ok|bad|warn|focus|on-status)|opt-color|opt-on|g-color)\s*:/)
    })
  })
})
