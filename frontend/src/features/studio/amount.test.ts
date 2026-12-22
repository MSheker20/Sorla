import { describe, expect, it } from 'vitest'

import { amountRule, readAmount, stepAmount } from './amount'

describe('süre ve puan okuma', () => {
  it.each([
    ['90', 90], ['1:30', 90], ['2 dk', 120], ['1,5 dk', 90], ['1.5 min', 90], ['1 dk 30 sn', 90], ['1 min 30 s', 90], ['45 saniye', 45], [' 3DK ', 180],
    ['', null], ['abc', null], ['1:75', null], ['-5', null], ['dk', null],
  ])('süre "%s"', (raw, want) => {
    expect(readAmount('time', raw)).toBe(want)
  })
  it.each([['10', 10], ['1.000 puan', 1000], ['1,000 points', 1000], ['10 000', 10_000], ['1,5', null], ['on', null]])('puan "%s"', (raw, want) => {
    expect(readAmount('points', raw)).toBe(want)
  })
})

it('adımlar yuvarlak değere gider ve sınırda durur', () => {
  const time = amountRule('time', false)
  expect([stepAmount('time', 23, 1, time), stepAmount('time', 60, -1, time), stepAmount('time', 60, 1, time), stepAmount('time', 300, 1, time)]).toEqual([25, 55, 75, 360])
  expect([stepAmount('time', 5, -1, time), stepAmount('time', 3600, 1, time), stepAmount('time', 60, 1, amountRule('time', true))]).toEqual([5, 3600, 60])
  const pts = amountRule('points', false)
  expect([stepAmount('points', 1, 1, pts), stepAmount('points', 5, -1, pts), stepAmount('points', 1000, -1, pts)]).toEqual([5, 1, 950])
})
