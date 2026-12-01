import { describe, expect, it } from 'vitest'

import { timerAnnouncement } from './announce'

describe('timerAnnouncement', () => {
  it('10 ve 5 saniye eşiklerinde bir kez duyurur', () => {
    expect(timerAnnouncement(11, 10)).toEqual({ kind: 'remaining', seconds: 10 })
    expect(timerAnnouncement(10, 9)).toBeNull()
    expect(timerAnnouncement(6, 5)).toEqual({ kind: 'remaining', seconds: 5 })
    expect(timerAnnouncement(5, 4)).toBeNull()
  })
  it('süre bitince time_up döner', () => {
    expect(timerAnnouncement(1, 0)).toEqual({ kind: 'time_up' })
    expect(timerAnnouncement(0, 0)).toBeNull()
  })
  it('atlayan sayaçta en yüksek geçilen eşik söylenir', () => {
    expect(timerAnnouncement(20, 4)).toEqual({ kind: 'remaining', seconds: 10 })
  })
  it('süre artınca (uzatma) ya da değer yokken sessiz kalır', () => {
    expect(timerAnnouncement(3, 12)).toBeNull()
    expect(timerAnnouncement(null, 5)).toBeNull()
    expect(timerAnnouncement(5, null)).toBeNull()
  })
})
