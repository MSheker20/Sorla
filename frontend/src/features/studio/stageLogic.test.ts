import { describe, expect, it } from 'vitest'

import { checkStagePlan, emptyRow, moveRow, toStageInputs, type StageRow } from './stageLogic'

function row(quizId: string, questionCount = '', advanceCount = '', carryPoints = false): StageRow {
  return { ...emptyRow(), quizId, questionCount, advanceCount, carryPoints }
}

describe('checkStagePlan', () => {
  it('slices one quiz across consecutive stages with a per-quiz cursor', () => {
    const a = row('q1', '4', '6')
    const b = row('q1')
    const res = checkStagePlan([a, b], { q1: 10 })
    expect(res.errors).toEqual({})
    expect(res.taken).toEqual({ [a.key]: 4, [b.key]: 6 })
  })

  it('keeps cursors separate per quiz', () => {
    const a = row('q1', '3')
    const b = row('q2')
    const c = row('q1')
    const res = checkStagePlan([a, b, c], { q1: 5, q2: 2 })
    expect(res.taken).toEqual({ [a.key]: 3, [b.key]: 2, [c.key]: 2 })
  })

  it.each([
    ['quiz_required', row(''), {}],
    ['count_invalid', row('q1', '0'), { q1: 5 }],
    ['count_invalid', row('q1', 'x'), { q1: 5 }],
    ['slice_overflow', row('q1', '6'), { q1: 5 }],
    ['stage_empty', row('q1'), { q1: 0 }],
  ] as const)('reports %s', (code, r, counts) => {
    expect(checkStagePlan([r], counts).errors[r.key]).toBe(code)
  })

  it('marks a reused quiz with nothing left as empty', () => {
    const a = row('q1')
    const b = row('q1')
    expect(checkStagePlan([a, b], { q1: 3 }).errors[b.key]).toBe('stage_empty')
  })

  it('ignores advance on the last stage but validates it elsewhere', () => {
    const a = row('q1', '1', 'abc')
    const b = row('q1', '', 'abc')
    const res = checkStagePlan([a, b], { q1: 3 })
    expect(res.errors).toEqual({ [a.key]: 'advance_invalid' })
  })
})

describe('toStageInputs', () => {
  it('drops advance and carry on the last stage and carry without advance', () => {
    const out = toStageInputs([row('q1', '2', '', true), row('q1', '', '3', true)])
    expect(out.map((s) => [s.advance_count, s.carry_points, s.question_count])).toEqual([
      [null, false, 2],
      [null, false, null],
    ])
  })

  it('keeps advance and carry on a middle stage', () => {
    const out = toStageInputs([row('q1', '', '4', true), row('q2')])
    expect(out[0]).toMatchObject({ advance_count: 4, carry_points: true })
  })
})

describe('moveRow', () => {
  it('moves and ignores out-of-range targets', () => {
    const rows = [row('a'), row('b'), row('c')]
    expect(moveRow(rows, 0, 2).map((r) => r.quizId)).toEqual(['b', 'c', 'a'])
    expect(moveRow(rows, 0, -1)).toBe(rows)
  })
})
