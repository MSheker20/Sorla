import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import type { JSX } from 'react'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HostState } from '@/api/types'
import type { LiveState } from '@/hooks/useLiveState'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { GAME_ID, makeState } from './hostFixtures'
import { hostAnnouncement } from './announce'
import { HostPanel } from './HostPanel'

const { useHostStateMock } = vi.hoisted(() => ({ useHostStateMock: vi.fn() }))
vi.mock('@/hooks/useLiveState', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useLiveState')>()
  return { ...actual, useHostState: useHostStateMock }
})
vi.mock('./hostApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hostApi')>()
  return { ...actual, getHostGame: vi.fn().mockResolvedValue({ game: { title: 'T' }, stages: [], teams: [], open_session_id: null }) }
})
vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return {
    ...actual,
    getHostScoreEvents: vi.fn().mockResolvedValue([]),
    hostLogout: vi.fn(),
  }
})

function live(data: HostState, receivedAt = Date.now()): LiveState<HostState> {
  return { data, error: null, isPending: false, connected: true, revoked: false, serverOffsetMs: null, receivedAt }
}

let i18n: ReturnType<typeof createI18n>
function ui(): JSX.Element {
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <HostPanel gameId={GAME_ID} />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>
  )
}
function spoken(container: HTMLElement): string {
  return container.querySelector('.sr-only[aria-live="polite"]')?.textContent ?? ''
}

beforeEach(() => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en')
  i18n = createI18n()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('host duyuruları', () => {
  it('durum başlığı değişince tek kısa duyuru; ilk yüklemede sessiz', () => {
    useHostStateMock.mockReturnValue(live(makeState('question_shown')))
    const { container, rerender } = render(ui())
    expect(spoken(container)).toBe('')
    useHostStateMock.mockReturnValue(live(makeState('answering', {}), Date.now()))
    rerender(ui())
    expect(spoken(container)).toBe('Status: Timer running')
    useHostStateMock.mockReturnValue(live(makeState('revealed')))
    rerender(ui())
    expect(spoken(container)).toBe('Status: Answer revealed')
  })

  it('süre eşikleri ve bitiş; bitişten sonraki Kilitli ikinci kez söylenmez', () => {
    useHostStateMock.mockReturnValue(live(makeState('question_shown')))
    const { container, rerender } = render(ui())
    const answering = makeState('answering')
    if (answering.session) answering.session.remaining_ms = 12_000
    useHostStateMock.mockReturnValue(live(answering))
    rerender(ui())
    const heard: string[] = [spoken(container)]
    for (let i = 0; i < 12; i++) {
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      const now = spoken(container)
      if (heard[heard.length - 1] !== now) heard.push(now)
    }
    expect(heard).toEqual(['Status: Timer running', '10 seconds left', '5 seconds left', 'Time is up'])
    useHostStateMock.mockReturnValue(live(makeState('locked')))
    rerender(ui())
    expect(spoken(container)).toBe('Time is up')
  })
})

describe('host eşik tekrarı', () => {
  function answeringAt(ms: number): HostState {
    const s = makeState('answering')
    if (s.session) s.session.remaining_ms = ms
    return s
  }
  const tick = (ms: number): void => {
    act(() => {
      vi.advanceTimersByTime(ms)
    })
  }
  const node = (c: HTMLElement): Element | null => c.querySelector('.sr-only[aria-live="polite"]')?.firstElementChild ?? null

  it('11→10→11→10 sıçramasında 10 sn eşiği bir kez söylenir', () => {
    useHostStateMock.mockReturnValue(live(makeState('question_shown')))
    const { container, rerender } = render(ui())
    useHostStateMock.mockReturnValue(live(answeringAt(12_000)))
    rerender(ui())
    tick(2_000)
    expect(spoken(container)).toBe('10 seconds left')
    const first = node(container)
    useHostStateMock.mockReturnValue(live(answeringAt(11_000), Date.now()))
    rerender(ui())
    tick(1_000)
    expect(node(container)).toBe(first)
  })

  it('süre uzatılınca eşik yeniden duyurulur', () => {
    useHostStateMock.mockReturnValue(live(makeState('question_shown')))
    const { container, rerender } = render(ui())
    useHostStateMock.mockReturnValue(live(answeringAt(11_000)))
    rerender(ui())
    tick(1_000)
    const first = node(container)
    expect(spoken(container)).toBe('10 seconds left')
    useHostStateMock.mockReturnValue(live(answeringAt(30_000), Date.now()))
    rerender(ui())
    for (let i = 0; i < 20; i++) tick(1_000)
    expect(spoken(container)).toBe('10 seconds left')
    expect(node(container)).not.toBe(first)
  })
})

describe('hostAnnouncement', () => {
  it('oturum değişince sessiz', () => {
    const prev = { sessionId: 'a', status: 'answering', secs: 3, timeUpSaid: false, spoken: [] }
    const next = { sessionId: 'b', status: 'locked', secs: null, timeUpSaid: false, spoken: [] }
    expect(hostAnnouncement(prev, next).announcement).toBeNull()
  })
})
