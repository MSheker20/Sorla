import { describe, expect, it } from 'vitest'

import { CURRENT, RELEASES, shouldShowWhatsNew } from './changelog'

describe('sürüm notları', () => {
  it('hiç görülmemişse ya da eski sürüm görüldüyse pencere açılır', () => {
    expect(shouldShowWhatsNew(null, '2026.12.2')).toBe(true)
    expect(shouldShowWhatsNew('2026.12.1', '2026.12.2')).toBe(true)
    expect(shouldShowWhatsNew('2026.12.2', '2026.12.2')).toBe(false)
  })

  it('girdiler geçerli, en yeni başta ve TR/EN madde sayısı eşit', () => {
    expect(CURRENT).toBe(RELEASES[0])
    const versions = RELEASES.map((r) => r.version)
    expect(new Set(versions).size).toBe(versions.length)
    for (const r of RELEASES) {
      expect(r.version).toMatch(/^\d{4}\.\d{2}\.\d+$/)
      expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(r.codename).not.toBe('')
      expect(r.items.tr.length).toBeGreaterThan(0)
      expect(r.items.tr.length).toBe(r.items.en.length)
    }
    const dates = RELEASES.map((r) => r.date)
    expect([...dates].sort().reverse()).toEqual(dates)
  })

  it('kod adı aya aittir: aynı ayda tek ad, farklı aylarda farklı ad', () => {
    const pairs = new Set(RELEASES.map((r) => `${r.version.slice(0, 7)} ${r.codename}`))
    expect(pairs.size).toBe(new Set(RELEASES.map((r) => r.version.slice(0, 7))).size)
    expect(pairs.size).toBe(new Set(RELEASES.map((r) => r.codename)).size)
  })
})
