import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import type { JSX } from 'react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PlayState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { PlayScreen } from './PlayScreen'

const TEAM = { id: 't1', number: 3, name: { text: 'Blue', locale: 'en' }, color: 'team-1', shape: 'circle', fill: 'solid' }

function makeState(status: string, over: Partial<PlayState> = {}, remaining: number | null = 20_000): PlayState {
  return {
    server_now: '2026-12-01T10:00:00Z',
    team: TEAM,
    session: {
      status,
      version: 1,
      rev: 1,
      deadline_at: null,
      remaining_ms: remaining,
      host_connected: true,
      content_locale: 'en',
      ordinal: 1,
      total_questions: 5,
      time_limit_ms: null,
    },
    question: {
      sq_id: 'sq1',
      type: 'multiple_choice',
      ordinal: 2,
      total: 5,
      options: [
        { id: 'o1', label: 'A' },
        { id: 'o2', label: 'B' },
      ],
      can_answer: status === 'answering',
    },
    my_answer: null,
    scoreboard: [
      { team_id: 't1', number: 3, name: { text: 'Blue', locale: 'en' }, color: 'team-1', shape: 'circle', fill: 'solid', total: 120, rank: 2 },
      { team_id: 't2', number: 4, name: { text: 'Red', locale: 'en' }, color: 'team-2', shape: 'square', fill: 'solid', total: 150, rank: 1 },
    ],
    available_locales: ['en'],
    ...over,
  }
}

let i18n: ReturnType<typeof createI18n>
function ui(state: PlayState, receivedAt: number): JSX.Element {
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient()}>
        <PlayScreen state={state} offline={false} receivedAt={receivedAt} />
      </QueryClientProvider>
    </I18nextProvider>
  )
}

/** Ortak sr-only canlı bölgenin metni. */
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

