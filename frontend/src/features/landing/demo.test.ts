import { describe, expect, it } from 'vitest'

import { demoReducer, INITIAL, isCorrect, secondsLeft, standings, type DemoState } from './demo'

function run(state: DemoState, ticks: number, paused = false): DemoState {
  let next = state
  for (let i = 0; i < ticks; i++) next = demoReducer(next, { type: 'tick', paused })
  return next
}

describe('açılış sayfası canlı sahnesi', () => {
  it('ziyaretçi basmazsa kendi cevaplar ve üç sorudan sonra başa döner', () => {
    expect(run(INITIAL, 9)).toMatchObject({ phase: 'lock', picked: 2, byVisitor: false })
    expect(run(INITIAL, 11).phase).toBe('reveal')
    expect(run(INITIAL, 17).phase).toBe('score')
    expect(run(INITIAL, 24)).toMatchObject({ phase: 'ask', question: 1, score: 10, picked: null })
    expect(run(INITIAL, 72)).toEqual(INITIAL)
  })

  it('ziyaretçinin doğru cevabı puan getirir ve onu öne geçirir', () => {
    const pressed = demoReducer(INITIAL, { type: 'press', option: 2 })
    expect(pressed).toMatchObject({ phase: 'lock', byVisitor: true })
    expect(isCorrect(pressed)).toBe(true)
    const score = run(pressed, 2 + 6 + 1)
    expect(standings(score).find((s) => s.team.id === 'you')).toMatchObject({ score: 10, rank: 0 })
  })

  it('yanlış cevap puan getirmez, ikinci basış sayılmaz', () => {
    const pressed = demoReducer(demoReducer(INITIAL, { type: 'press', option: 0 }), { type: 'press', option: 2 })
    expect(pressed.picked).toBe(0)
    expect(standings(run(pressed, 9)).find((s) => s.team.id === 'you')).toMatchObject({ score: 0 })
  })

  it('durdurulunca soru bekler; basılan şıkkın cevabı yine açılır', () => {
    expect(run(INITIAL, 20, true)).toEqual(INITIAL)
    expect(run(demoReducer(INITIAL, { type: 'press', option: 1 }), 20, true)).toMatchObject({ phase: 'reveal', tick: 0 })
  })

  it('sıralar tekrarsızdır ve süre geri sayar', () => {
    for (let i = 0; i < 72; i++) {
      const ranks = standings(run(INITIAL, i)).map((s) => s.rank)
      expect([...ranks].sort()).toEqual([0, 1, 2, 3])
    }
    expect(secondsLeft(INITIAL)).toBe(6)
    expect(secondsLeft(run(INITIAL, 4))).toBe(4)
  })
})
