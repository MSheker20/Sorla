import { describe, expect, it } from 'vitest'

import { SOUND_SLOTS as DISPLAY_SOUND_SLOTS, slotAssetKey } from '@/features/display/soundSlots'

import { DEFAULT_COLORS, SOUND_SLOTS } from './themeLogic'
import { checkContrast, contrastRatio, hexToOklch, mutedColor, oklabToHex, hexToOklab, suggestFix, validColors } from './contrastLogic'

const base = validColors(DEFAULT_COLORS)

describe('contrastLogic', () => {
  it('oklab gidiş-dönüş hex değerini korur', () => {
    for (const hex of ['#000000', '#ffffff', '#b8431a', '#1f2a44']) expect(oklabToHex(hexToOklab(hex))).toBe(hex)
  })

  it('WCAG oranı bilinen değerleri verir', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1)
  })

  it('varsayılan palet S1–S3 eşiklerini geçer', () => {
    expect(base).not.toBeNull()
    const checks = checkContrast(base as NonNullable<typeof base>)
    expect(checks.filter((c) => c.level === 'required').every((c) => c.pass)).toBe(true)
  })

  it('düşük kontrast S1/S2 hatası verir ve öneri S1–S3\'ü sağlar', () => {
    const c = { ...DEFAULT_COLORS, text: '#b0a898' }
    const colors = validColors(c)
    if (colors === null) throw new Error('geçerli olmalı')
    const failing = checkContrast(colors).filter((k) => k.level === 'required' && !k.pass)
    expect(failing.map((k) => k.id)).toEqual(['S1', 'S2'])
    const fix = failing[0]?.fix
    if (fix === undefined) throw new Error('düzeltme bekleniyordu')
    expect(fix.key).toBe('text')
    const next = suggestFix(colors.text, fix.constraints)
    expect(next).not.toBeNull()
    const after = validColors({ ...c, text: next ?? c.text })
    if (after === null) throw new Error('geçerli olmalı')
    expect(checkContrast(after).filter((k) => k.level === 'required').every((k) => k.pass)).toBe(true)
    // Hue sabit kalır, yalnız L kayar.
    expect(hexToOklch(next ?? '#000000')[2]).toBeCloseTo(hexToOklch(colors.text)[2], 0)
  })

  it('imkânsız kısıtta öneri yok döner', () => {
    expect(suggestFix('#808080', [{ ratio: () => 1, min: 4.5 }])).toBeNull()
  })

  it('soluk metin türetmesi metin ile zemin arasındadır', () => {
    const m = mutedColor('#000000', '#ffffff')
    const l = hexToOklab(m)[0]
    expect(l).toBeGreaterThan(0)
    expect(l).toBeLessThan(1)
  })
})

describe('ses yuvaları', () => {
  it('studio tema anahtarları display yuvalarıyla aynı sırada ve eksiksiz', () => {
    expect([...SOUND_SLOTS]).toEqual(DISPLAY_SOUND_SLOTS.map(slotAssetKey))
  })
})
