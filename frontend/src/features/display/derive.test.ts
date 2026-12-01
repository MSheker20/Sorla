import { describe, expect, it } from 'vitest'

import { ceilSeconds, deriveView, formatClock, groupByOption, isClosing, sortByRank, textTier } from './derive'
import { state, team } from './fixtures'

describe('deriveView', () => {
  it.each([
    ['lobby', 'lobby'],
    ['question_shown', 'question'],
    ['answering', 'question'],
    ['paused', 'question'],
    ['locked', 'question'],
    ['revealed', 'question'],
    ['scoreboard', 'scores'],
    ['stage_results', 'scores'],
    ['finished', 'scores'],
    ['aborted', 'aborted'],
    ['bilinmeyen', 'empty'],
  ])('%s -> %s', (status, expected) => {
    expect(deriveView(state({ status }))).toBe(expected)
  })

  it('oturum yoksa empty', () => {
    const s = state({ status: 'lobby' })
    s.session = null
    expect(deriveView(s)).toBe('empty')
  })
})

describe('yardımcılar', () => {
  it('closing yalnız answering ve ≤ 5000 ms', () => {
    expect(isClosing('answering', 5000)).toBe(true)
    expect(isClosing('answering', 5001)).toBe(false)
    expect(isClosing('paused', 3000)).toBe(false)
    expect(isClosing('answering', null)).toBe(false)
  })

  it('saniye yukarı yuvarlanır, 100 sn üstü m:ss', () => {
    expect(ceilSeconds(200)).toBe(1)
    expect(ceilSeconds(0)).toBe(0)
    expect(formatClock(99)).toBe('99')
    expect(formatClock(125)).toBe('2:05')
  })

  it('sıralama sırayla, eşitte numarayla; girdiyi değiştirmez', () => {
    const input = [team(3, { rank: 2 }), team(2, { rank: 2 }), team(1, { rank: 1 })]
    expect(sortByRank(input).map((t) => t.number)).toEqual([1, 2, 3])
    expect(input.map((t) => t.number)).toEqual([3, 2, 1])
  })

  it('şık gruplaması option_id olmayanı atlar', () => {
    const map = groupByOption([team(1, { option_id: 'oa' }), team(2), team(3, { option_id: 'oa' })])
    expect(map.get('oa')?.map((t) => t.number)).toEqual([1, 3])
    expect(map.size).toBe(1)
  })

  it('metin kademeleri', () => {
    expect(textTier(10, [20, 40, 60])).toBe(0)
    expect(textTier(41, [20, 40, 60])).toBe(2)
    expect(textTier(999, [20, 40, 60])).toBe(3)
  })
})
