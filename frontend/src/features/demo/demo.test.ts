import { afterEach, describe, expect, it, vi } from 'vitest'

import { getSession, setSession } from '@/api/session'
import type { HostState, HostTeam } from '@/api/types'

import { endDemo } from './demoApi'
import { phoneStatus } from './phoneStatus'
import { pickOption } from './useBots'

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

describe('phoneStatus', () => {
  const at = (status: string, option: string | null): string => {
    const state = { session: { status }, question: { options } } as unknown as HostState
    const team = { answer: option === null ? null : { option_id: option } } as unknown as HostTeam
    const s = phoneStatus(state, team)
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