describe('play duyuruları', () => {
  it('yeni soru görününce duyurur; ilk karede (sayfa yenileme) sessizdir', () => {
    const { container, rerender } = render(ui(makeState('lobby', { question: undefined }, null), Date.now()))
    expect(spoken(container)).toBe('')
    rerender(ui(makeState('question_shown', {}, null), Date.now()))
    expect(spoken(container)).toBe('New question, 2 of 5')
    const reload = render(ui(makeState('answering'), Date.now()))
    expect(spoken(reload.container)).toBe('')
  })

  it('players_disabled iken hiçbir şey duyurulmaz', () => {
    const disabled = (status: string, over: Partial<PlayState> = {}, rem: number | null = null): PlayState => {
      const s = makeState(status, over, rem)
      return { ...s, session: s.session === null ? null : { ...s.session, players_disabled: true } }
    }
    const { container, rerender } = render(ui(disabled('lobby', { question: undefined }), Date.now()))
    rerender(ui(disabled('question_shown'), Date.now()))
    expect(spoken(container)).toBe('')
    rerender(ui(disabled('answering', {}, 20_000), Date.now()))
    expect(spoken(container)).toBe('')
    rerender(ui(disabled('revealed', { my_delta: 10 }), Date.now()))
    expect(spoken(container)).toBe('')
  })

  it('geri sayım yalnız 10 sn, 5 sn eşiğinde ve süre bitince konuşur; her saniye değil', () => {
    const { container } = render(ui(makeState('answering', {}, 12_000), Date.now()))
    const heard: string[] = [spoken(container)]
    expect(heard).toEqual([''])
    for (let i = 0; i < 12; i++) {
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      const now = spoken(container)
      if (heard[heard.length - 1] !== now) heard.push(now)
    }
    expect(heard).toEqual(['', '10 seconds left', '5 seconds left', 'Time is up'])
  })

  it('cevap açılınca doğru cevabın puanını söyler', () => {
    const answering = makeState('answering')
    const { container, rerender } = render(ui(answering, Date.now()))
    const revealed = makeState('revealed', {
      my_delta: 10,
      my_answer: { option_id: 'o1', accepted_at: 'x', correct: true },
    })
    rerender(ui(revealed, Date.now()))
    expect(spoken(container)).toBe('Correct, plus 10 points')
  })

  it('yanlış ve cevapsız sonuçları ayrı söyler', () => {
    const { container, rerender } = render(ui(makeState('locked'), Date.now()))
    rerender(
      ui(makeState('revealed', { my_delta: 0, my_answer: { option_id: 'o2', accepted_at: 'x', correct: false } }), Date.now()),
    )
    expect(spoken(container)).toBe('Your answer is wrong')
    const second = render(ui(makeState('locked'), Date.now()))
    second.rerender(ui(makeState('revealed', { my_delta: 0 }), Date.now()))
    expect(spoken(second.container)).toBe('You did not answer. No points')
  })

  it('puan tablosunda sıralama özetini söyler', () => {
    const { container, rerender } = render(ui(makeState('revealed'), Date.now()))
    rerender(ui(makeState('scoreboard', { question: undefined }), Date.now()))
    expect(spoken(container)).toBe('Standings: your team is 2 of 2, 120 points')
  })

  it('yeniden çekimle saniye 11→10→11→10 zıplasa da 10 sn eşiği bir kez söylenir', () => {
    const { container, rerender } = render(ui(makeState('answering', {}, 12_000), Date.now()))
    const tick = (ms: number): void => {
      act(() => {
        vi.advanceTimersByTime(ms)
      })
    }
    tick(2_000)
    expect(spoken(container)).toBe('10 seconds left')
    const node = container.querySelector('.sr-only[aria-live="polite"]')?.firstElementChild
    // Yeniden çekim: sunucu 11 sn kaldı diyor (receivedAt değişir), sonra yine 10'a iner.
    rerender(ui(makeState('answering', {}, 11_000), Date.now()))
    tick(1_000)
    expect(spoken(container)).toBe('10 seconds left')
    expect(container.querySelector('.sr-only[aria-live="polite"]')?.firstElementChild).toBe(node)
  })

  it('süre uzatılınca eşikler yeniden duyurulur', () => {
    const { container, rerender } = render(ui(makeState('answering', {}, 11_000), Date.now()))
    const tick = (ms: number): void => {
      act(() => {
        vi.advanceTimersByTime(ms)
      })
    }
    tick(1_000)
    expect(spoken(container)).toBe('10 seconds left')
    const node = container.querySelector('.sr-only[aria-live="polite"]')?.firstElementChild
    rerender(ui(makeState('answering', {}, 30_000), Date.now()))
    for (let i = 0; i < 20; i++) tick(1_000)
    expect(spoken(container)).toBe('10 seconds left')
    expect(container.querySelector('.sr-only[aria-live="polite"]')?.firstElementChild).not.toBe(node)
  })

  it('süre dolup yeniden açılan soruda elle kilit yine duyurulur', () => {
    const { container, rerender } = render(ui(makeState('answering', {}, 2_000), Date.now()))
    act(() => {
      vi.advanceTimersByTime(2_500)
    })
    expect(spoken(container)).toBe('Time is up')
    rerender(ui(makeState('locked', {}, null), Date.now()))
    const afterTimeUp = container.querySelector('.sr-only[aria-live="polite"]')?.firstElementChild
    rerender(ui(makeState('answering', {}, 20_000), Date.now()))
    rerender(ui(makeState('locked', {}, null), Date.now()))
    expect(spoken(container)).toBe('Time is up')
    expect(container.querySelector('.sr-only[aria-live="polite"]')?.firstElementChild).not.toBe(afterTimeUp)
  })

  it('TR: sonuç duyurularında "+" ve "−" yerine "artı"/"eksi" söylenir', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
    i18n = createI18n()
    const { container, rerender } = render(ui(makeState('answering'), Date.now()))
    rerender(
      ui(
        makeState('revealed', { my_delta: 10, my_answer: { option_id: 'o1', accepted_at: 'x', correct: true } }),
        Date.now(),
      ),
    )
    expect(spoken(container)).toBe('Doğru, artı 10 puan')
    const second = render(ui(makeState('answering'), Date.now()))
    second.rerender(
      ui(
        makeState('revealed', { my_delta: -5, my_answer: { option_id: 'o2', accepted_at: 'x', correct: false } }),
        Date.now(),
      ),
    )
    expect(spoken(second.container)).toBe('Cevabınız yanlış, eksi 5 puan')
  })

  it('görsel sayaç sessiz kalır (aria-live=off)', () => {
    const { container } = render(ui(makeState('answering'), Date.now()))
    expect(container.querySelector('[role="timer"]')).toHaveAttribute('aria-live', 'off')
  })

  it('büyük final: puan kapalıyken puan söylenmez; birinci açılınca sonuç durum değişmeden duyurulur', () => {
    const closed = (status: string, over: Partial<PlayState> = {}): PlayState => {
      const s = makeState(status, { scoreboard: [], ...over }, null)
      if (s.session !== null) s.session.scores_closed = true
      return s
    }
    const view = render(ui(closed('locked'), Date.now()))
    view.rerender(ui(closed('revealed', { my_answer: { option_id: 'o1', accepted_at: 'x', correct: true } }), Date.now()))
    expect(spoken(view.container)).toBe('Correct. Scores are closed')
    view.rerender(ui(closed('stage_results'), Date.now()))
    expect(spoken(view.container)).toBe('Scores are closed')
    view.rerender(ui(closed('finished'), Date.now()))
    expect(spoken(view.container)).toBe('Look at the screen')
    view.rerender(ui(makeState('finished', { won: true }, null), Date.now()))
    expect(spoken(view.container)).toBe('You won!')
  })
})
