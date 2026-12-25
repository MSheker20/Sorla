import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HostState } from '@/api/types'

import * as api from './demoApi'
import { useBots } from './useBots'

vi.mock('./demoApi', () => ({
  joinBot: vi.fn((_pin: string, name: string) => Promise.resolve({ team_id: name, token: `tok-${name}` })),
  answerBot: vi.fn(() => Promise.resolve()),
  voteBot: vi.fn(() => Promise.resolve()),
  pingBot: vi.fn(() => Promise.resolve()),
}))

const NAMES = ['t1', 't2']
const NONE: api.Bot[] = []
const READY: api.Bot[] = NAMES.map((id) => ({ team_id: id, token: `tok-${id}` }))

const make = (question: object, over: { pin?: string; limitMs?: number } = {}): HostState =>
  ({
    server_now: '2026-12-25T10:00:00.000Z',
    game: over.pin === undefined ? {} : { pin: over.pin },
    session: { status: 'answering', deadline_at: new Date(Date.parse('2026-12-25T10:00:00Z') + (over.limitMs ?? 20_000)).toISOString() },
    question: { sq_id: 's1', type: 'multiple_choice', answer_mode: 'players', tiebreak_team_ids: null, options: [{ id: 'a', is_correct: true }, { id: 'b', is_correct: false }], ...question },
    teams: NAMES.map((id) => ({ id, status: 'active', answer: null, connected_devices: 1 })),
  }) as unknown as HostState

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useBots', () => {
  it('quiz demosunda PIN ile katılır, sonra şık seçer', async () => {
    renderHook(() => {
      useBots(make({}, { pin: '123456' }), NONE, NAMES)
    })
    await act(() => vi.advanceTimersByTimeAsync(0))
    await act(() => vi.advanceTimersByTimeAsync(9_000))
    expect(vi.mocked(api.joinBot).mock.calls).toEqual([['123456', 't1'], ['123456', 't2']])
    expect(api.answerBot).toHaveBeenCalledTimes(2)
    expect(api.answerBot).toHaveBeenCalledWith('tok-t1', 's1', expect.stringMatching(/^[ab]$/))
  })

  it('yarışmanın hazır grupları yeniden katılmaz; sayı tahmini gönderir', async () => {
    renderHook(() => {
      useBots(make({ type: 'numeric', options: [], correct_value: 50 }), READY, NAMES)
    })
    await act(() => vi.advanceTimersByTimeAsync(9_000))
    expect(api.joinBot).not.toHaveBeenCalled()
    expect(api.answerBot).toHaveBeenCalledWith('tok-t2', 's1', expect.any(Number))
  })

  it('karşılaştırmada her eşleşme için ayrı oy verir', async () => {
    const versus = (id: string): HostState => make({ type: 'versus', versus: { match_id: id, matches: [] } })
    const { rerender } = renderHook(
      ({ state }) => {
        useBots(state, READY, NAMES)
      },
      { initialProps: { state: versus('m1') } },
    )
    await act(() => vi.advanceTimersByTimeAsync(9_000))
    rerender({ state: versus('m2') })
    await act(() => vi.advanceTimersByTimeAsync(9_000))
    expect(vi.mocked(api.voteBot).mock.calls.map((c) => c[1])).toEqual(['m1', 'm1', 'm2', 'm2'])
    expect(api.answerBot).not.toHaveBeenCalled()
  })

  it('kısa sürede süre dolmadan cevaplar; cevabı sunucu giriyorsa susar', async () => {
    renderHook(() => {
      useBots(make({}, { limitMs: 5_000 }), READY, NAMES)
    })
    await act(() => vi.advanceTimersByTimeAsync(3_500))
    expect(api.answerBot).toHaveBeenCalledTimes(2)

    vi.mocked(api.answerBot).mockClear()
    renderHook(() => {
      useBots(make({ sq_id: 's2', answer_mode: 'host' }), READY, NAMES)
    })
    await act(() => vi.advanceTimersByTimeAsync(9_000))
    expect(vi.mocked(api.answerBot).mock.calls.filter((c) => c[1] === 's2')).toEqual([])
  })
})
