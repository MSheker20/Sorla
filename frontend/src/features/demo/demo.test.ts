import { afterEach, describe, expect, it, vi } from 'vitest'

import { getSession, setSession } from '@/api/session'
import type { HostState, HostTeam } from '@/api/types'

import { endDemo } from './demoApi'
import { phoneStatus } from './phoneStatus'
import { botMayAnswer, botSkill, pickOption, pickValue } from './useBots'

const options = [
  { id: 'a', label: 'A', is_correct: true },
  { id: 'b', label: 'B', is_correct: false },
]

describe('pickOption', () => {
  it('beceriye göre doğru ya da yanlış şık seçer', () => {
    expect(pickOption(options, 0.9, () => 0.5)).toBe('a')
    expect(pickOption(options, 0.3, () => 0.5)).toBe('b')
  })
  it('yanlış şık yoksa eldekini seçer, şık yoksa null', () => {
    expect(pickOption(options.slice(0, 1), 0, () => 0.5)).toBe('a')
    expect(pickOption([], 1, () => 0.5)).toBeNull()
  })
})

describe('botSkill ve pickValue', () => {
  it('beceri 2 grupta da 40 grupta da 0,9 ile 0,35 arasına yayılır', () => {
    for (const n of [2, 4, 40]) {
      expect(botSkill(0, n)).toBe(0.9)
      expect(botSkill(n - 1, n)).toBeCloseTo(0.35)
      expect(botSkill(1, n)).toBeLessThan(0.9)
    }
  })
  it.each([
    [1923, 0.35, 1, 2298],
    [1923, 0.9, 1, 1981],
    [3.14, 0.5, 0, 2.67],
    [2, 0.35, 0, 0],
    [0, 0.5, 1, 3],
    [-10, 0.5, 0, -13],
    [1e15, 0.35, 1, 1e15],
  ])('doğru %d, beceri %d, zar %d: %d', (correct, skill, dice, want) => {
    expect(pickValue(correct, skill, () => dice)).toBe(want)
  })
})

describe('botMayAnswer', () => {
  const state = (over: object, tie: string[] | null = null): HostState =>
    ({ session: { status: 'answering' }, question: { tiebreak_team_ids: tie }, teams: [{ id: 't1', status: 'active', answer: null, connected_devices: 1, ...over }] }) as unknown as HostState
  it.each<[string, HostState, boolean]>([
    ['sırası var', state({}), true],
    ['cevap vermiş', state({ answer: {} }), false],
    ['gerçek telefon da katılmış', state({ connected_devices: 2 }), false],
    ['çekilmiş', state({ status: 'withdrawn' }), false],
    ['eşitlik turunda değil', state({}, ['t2']), false],
    ['eşitlik turunda', state({}, ['t1']), true],
    ['elenmiş, etapta yok', state({ id: 't9' }), false],
  ])('%s', (_name, s, want) => {
    expect(botMayAnswer(s, 't1')).toBe(want)
  })
})

describe('phoneStatus', () => {
  const at = (status: string, option: string | null): string => {
    const state = { session: { status }, question: { options } } as unknown as HostState
    const team = { id: 't1', answer: option === null ? null : { option_id: option } } as unknown as HostTeam
    const s = phoneStatus(state, team, 'tr')
    return s.key === 'answered' ? s.label : s.key
  }
  it.each([
    ['question_shown', null, 'waiting'],
    ['answering', null, 'thinking'],
    ['answering', 'b', 'B'],
    ['locked', 'b', 'B'],
    ['locked', null, 'missed'],
    ['revealed', 'a', 'correct'],
    ['revealed', 'b', 'wrong'],
    ['revealed', null, 'missed'],
    ['scoreboard', 'b', 'waiting'],
    ['stage_results', 'b', 'waiting'],
    ['finished', 'b', 'waiting'],
  ])('%s, cevap %s: %s', (status, option, want) => {
    expect(at(status, option)).toBe(want)
  })

  const show = (status: string, question: object, team: object = {}): string => {
    const s = phoneStatus({ session: { status }, question: { options, ...question } } as unknown as HostState, { id: 't1', answer: null, question_delta: 0, ...team } as unknown as HostTeam, 'tr')
    return s.key === 'answered' ? s.label : s.key
  }
  it('sayı tahmininde yazılan sayı, sonra puan alıp almadığı görünür', () => {
    const answer = { option_id: null, value: 2.5 }
    expect(show('locked', { type: 'numeric', options: [] }, { answer })).toBe('2,5')
    expect(show('revealed', { type: 'numeric', options: [] }, { answer, question_delta: 10 })).toBe('correct')
    expect(show('revealed', { type: 'numeric', options: [] }, { answer })).toBe('wrong')
  })
  it('karşılaştırmada oy, sonra seçtiği tarafın sonucu görünür; berabereyken oy kalır', () => {
    const versus = (winner: string | null): object => ({ type: 'versus', versus: { match_id: 'm1', matches: [{ id: 'm1', winner_entry_id: winner }] } })
    const answer = { option_id: 'a' }
    expect(show('answering', versus(null), { answer })).toBe('A')
    expect(show('revealed', versus('a'), { answer })).toBe('side_won')
    expect(show('revealed', versus('b'), { answer })).toBe('side_lost')
    expect(show('revealed', versus(null), { answer })).toBe('A')
  })
  it('cevabı sunucunun girdiği soru ve eşitlik turu dışındaki grup', () => {
    expect(show('answering', { answer_mode: 'host' })).toBe('by_host')
    expect(show('answering', { tiebreak_team_ids: ['t2'] })).toBe('waiting')
  })
})

describe('endDemo', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    sessionStorage.clear()
  })
  it('yalnız bu sekmenin demosunu siler, yönetici oturumuna dokunmaz', () => {
    const fetch = vi.fn(() => Promise.resolve(new Response('{"success":true,"data":{}}')))
    vi.stubGlobal('fetch', fetch)
    setSession('admin', 'a')
    setSession('host', 'h', 'g2')
    endDemo('g1')
    expect(fetch).not.toHaveBeenCalled()
    expect(getSession('host')).not.toBeNull()

    endDemo('g2')
    expect(fetch).toHaveBeenCalledWith('/api/v1/demo', expect.objectContaining({ method: 'DELETE', keepalive: true }))
    expect(getSession('host')).toBeNull()
    expect(getSession('admin')).not.toBeNull()
  })
})
