import { act, render, screen, within, type RenderResult } from '@testing-library/react'
import type { JSX } from 'react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DisplayState, FinalView } from '@/api/types'
import { createI18n } from '@/i18n'

import { DisplayView } from './DisplayView'
import { option, question, state, team } from './fixtures'

const i18n = createI18n()

function ui(s: DisplayState): JSX.Element {
  return (
    <I18nextProvider i18n={i18n}>
      <DisplayView state={s} connected receivedAt={Date.now()} />
    </I18nextProvider>
  )
}

/** Sunucunun kapalı puanda gönderdiği satır: puan ve sıra yok. */
function hiddenTeam(n: number, extra: Partial<DisplayState['teams'][number]> = {}): DisplayState['teams'][number] {
  const row: DisplayState['teams'][number] = { ...team(n), ...extra }
  delete row.total
  delete row.rank
  return row
}

function closed(s: DisplayState): DisplayState {
  if (s.session !== null) s.session.scores_closed = true
  return s
}

const LAST = { ordinal: 1, stage_count: 1, is_last: true }

function ceremony(view: FinalView, teams: DisplayState['teams'] = [], extra: Partial<DisplayState> = {}): DisplayState {
  return { ...state({ status: 'finished', teams, stage: LAST }), final_view: view, ...extra }
}

const spoken = (view: RenderResult): string => view.container.querySelector('.sr-only[aria-live="polite"]')?.textContent ?? ''

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('büyük final: puanlar kapalı', () => {
  it('puan tablosu ve etap sonucu yerine "Puanlar kapandı" çizilir; hiçbir grup yazılmaz', () => {
    const view = render(ui(closed(state({ status: 'scoreboard', teams: [hiddenTeam(1), hiddenTeam(2)], stage: LAST }))))
    expect(screen.getByTestId('scores-closed')).toHaveTextContent('Puanlar kapandı')
    expect(screen.getByTestId('next-up')).toHaveTextContent('Sıradaki: Soru 8 / 12')
    expect(screen.queryByText('Grup 1')).toBeNull()
    view.rerender(ui(closed(state({ status: 'stage_results', teams: [hiddenTeam(1), hiddenTeam(2)], stage: LAST }))))
    expect(screen.getByTestId('scores-closed')).toBeInTheDocument()
    expect(screen.queryByTestId('next-up')).toBeNull()
    expect(spoken(view)).toBe('Puanlar kapandı')
  })

  it('cevap açılınca kimin bildiği görünür, "+puan" görünmez (şıklı ve değer tahmini)', () => {
    const q = question({ correct_option_ids: ['oa'], options: [option(0), option(1)] })
    const view = render(ui(closed(state({ status: 'revealed', question: q, teams: [hiddenTeam(1, { option_id: 'oa', correct: true }), hiddenTeam(2, { option_id: 'ob', correct: false })], stage: LAST }))))
    expect(view.container.querySelector('[data-verdict="correct"]')).toHaveTextContent('Grup 1')
    expect(screen.queryByText(/puan$/)).toBeNull()
    view.unmount()
    const numeric = question({ type: 'numeric', options: [], correct_value: 10 })
    render(ui(closed(state({ status: 'revealed', question: numeric, teams: [hiddenTeam(1, { value: 10, correct: true }), hiddenTeam(2, { value: 3, correct: false })], stage: LAST }))))
    const guesses = within(screen.getByTestId('numeric-reveal')).getAllByRole('listitem')
    expect(guesses.map((g) => g.dataset.verdict)).toEqual(['correct', undefined])
    expect(guesses[0]).not.toHaveTextContent('puan')
  })

  it('birincilik turunda eşit grupların adı ve "Birincilik için eşitlik turu" yazar; ara etapta yazmaz', () => {
    const tie = { team_ids: ['t1', 't3'], round: 1 }
    const teams = [hiddenTeam(1), hiddenTeam(2), hiddenTeam(3)]
    const view = render(ui({ ...closed(state({ status: 'answering', question: question(), teams, stage: LAST })), tie }))
    expect(screen.getByText('Birincilik için eşitlik turu 1')).toBeInTheDocument()
    expect(screen.getByTestId('tie-teams')).toHaveTextContent('Grup 1Grup 3')
    view.unmount()
    render(ui({ ...state({ status: 'answering', question: question(), teams: [team(1), team(2)], stage: { ordinal: 1, stage_count: 2 } }), tie }))
    expect(screen.getByText('Etap 1/2 · Eşitlik turu 1')).toBeInTheDocument()
    expect(screen.queryByTestId('tie-teams')).toBeNull()
  })
})

