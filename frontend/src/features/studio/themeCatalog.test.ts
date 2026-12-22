import { describe, expect, it } from 'vitest'

import { checkContrast, validColors } from './contrastLogic'
import { makeTheme } from './studioTestUtils'
import { SORLA_COLORS, sorlaColorOf, strongThemes } from './themeCatalog'

describe('hazır temalar (DESIGN §4.1)', () => {
  it('Sorla’nın yedi rengi vardır; renkler geri tanınır', () => {
    expect(SORLA_COLORS).toHaveLength(7)
    expect(new Set(SORLA_COLORS.map((t) => t.id)).size).toBe(7)
    expect(SORLA_COLORS[0].id).toBe('paper')
    for (const c of SORLA_COLORS) expect(sorlaColorOf(c.colors)?.id).toBe(c.id)
    expect(sorlaColorOf({ ...SORLA_COLORS[0].colors, primary: '#123456' })).toBeUndefined()
  })

  it('güçlü temalar stil sırasıyla gelir; ses paketi temaları ve hesabın temaları listelenmez', () => {
    const list = [
      makeTheme('u', 'Sorla Uzay', { system: true, style: 'space' }),
      makeTheme('e', 'Sorla Egzotik', { system: true }),
      makeTheme('b', 'Bizim uzay', { style: 'space' }),
      makeTheme('m', 'Sorla Minimal', { system: true, style: 'minimal' }),
    ]
    expect(strongThemes(list).map((t) => t.id)).toEqual(['m', 'u'])
  })

  it.each(SORLA_COLORS.map((t) => [t.id, t] as const))('%s: S1–S3 ve K4–K6 geçer', (_id, tpl) => {
    const colors = validColors(tpl.colors)
    expect(colors).not.toBeNull()
    if (colors === null) return
    const failed = checkContrast(colors).filter((c) => ['S1', 'S2', 'S3', 'K4', 'K5', 'K6'].includes(c.id) && !c.pass)
    expect(failed.map((c) => `${c.id}:${c.pair?.join('/') ?? ''}:${String(c.ratio ?? c.value)}`)).toEqual([])
  })
})
