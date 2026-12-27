import { describe, expect, it } from 'vitest'

import type { FinalView, HostState } from '@/api/types'

import { answerProgress, availableControls, canTeamAnswer, formatClock, isAnswerCorrect, nextFinalView, pickText, secondaryActions, shortcutFor } from './hostLogic'
import { makeQuestion, makeState, makeTeam, makeSummary } from './hostFixtures'

const ids = (status: string, withNext = true): string[] => {
  const s = makeState(status)
  if (!withNext) delete s.next_question
  return availableControls(s).map((c) => c.id)
}

describe('availableControls (PC §4.3)', () => {
  it('her durumda yalnız tablodaki geçişleri verir', () => {
    expect(ids('lobby')).toEqual(['show_question'])
    expect(ids('question_shown')).toEqual(['start_timer'])
    expect(ids('answering')).toEqual(['close', 'pause', 'reveal'])
    expect(ids('paused')).toEqual(['resume', 'close', 'reveal'])
    expect(ids('locked')).toEqual(['reveal', 'reopen'])
    expect(ids('revealed')).toEqual(['show_scoreboard', 'show_question', 'end_stage'])
    expect(ids('scoreboard')).toEqual(['show_question', 'end_stage'])
    expect(ids('stage_results')).toEqual(['finalize', 'reopen_stage'])
  })

  it('eşitlik turu (PC §4.3): havuz varsa start_tiebreak birincil, tur oynandıysa reopen_stage yok, tur sorusundan yalnız sonuçlara', () => {
    const tied = (tiebreak: { rounds_played: number; questions_left: number } | null) =>
      availableControls(
        makeState('stage_results', { results: { ranking: [], tie: { rank: 2, team_ids: ['a', 'b'], slots: 1 }, tiebreak, questions: [] } }),
      ).map((c) => `${c.id}${c.primary ? '*' : ''}`)
    expect(tied({ rounds_played: 0, questions_left: 2 })).toEqual(['start_tiebreak*', 'finalize', 'reopen_stage'])
    expect(tied({ rounds_played: 1, questions_left: 0 })).toEqual(['finalize*'])
    expect(tied(null)).toEqual(['finalize*', 'reopen_stage'])
    const round = makeState('revealed')
    if (round.question) round.question.tiebreak_team_ids = ['a', 'b']
    expect(availableControls(round).map((c) => c.id)).toEqual(['end_stage'])
  })

  it('sonraki soru yoksa show_question sunulmaz ve etabı bitir birincil olur', () => {
    expect(ids('scoreboard', false)).toEqual(['end_stage'])
    expect(ids('revealed', false)).not.toContain('show_question')
  })

  it('etapsız oyunda bitiş tek eylemdir: son soruda birincil, soru kaldıysa ikincil', () => {
    const single = (status: string, withNext = true) => {
      const s = makeState(status)
      if (s.session) s.session.stage_count = 1
      if (!withNext) delete s.next_question
      return s
    }
    const list = (status: string, withNext = true): string[] =>
      availableControls(single(status, withNext)).map((c) => `${c.id}${c.primary ? '*' : ''}`)
    expect(list('revealed')).toEqual(['show_scoreboard*', 'show_question', 'end_game'])
    expect(list('scoreboard')).toEqual(['show_question*', 'end_game'])
    expect(list('revealed', false)).toEqual(['end_game*', 'show_scoreboard'])
    expect(list('scoreboard', false)).toEqual(['end_game*'])
    expect(secondaryActions(single('revealed', false))).toEqual([{ id: 'show_scoreboard', prominent: true }])
    // Eşitlik turu sorusu oyunu bitirmez, sonuçlara döner.
    const round = single('revealed', false)
    if (round.question) round.question.tiebreak_team_ids = ['a', 'b']
    expect(availableControls(round).map((c) => c.id)).toEqual(['end_stage'])
  })

  it('sonlu durumlarda ve oturum yokken eylem yoktur', () => {
    expect(ids('finished')).toEqual([])
    expect(ids('aborted')).toEqual([])
    expect(availableControls(makeState('lobby', { session: null }))).toEqual([])
  })

  it('oyun bitince özet adımları: podyum → bulgular → podyum', () => {
    const at = (final_view: FinalView): HostState => {
      const st = makeState('finished', { summary: makeSummary() })
      if (st.session) st.session.final_view = final_view
      return st
    }
    expect(availableControls(at('podium'))).toEqual([{ id: 'set_final_view', primary: true }])
    expect((['podium', 'hardest', 'fastest', 'streak'] as const).map((v) => nextFinalView(at(v)))).toEqual(['hardest', 'fastest', 'streak', 'podium'])
    expect(availableControls(makeState('finished', { summary: makeSummary({ views: [] }) }))).toEqual([])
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
    expect(slideIds('lobby')).toEqual(['show_slide', 'show_question'])
    expect(slideIds('revealed')).toEqual(['show_scoreboard', 'show_slide', 'show_question', 'end_stage'])
    expect(slideIds('scoreboard')).toEqual(['show_slide', 'show_question', 'end_stage'])
    expect(slideIds('slide_shown')).toEqual(['show_slide', 'show_question', 'end_stage'])
    expect(ids('slide_shown')).toEqual(['show_question', 'end_stage'])
    expect(availableControls(makeState('scoreboard', { next_slide })).find((c) => c.primary)?.id).toBe('show_slide')
    expect(shortcutFor(makeState('slide_shown', { next_slide }), 'n')).toEqual({ kind: 'control', id: 'show_question' })
  })
})

