import { describe, expect, it } from 'vitest'

import { checkContrast, validColors } from './contrastLogic'
import { THEME_TEMPLATES } from './themeTemplates'

describe('tema şablonları (DESIGN §4.1)', () => {
  it('sekiz şablon vardır ve kimlikleri benzersizdir', () => {
    expect(THEME_TEMPLATES).toHaveLength(8)
    expect(new Set(THEME_TEMPLATES.map((t) => t.id)).size).toBe(8)
    expect(THEME_TEMPLATES[0]?.id).toBe('paper')
  })

  it.each(THEME_TEMPLATES.map((t) => [t.id, t] as const))('%s: S1–S3 ve K4–K6 geçer', (_id, tpl) => {
    const colors = validColors(tpl.colors)
    expect(colors).not.toBeNull()
    if (colors === null) return
    const failed = checkContrast(colors).filter((c) => ['S1', 'S2', 'S3', 'K4', 'K5', 'K6'].includes(c.id) && !c.pass)
    expect(failed.map((c) => `${c.id}:${c.pair?.join('/') ?? ''}:${String(c.ratio ?? c.value)}`)).toEqual([])
  })
})
