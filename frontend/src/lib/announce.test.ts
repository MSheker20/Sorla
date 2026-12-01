import { describe, expect, it } from 'vitest'

import { timerAnnouncement, trackTimerAnnouncement, type TimerAnnouncement } from './announce'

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

describe('trackTimerAnnouncement (soru başına söylenmiş eşikler)', () => {
  it('11→10→11→10 sıçramasında 10 sn eşiği yalnız bir kez söylenir', () => {
    let spoken: readonly number[] = []
    const said: Array<TimerAnnouncement | null> = []
    for (const [prev, now] of [
      [11, 10],
      [10, 11],
      [11, 10],
    ] as const) {
      const step = trackTimerAnnouncement(spoken, prev, now)
      spoken = step.spoken
      said.push(step.announcement)
    }
    expect(said).toEqual([{ kind: 'remaining', seconds: 10 }, null, null])
  })

  it('1 sn\'lik sıçrama eşiği temizlemez; daha büyük artış (uzatma) temizler', () => {
    const first = trackTimerAnnouncement([], 11, 10)
    expect(first.spoken).toContain(10)
    expect(trackTimerAnnouncement(first.spoken, 10, 11).spoken).toContain(10)
    const extended = trackTimerAnnouncement(first.spoken, 10, 30)
    expect(extended.spoken).not.toContain(10)
    expect(trackTimerAnnouncement(extended.spoken, 11, 10).announcement).toEqual({ kind: 'remaining', seconds: 10 })
  })

  it('uzatma yalnız yeni değerin altında kalan eşikleri açar; yukarıdakiler söylenmiş kalır', () => {
    // 10 ve 5 söylenmiş; süre 8 sn\'ye uzatıldı: 5 yeniden duyurulabilir, 10 değil.
    const spoken = trackTimerAnnouncement(trackTimerAnnouncement([], 11, 10).spoken, 6, 5).spoken
    const after = trackTimerAnnouncement(spoken, 5, 8).spoken
    expect(after).toContain(10)
    expect(after).not.toContain(5)
  })

  it('süre doldu bir kez söylenir; uzatmadan sonra yeniden söylenebilir', () => {
    const done = trackTimerAnnouncement([], 1, 0)
    expect(done.announcement).toEqual({ kind: 'time_up' })
    expect(trackTimerAnnouncement(done.spoken, 1, 0).announcement).toBeNull()
    const reopened = trackTimerAnnouncement(done.spoken, 0, 20)
    expect(trackTimerAnnouncement(reopened.spoken, 1, 0).announcement).toEqual({ kind: 'time_up' })
  })

  it('atlayan sayaçta geçilen tüm eşikler söylenmiş sayılır', () => {
    const jump = trackTimerAnnouncement([], 20, 4)
    expect(jump.announcement).toEqual({ kind: 'remaining', seconds: 10 })
    expect(trackTimerAnnouncement(jump.spoken, 6, 5).announcement).toBeNull()
  })

  it('değer yokken sessizdir ve kümeyi değiştirmez', () => {
    const spoken = [10]
    expect(trackTimerAnnouncement(spoken, null, 5)).toEqual({ announcement: null, spoken })
    expect(trackTimerAnnouncement(spoken, 5, null)).toEqual({ announcement: null, spoken })
  })
})