describe('büyük final töreni', () => {
  it('perde iner; ilk açılan sıra alttaki sıraları da listeler, sonra 2. ve 1. açılır', () => {
    const teams = [team(1, { rank: 1, total: 90 }), team(2, { rank: 2, total: 70 }), team(3, { rank: 3, total: 50 }), team(4, { rank: 3, total: 50 }), team(5, { rank: 5, total: 10 })]
    const from = (rank: number): DisplayState['teams'] => teams.filter((x) => x.rank >= rank)
    const view = render(ui(ceremony('curtain')))
    expect(screen.getByTestId('curtain')).toHaveTextContent('Kazanan birazdan açıklanıyor')

    view.rerender(ui(ceremony('third', from(3))))
    const third = screen.getByRole('region', { name: 'Üçüncü' })
    expect(third).toHaveTextContent('Grup 3')
    expect(third).toHaveTextContent('Grup 4')
    expect(within(within(third).getByRole('list', { name: 'Diğer sıralar' })).getAllByRole('listitem')).toHaveLength(1)
    expect(spoken(view)).toBe('3. sıra: Grup 3, Grup 4')
    expect(screen.getByTestId('curtain-lift')).toHaveAttribute('aria-hidden', 'true')

    view.rerender(ui(ceremony('second', from(2))))
    expect(screen.queryByTestId('curtain-lift')).toBeNull()
    expect(within(screen.getByRole('region', { name: 'İkinci' })).getAllByRole('listitem')).toHaveLength(3)

    view.rerender(ui(ceremony('first', from(1))))
    const winner = screen.getByRole('region', { name: 'Birinci' })
    expect(winner).toHaveTextContent('Grup 1')
    expect(winner).toHaveTextContent('90 puan')
    expect(winner.querySelectorAll('[data-g="0"].bg-group')).toHaveLength(1)

    view.rerender(ui(ceremony('podium', from(1))))
    expect(screen.getByTestId('podium')).toBeInTheDocument()
  })

  it('ortak birincilikte ekran kazananların renklerine eşit bölünür', () => {
    render(ui(ceremony('first', [team(1, { rank: 1 }), team(2, { rank: 1 }), team(3, { rank: 3 })])))
    const winner = screen.getByRole('region', { name: 'Birinciler' })
    expect(winner.querySelectorAll('.bg-group')).toHaveLength(2)
    expect(winner).not.toHaveTextContent('Grup 3')
  })
})

describe('puan yarışı', () => {
  /** 5 kare: 20 sn dört eşit parçaya bölünür; Grup 2, 3. karede öne geçer. */
  const raceState = (elapsedMs: number): DisplayState => {
    const bars = (a: number, b: number): { team_id: string; total: number }[] =>
      [{ team_id: 't1', total: a }, { team_id: 't2', total: b }].sort((x, y) => y.total - x.total)
    const s = ceremony('race', [], {
      race: {
        started_at: '2026-01-01T00:00:00.000Z',
        teams: [team(1), team(2)],
        frames: [[0, 0], [10, 0], [20, 10], [20, 30], [20, 40]].map(([a = 0, b = 0], i) => ({ ordinal: i, bars: bars(a, b) })),
      },
    })
    s.server_now = new Date(Date.parse('2026-01-01T00:00:00.000Z') + elapsedMs).toISOString()
    return s
  }
  const animations: { currentTime: number }[] = []
  const names = (): (string | undefined)[] => within(screen.getByTestId('race')).getAllByRole('listitem').map((li) => li.dataset.flip)

  beforeEach(() => {
    animations.length = 0
    Element.prototype.animate = vi.fn(() => {
      const animation = { currentTime: 0, cancel: vi.fn() }
      animations.push(animation)
      return animation as unknown as Animation
    })
  })
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'animate')
    vi.unstubAllGlobals()
  })

  it('sayfa yenilenince sunucu saatine göre kaldığı saniyeden sürer ve son karede bekler', () => {
    render(ui(raceState(7_000)))
    const race = screen.getByTestId('race')
    expect(race).toHaveAttribute('data-frame', '2')
    expect(race).toHaveTextContent('Soru 2')
    expect(animations.map((a) => a.currentTime)).toEqual([2_000, 2_000])
    expect(names()).toEqual(['t1', 't2'])
    act(() => {
      vi.advanceTimersByTime(3_000)
    })
    expect(race).toHaveAttribute('data-frame', '3')
    expect(names()).toEqual(['t2', 't1'])
    act(() => {
      vi.advanceTimersByTime(5_000)
    })
    expect(race).toHaveAttribute('data-frame', '4')
    expect(race).toHaveTextContent('Soru 4')
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(race).toHaveAttribute('data-frame', '4')
    expect(race).toHaveTextContent('Puanlar kapandı')
  })

  it('azaltılmış harekette yarış oynamaz, son hâli görünür', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }))
    render(ui(raceState(0)))
    expect(screen.getByTestId('race')).toHaveAttribute('data-frame', '4')
    expect(animations).toHaveLength(0)
  })
})