describe('kısayollar ve ikincil eylemler', () => {
  const id = (status: string, key: string): string | null => {
    const a = shortcutFor(makeState(status), key)
    return a === null ? null : a.kind === 'control' ? a.id : a.kind
  }
  it('Boşluk her durumda birincil eylemdir; harf yalnız o an izinli geçişe bağlanır', () => {
    for (const s of ['lobby', 'question_shown', 'answering', 'paused', 'locked', 'revealed', 'scoreboard', 'stage_results']) expect(id(s, ' ')).toBe('primary')
    expect(id('finished', ' ')).toBeNull()
    expect(id('answering', 'p')).toBe('pause')
    expect(id('paused', 'P')).toBe('resume')
    expect(id('answering', 'l')).toBe('close')
    expect(id('lobby', 'l')).toBeNull()
    expect(id('answering', '+')).toBe('add_time')
    expect(id('question_shown', '+')).toBeNull()
    expect(id('locked', 'o')).toBe('reopen')
    expect(id('revealed', 'n')).toBe('show_question')
    expect(id('scoreboard', 'e')).toBe('end_stage')
    expect(id('stage_results', 'g')).toBe('reopen_stage')
    expect(id('answering', 'x')).toBeNull()
  })
  it('birincil ve iptal ikinciller arasında yoktur; çubuğa çıkacaklar işaretlidir', () => {
    const list = (status: string): string[] => secondaryActions(makeState(status)).map((a) => `${a.id}${String(a.seconds ?? '')}${a.prominent ? '*' : ''}`)
    expect(list('answering')).toEqual(['pause*', 'add_time10*', 'add_time30', 'add_time60', 'reveal'])
    expect(list('locked')).toEqual(['reopen*'])
    expect(list('lobby')).toEqual([])
  })
})

describe('cevap durumu', () => {
  const answered = (n: number) => makeTeam(n, { answer: { option_id: 'opt-b', source: 'host', accepted_at: '', response_ms: null }, question_delta: 0 })
  it('çekilen grup ve eşitlik turunda izleyen grup sayılmaz', () => {
    const teams = [answered(1), makeTeam(2), makeTeam(3, { status: 'withdrawn' })]
    expect(answerProgress(makeState('answering', { teams }))).toEqual({ answered: 1, total: 2 })
    const tie = makeState('answering', { teams, question: makeQuestion({ tiebreak_team_ids: ['team-id-2'] }) })
    expect(answerProgress(tie)).toEqual({ answered: 0, total: 1 })
    expect(canTeamAnswer(tie, teams[0] as (typeof teams)[number])).toBe(false)
  })
  it('telefonu kopan grup beklenmez; cevap verdiyse ya da cevabı host giriyorsa sayılır', () => {
    const teams = [answered(1), makeTeam(2, { offline: true }), { ...answered(3), offline: true }]
    expect(answerProgress(makeState('answering', { teams, question: makeQuestion({ answer_mode: 'both' }) }))).toEqual({ answered: 2, total: 2 })
    expect(answerProgress(makeState('answering', { teams, question: makeQuestion({ answer_mode: 'host' }) }))).toEqual({ answered: 2, total: 3 })
  })
  it('şıklı soruda doğru şık, değer tahmininde puan alan cevap doğrudur', () => {
    expect(isAnswerCorrect(makeQuestion(), answered(1))).toBe(true)
    expect(isAnswerCorrect(makeQuestion({ type: 'numeric', options: [] }), answered(1))).toBe(false)
    expect(isAnswerCorrect(makeQuestion({ type: 'numeric', options: [] }), { ...answered(1), question_delta: 10 })).toBe(true)
  })
})
