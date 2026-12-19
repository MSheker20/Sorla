import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import type { PlayState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { PlayScreen } from './PlayScreen'

const { vote, answer } = vi.hoisted(() => ({ vote: vi.fn(), answer: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, postPlayVote: vote, postPlayAnswer: answer }
})

const at = (sec: number): string => `2026-12-01T10:00:${String(sec).padStart(2, '0')}Z`

function state(status: string, over: { match?: string; winner?: string; mine?: string; now?: number; canAnswer?: boolean } = {}): PlayState {
  return {
    server_now: at(over.now ?? 0),
    team: { id: 't1', number: 1, name: { text: 'Mavi', locale: 'tr' }, color: 'team-1', shape: 'circle', fill: 'solid' },
    session: {
      status, version: 1, rev: 1, deadline_at: null, remaining_ms: status === 'answering' ? 9_000 : null, host_connected: true,
      content_locale: 'tr', ordinal: 1, total_questions: 1, time_limit_ms: 10_000,
    },
    question: {
      sq_id: 'sq1', type: 'versus', ordinal: 1, total: 1, can_answer: over.canAnswer ?? status === 'answering',
      options: [{ id: `${over.match ?? 'm1'}-a`, label: 'A' }, { id: `${over.match ?? 'm1'}-b`, label: 'B' }],
      versus: { match_id: over.match ?? 'm1', ...(over.winner === undefined ? {} : { winner_entry_id: over.winner }) },
    },
    my_answer: over.mine === undefined ? null : { option_id: over.mine, accepted_at: at(1) },
    scoreboard: [],
    available_locales: ['tr'],
  }
}

function show(first: PlayState) {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const i18n = createI18n()
  const client = new QueryClient()
  const ui = (s: PlayState) => (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <PlayScreen state={s} offline={false} receivedAt={Date.now()} />
      </QueryClientProvider>
    </I18nextProvider>
  )
  const r = render(ui(first))
  return {
    update: (s: PlayState) => {
      r.rerender(ui(s))
    },
    say: () => document.querySelector('.sr-only[aria-live="polite"]')?.textContent,
  }
}
const side = (letter: string): HTMLElement => screen.getByRole('button', { name: `${letter} tarafı` })

beforeEach(() => {
  vi.clearAllMocks()
  vote.mockImplementation((_m: string, e: string) => Promise.resolve({ option_id: e, accepted_at: at(5) }))
})

describe('"O mu bu mu" telefon ekranı', () => {
  it('tek dokunuşla eşleşmeye oy verir ve kilitler; cevap ucuna gitmez', async () => {
    show(state('answering'))
    await userEvent.click(side('A'))
    expect(vote).toHaveBeenCalledExactlyOnceWith('m1', 'm1-a', expect.any(String))
    expect(answer).not.toHaveBeenCalled()
    expect(await screen.findByText('Oyun A, kilitlendi')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'B tarafı' })).toBeNull()
  })

  it('tabloda bekler, sıradaki eşleşmede düğmeler yeniden açılır', async () => {
    const v = show(state('answering'))
    await userEvent.click(side('A'))
    v.update(state('revealed', { winner: 'm1-a', mine: 'm1-a', now: 8 }))
    expect(screen.getByText('Seçtiğin taraf kazandı', { selector: 'p' })).toBeVisible()
    expect(screen.queryByText(/puan/i)).toBeNull()
    v.update(state('question_shown', { match: 'm2', now: 9 }))
    expect(screen.getByText('Sıradaki eşleşme bekleniyor', { selector: 'p' })).toBeVisible()
    expect(side('A')).toHaveAttribute('aria-disabled', 'true')
    expect(v.say()).toBe('Sıradaki eşleşme bekleniyor')
    v.update(state('answering', { match: 'm2', now: 10 }))
    expect(side('A')).toHaveAttribute('aria-disabled', 'false')
  })

  it('kaybeden taraf, oy vermeyen ve beraberlik; kura duyurulur', () => {
    const v = show(state('locked'))
    v.update(state('revealed'))
    expect(screen.getByText('Karar bekleniyor')).toBeVisible()
    expect(v.say()).toBe('Berabere')
    v.update(state('revealed', { winner: 'm1-b', mine: 'm1-a' }))
    expect(v.say()).toBe('Diğer taraf kazandı')
    v.update(state('revealed', { winner: 'm1-b' }))
    expect(screen.getByText('Kazanan: B')).toBeVisible()
    expect(screen.getByText('Bu eşleşmede oy vermedin')).toBeVisible()
  })

  it('yeniden oylamada eski oy kalmaz; sonuç ekranını kaçıran telefonda da', async () => {
    const v = show(state('answering'))
    await userEvent.click(side('A'))
    await screen.findByText('Oyun A, kilitlendi')
    v.update(state('answering', { now: 20 }))
    expect(side('B')).toHaveAttribute('aria-disabled', 'false')
  })

  it('başka cihazdan oy verilmişse grubun oyunu gösterir; yeniden oylamada düğmeler açılır', async () => {
    vote.mockRejectedValue(new ApiError('already_voted', 409, null, { entry_id: 'm1-b' }))
    const v = show(state('answering'))
    await userEvent.click(side('A'))
    expect(await screen.findByText('Oyun B, kilitlendi')).toBeVisible()
    expect(screen.getByText('Grubun oyu başka cihazdan alındı')).toBeVisible()
    v.update(state('revealed', { now: 8 }))
    v.update(state('answering', { now: 9 }))
    expect(side('A')).toHaveAttribute('aria-disabled', 'false')
  })
})
