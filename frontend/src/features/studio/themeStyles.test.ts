import { describe, expect, it } from 'vitest'

import type { StudioTheme } from '@/api/types'

import { checkContrast } from './contrastLogic'
import { makeTheme } from './studioTestUtils'
import { emptyThemeValues, SOUND_SLOTS } from './themeLogic'
import { applySuggestion, matchesSuggestion, STYLE_SUGGESTIONS } from './themeStyles'

const pack: StudioTheme = makeTheme('p', 'Sorla Kara Tahta', {
  system: true,
  style: 'chalk',
  assets: Object.fromEntries(SOUND_SLOTS.map((s) => [s, { media_id: `m-${s}`, url: `/uploads/${s}.mp3` }])),
})

describe('stil önerileri', () => {
  it.each(Object.entries(STYLE_SUGGESTIONS))('%s paleti bütün kontrast eşiklerini geçer', (_, { colors }) => {
    expect(checkContrast(colors).filter((c) => !c.pass)).toEqual([])
  })

  it('öneri renk, yazı tipi ve sesi yazar; ad ve logo kalır', () => {
    const before = { ...emptyThemeValues(), name: 'Okul', style: 'chalk' as const, assets: { logo: { id: 'l', url: '' } } }
    expect(matchesSuggestion(before, [pack])).toBe(false)
    const after = applySuggestion(before, [pack])
    expect(after).toMatchObject({ name: 'Okul', style: 'chalk', fontFamily: 'nunito', colors: STYLE_SUGGESTIONS.chalk.colors })
    expect(after.assets.logo?.id).toBe('l')
    expect(after.assets.sound_final?.id).toBe('m-sound_final')
    expect(matchesSuggestion(after, [pack])).toBe(true)
  })
})
