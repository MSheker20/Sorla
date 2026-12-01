import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { JSX } from 'react'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PlayState } from '@/api/types'
import type { LiveState } from '@/hooks/useLiveState'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { PlayLive } from './PlayLive'
import { PlayScreen } from './PlayScreen'

const { usePlayStateMock } = vi.hoisted(() => ({ usePlayStateMock: vi.fn() }))
vi.mock('@/hooks/useLiveState', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useLiveState')>()
  return { ...actual, usePlayState: usePlayStateMock }
})

function wrap(ui: JSX.Element, lang: string): JSX.Element {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang)
  return (
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>
    </I18nextProvider>
  )
}

/** Oturum dili `tr`; soru metni `en`'de var, şık B yalnızca `tr`'de (sunucu varsayılana düşürdü). */
function state(available: string[], textLocale = 'en'): PlayState {
  return {
    server_now: '2026-12-01T10:00:00Z',
    team: { id: 't1', number: 1, name: { text: 'Blue', locale: 'en' }, color: 'team-1', shape: 'circle', fill: 'solid' },
    session: {
      status: 'question_shown',
      version: 1,
      rev: 1,
      deadline_at: null,
      remaining_ms: null,
      host_connected: true,
      content_locale: 'tr',
      ordinal: 1,
      total_questions: 3,
      time_limit_ms: null,
    },
    question: {
      sq_id: 'sq1',
      ordinal: 1,
      total: 3,
      text: textLocale === 'en' ? { text: 'Where?', locale: 'en' } : { text: 'Nerede?', locale: 'tr' },
      options: [
        { id: 'o1', label: 'A', text: { text: 'Istanbul', locale: 'en' } },
        { id: 'o2', label: 'B', text: { text: 'Edirne', locale: 'tr' } },
      ],
      can_answer: false,
    },
    my_answer: null,
    scoreboard: [],
    available_locales: available,
  }
}

function live(data: PlayState | undefined): LiveState<PlayState> {
  return { data, error: null, isPending: false, connected: true, revoked: false, serverOffsetMs: null, receivedAt: Date.now() }
}

beforeEach(() => {
  usePlayStateMock.mockReset()
})

describe('play içerik dili (?lang=)', () => {
  it('durumu arayüz diliyle ister ve dil değişince yeni dille ister', async () => {
    usePlayStateMock.mockReturnValue(live(state(['tr', 'en'])))
    const user = userEvent.setup()
    render(wrap(<PlayLive onRevoked={vi.fn()} />, 'en'))
    expect(usePlayStateMock).toHaveBeenLastCalledWith('en')
    await user.click(within(screen.getByRole('group', { name: 'Interface language' })).getByRole('button', { name: 'Türkçe' }))
    expect(usePlayStateMock).toHaveBeenLastCalledWith('tr')
  })

  it('dil değişirken yeni veri gelene dek önceki durumu gösterir', () => {
    usePlayStateMock.mockReturnValue(live(state(['tr', 'en'])))
    const { rerender } = render(wrap(<PlayLive onRevoked={vi.fn()} />, 'en'))
    usePlayStateMock.mockReturnValue(live(undefined))
    rerender(wrap(<PlayLive onRevoked={vi.fn()} />, 'en'))
    expect(screen.getByRole('heading', { name: 'Where?' })).toBeInTheDocument()
  })
})

describe('eksik çeviri (varsayılan dile düşme)', () => {
  it('çözülen dili lang özniteliğiyle işaretler', () => {
    render(wrap(<PlayScreen state={state(['tr', 'en'])} offline={false} receivedAt={Date.now()} />, 'en'))
    expect(screen.getByRole('heading', { name: 'Where?' })).toHaveAttribute('lang', 'en')
    expect(screen.getByText('Edirne')).toHaveAttribute('lang', 'tr')
  })

  it('soru metni istenen dilde yoksa "çeviri yok" rozeti gösterir', () => {
    render(wrap(<PlayScreen state={state(['tr', 'en'], 'tr')} offline={false} receivedAt={Date.now()} />, 'en'))
    expect(screen.getByText('Not available in your language')).toBeInTheDocument()
  })

  it('soru istenen dildeyse rozet yok', () => {
    render(wrap(<PlayScreen state={state(['tr', 'en'])} offline={false} receivedAt={Date.now()} />, 'en'))
    expect(screen.queryByText('Not available in your language')).toBeNull()
  })

  it('arayüz dili içerik dili değilse oturum dili esas alınır; rozet yok', () => {
    render(wrap(<PlayScreen state={state(['tr'], 'tr')} offline={false} receivedAt={Date.now()} />, 'en'))
    expect(screen.queryByText('Not available in your language')).toBeNull()
  })
})
