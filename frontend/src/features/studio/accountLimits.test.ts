import { describe, expect, it } from 'vitest'

import { daysUntil, formatStorage, parseLimit } from './accountLimits'

describe('hesap sınırları', () => {
  it('yazılan değeri sunucu birimine çevirir, aralık dışını reddeder', () => {
    expect(parseLimit('media_quota_mb', '1,5', 'GB')).toBe(1536)
    expect(parseLimit('media_quota_mb', '0', 'MB')).toBe(0)
    expect(parseLimit('media_quota_mb', '1000', 'GB')).toBeNull()
    expect(parseLimit('media_quota_mb', '-5', 'MB')).toBeNull()
    expect(parseLimit('open_games', '1.5', 'MB')).toBeNull()
    expect(parseLimit('teams_per_game', '1', 'MB')).toBeNull()
    expect(parseLimit('teams_per_game', '', 'MB')).toBeNull()
  })

  it('takvim gününe göre süre hesaplar', () => {
    const late = new Date(2026, 11, 26, 23, 50)
    expect(daysUntil('2026-12-27', late)).toBe(1)
    expect(daysUntil('2026-12-26', late)).toBe(0)
    expect(daysUntil('', late)).toBeNull()
  })

  it('1024 MB ve üstünü GB yazar', () => {
    expect(formatStorage('tr', 1536)).toBe('1,5 GB')
    expect(formatStorage('en', 500)).toBe('500 MB')
  })
})
