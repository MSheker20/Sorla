import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { getToken, setSession } from '@/api/session'
import type { PlayState } from '@/api/types'
import type { LiveState } from '@/hooks/useLiveState'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { OFFLINE_GRACE_MS, PlayLive } from './PlayLive'

const { usePlayStateMock } = vi.hoisted(() => ({ usePlayStateMock: vi.fn() }))
vi.mock('@/hooks/useLiveState', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useLiveState')>()
  return { ...actual, usePlayState: usePlayStateMock }
})

function playState(status: string, version: number): PlayState {
  return {
    server_now: '2026-12-01T10:00:00Z',
    team: { id: 't1', number: 3, name: { text: 'Blue Eagles', locale: 'en' }, color: 'team-1', shape: 'circle', fill: 'solid' },
    session: {
      status,
      version,
      rev: version,
      deadline_at: null,
      remaining_ms: null,
      host_connected: true,
      content_locale: 'en',
      ordinal: 1,
      total_questions: 5,
      time_limit_ms: null,
    },
    my_answer: null,
    scoreboard: [],
    available_locales: ['en'],
  }
}

function live(over: Partial<LiveState<PlayState>> = {}): LiveState<PlayState> {
  return {
    data: undefined,
    error: null,
    isPending: false,
    connected: true,
    revoked: false,
    serverOffsetMs: null,
    receivedAt: Date.now(),
    ...over,
  }
}

function ui(onRevoked: () => void) {
  return (
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={new QueryClient()}>
        <PlayLive onRevoked={onRevoked} />
      </QueryClientProvider>
    </I18nextProvider>
  )
}

beforeEach(() => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en')
  usePlayStateMock.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

function answeringState(): PlayState {
  const base = playState('answering', 2)
  return {
    ...base,
    session: base.session === null ? null : { ...base.session, remaining_ms: 20_000 },
    question: {
      sq_id: 'sq1',
      type: 'multiple_choice',
      ordinal: 1,
      total: 5,
      options: [
        { id: 'o1', label: 'A' },
        { id: 'o2', label: 'B' },
      ],
      can_answer: true,
    },
  }
}

describe('PlayLive', () => {
  it('dil değişiminde yeni yanıt gelene dek eski veri eski receivedAt ile gösterilir: sahte "Süre doldu" yok, şıklar açık, gerçek süre bitişi duyurulur', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'))
    const data = answeringState()
    usePlayStateMock.mockReturnValue(live({ data, receivedAt: Date.now() }))
    const view = render(ui(vi.fn()))
    const spoken = (): string => view.container.querySelector('.sr-only[aria-live="polite"]')?.textContent ?? ''
    // Dil değişti: yeni sorgu henüz yanıtsız (data undefined, dataUpdatedAt 0).
    usePlayStateMock.mockReturnValue(live({ data: undefined, isPending: true, receivedAt: 0 }))
    view.rerender(ui(vi.fn()))
    expect(spoken()).not.toBe('Time is up')
    const group = screen.getByRole('group', { name: 'Answer options' })
    for (const b of within(group).getAllByRole('button')) expect(b).toHaveAttribute('aria-disabled', 'false')
    // Gerçek süre bitişi (eski çapadan 20 sn) yine duyurulur.
    act(() => {
      vi.advanceTimersByTime(21_000)
    })
    expect(spoken()).toBe('Time is up')
  })

  it('veri gelene kadar yükleniyor durumu gösterir', () => {
    usePlayStateMock.mockReturnValue(live())
    render(ui(vi.fn()))
    expect(screen.getByRole('status')).toHaveTextContent('Loading status…')
  })

  it('ilk çekim başarısızsa boş kalmaz: yeniden deneme uyarısı', () => {
    usePlayStateMock.mockReturnValue(live({ error: new ApiError('internal_error', 500) }))
    render(ui(vi.fn()))
    expect(screen.getByRole('alert')).toHaveTextContent('Could not connect')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('durum geçişlerini ekrana yansıtır', () => {
    usePlayStateMock.mockReturnValue(live({ data: playState('lobby', 1) }))
    const view = render(ui(vi.fn()))
    expect(screen.getByText('Waiting for a question')).toBeInTheDocument()
    usePlayStateMock.mockReturnValue(live({ data: playState('aborted', 2) }))
    view.rerender(ui(vi.fn()))
    expect(screen.queryByText('Waiting for a question')).not.toBeInTheDocument()
    expect(screen.getByText('The game is over')).toBeInTheDocument()
  })

  it('revoked: oturumu siler ve onRevoked çağırır', () => {
    setSession('play', 'tok')
    usePlayStateMock.mockReturnValue(live({ revoked: true }))
    const onRevoked = vi.fn()
    render(ui(onRevoked))
    expect(onRevoked).toHaveBeenCalledTimes(1)
    expect(getToken('play')).toBeNull()
  })

  it('401 hatası da oturumu düşürür', () => {
    setSession('play', 'tok')
    usePlayStateMock.mockReturnValue(live({ error: new ApiError('unauthorized', 401) }))
    const onRevoked = vi.fn()
    render(ui(onRevoked))
    expect(onRevoked).toHaveBeenCalledTimes(1)
    expect(getToken('play')).toBeNull()
  })

  it('bağlantı koptuktan OFFLINE_GRACE_MS sonra bant çıkar, dönünce kalkar', () => {
    vi.useFakeTimers()
    usePlayStateMock.mockReturnValue(live({ data: playState('lobby', 1), connected: false }))
    const view = render(ui(vi.fn()))
    act(() => {
      vi.advanceTimersByTime(OFFLINE_GRACE_MS - 100)
    })
    expect(screen.queryByText('Connection lost. Reconnecting…')).not.toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(screen.getByText('Connection lost. Reconnecting…')).toBeInTheDocument()
    usePlayStateMock.mockReturnValue(live({ data: playState('lobby', 1), connected: true }))
    view.rerender(ui(vi.fn()))
    expect(screen.queryByText('Connection lost. Reconnecting…')).not.toBeInTheDocument()
  })
})
