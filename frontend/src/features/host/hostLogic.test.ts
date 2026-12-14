import { describe, expect, it } from 'vitest'

import { availableControls, formatClock, pickText, shortcutFor } from './hostLogic'
import { makeState } from './hostFixtures'

const ids = (status: string, withNext = true): string[] => {
  const s = makeState(status)
  if (!withNext) delete s.next_question
  return availableControls(s).map((c) => c.id)
}

describe('availableControls (PC §4.3)', () => {
  it('her durumda yalnız tablodaki geçişleri verir', () => {
    expect(ids('lobby')).toEqual(['show_question', 'abort'])
    expect(ids('question_shown')).toEqual(['start_timer', 'skip', 'abort'])
    expect(ids('answering')).toEqual(['close', 'pause', 'reveal', 'skip', 'abort'])
    expect(ids('paused')).toEqual(['resume', 'close', 'reveal', 'skip', 'abort'])
    expect(ids('locked')).toEqual(['reveal', 'reopen', 'skip', 'abort'])
    expect(ids('revealed')).toEqual(['show_scoreboard', 'show_question', 'end_stage', 'abort'])
    expect(ids('scoreboard')).toEqual(['show_question', 'end_stage', 'abort'])
    expect(ids('stage_results')).toEqual(['finalize', 'reopen_stage', 'abort'])
  })

  it('eşitlik turu (PC §4.3): havuz varsa start_tiebreak birincil, tur oynandıysa reopen_stage yok, tur sorusundan yalnız sonuçlara', () => {
    const tied = (tiebreak: { rounds_played: number; questions_left: number } | null) =>
      availableControls(
        makeState('stage_results', { results: { ranking: [], tie: { rank: 2, team_ids: ['a', 'b'], slots: 1 }, tiebreak } }),
      ).map((c) => `${c.id}${c.primary ? '*' : ''}`)
    expect(tied({ rounds_played: 0, questions_left: 2 })).toEqual(['start_tiebreak*', 'finalize', 'reopen_stage', 'abort'])
    expect(tied({ rounds_played: 1, questions_left: 0 })).toEqual(['finalize*', 'abort'])
    expect(tied(null)).toEqual(['finalize*', 'reopen_stage', 'abort'])
    const round = makeState('revealed')
    if (round.question) round.question.tiebreak_team_ids = ['a', 'b']
    expect(availableControls(round).map((c) => c.id)).toEqual(['end_stage', 'abort'])
  })

  it('sonraki soru yoksa show_question sunulmaz ve etabı bitir birincil olur', () => {
    expect(ids('scoreboard', false)).toEqual(['end_stage', 'abort'])
    expect(ids('revealed', false)).not.toContain('show_question')
  })

  it('sonlu durumlarda ve oturum yokken eylem yoktur', () => {
    expect(ids('finished')).toEqual([])
    expect(ids('aborted')).toEqual([])
    expect(availableControls(makeState('lobby', { session: null }))).toEqual([])
  })

  it('her durumda en çok bir birincil eylem vardır', () => {
    for (const s of ['lobby', 'question_shown', 'answering', 'paused', 'locked', 'revealed', 'scoreboard', 'stage_results']) {
      expect(availableControls(makeState(s)).filter((c) => c.primary)).toHaveLength(1)
    }
  })
})

describe('yardımcılar', () => {
  it('pickText sırayla dil dener, yoksa dolu değere düşer', () => {
    expect(pickText({ tr: 'a', en: 'b' }, ['en'])).toBe('b')
    expect(pickText({ tr: '', en: 'b' }, ['tr'])).toBe('b')
    expect(pickText(null, ['tr'])).toBe('')
  })
  it('formatClock yukarı yuvarlar', () => {
    expect(formatClock(27_001)).toBe('00:28')
    expect(formatClock(-5)).toBe('00:00')
  })
})

describe('pickText varsayılan dil sırası', () => {
  it('istenen dil boşsa sıradaki dolu dilden alır', () => {
    expect(pickText({ tr: '', en: 'Hello', de: 'Hallo' }, ['tr', 'en'])).toBe('Hello')
    expect(pickText({ tr: '', en: 'Hello' }, ['en', 'tr'])).toBe('Hello')
  })
})

describe('ara slayt', () => {
  const next_slide = { id: 'sl', title: { tr: 'Ara' } }
  const slideIds = (status: string): string[] => availableControls(makeState(status, { next_slide })).map((c) => c.id)
  it('sıradaki slayt varsa İleri önce slaytı açar, soruya geçiş atlama olarak kalır', () => {
    expect(slideIds('lobby')).toEqual(['show_slide', 'show_question', 'abort'])
    expect(slideIds('revealed')).toEqual(['show_scoreboard', 'show_slide', 'show_question', 'end_stage', 'abort'])
    expect(slideIds('scoreboard')).toEqual(['show_slide', 'show_question', 'end_stage', 'abort'])
    expect(slideIds('slide_shown')).toEqual(['show_slide', 'show_question', 'end_stage', 'abort'])
    expect(ids('slide_shown')).toEqual(['show_question', 'end_stage', 'abort'])
    expect(shortcutFor(makeState('scoreboard', { next_slide }), ' ')).toEqual({ kind: 'control', id: 'show_slide' })
    expect(shortcutFor(makeState('slide_shown'), ' ')).toEqual({ kind: 'control', id: 'show_question' })
    expect(shortcutFor(makeState('slide_shown', { next_slide }), 'n')).toEqual({ kind: 'control', id: 'show_question' })
  })
})
