import { act, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { DisplayState } from '@/api/types'
import { createI18n } from '@/i18n'

import { Board } from './Board'
import { displayScreenOf } from './derive'
import { DisplayView } from './DisplayView'
import { question, state, team } from './fixtures'
import { detectSlots, snapshotOf } from './soundSlots'

function mockReduced(reduced: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}

function renderView(s: DisplayState) {
  return render(
    <I18nextProvider i18n={createI18n()}>
      <DisplayView state={s} connected receivedAt={Date.now()} />
    </I18nextProvider>,
  )
}

const ranked = (...totals: number[]) =>
  totals.map((total, i) => team(i + 1, { total, rank: 1 + totals.filter((x) => x > total).length }))

const ANIM = /d-stage-turn|d-stamp|d-enter|d-chip-in/

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('geçiş ekranları', () => {
  it('etap girişi: etap, grup sayısı ve kural özeti (lobi)', () => {
    mockReduced(false)
    const { container } = renderView(
      state({ status: 'lobby', stage: { ordinal: 2, stage_count: 3, name: 'Yarı Final', advance_count: 4 } }),
    )
    const intro = screen.getByTestId('stage-intro')
    expect(within(intro).getByText('Yarı Final')).toBeInTheDocument()
    expect(within(intro).getByText('3 grup yarışıyor')).toBeInTheDocument()
    expect(screen.getByTestId('stage-rule')).toHaveTextContent('İlk 4 grup geçer')
    expect(container.querySelector('[data-screen="stage_intro"]')).not.toBeNull()
    expect(intro.className).toContain('d-stage-turn')
  })

  it('soru arası: scoreboard sıradaki soruyu söyler; son soruda etap bitti', () => {
    mockReduced(false)
    const first = renderView(state({ status: 'scoreboard', teams: ranked(30, 20) }))
    expect(screen.getByTestId('next-up')).toHaveTextContent('Sıradaki: Soru 8 / 12')
    expect(document.querySelector('[data-screen="between"]')).not.toBeNull()
    first.unmount()
    const s = state({ status: 'scoreboard', teams: ranked(30, 20) })
    if (s.session) s.session.ordinal = 12
    renderView(s)
    expect(screen.getByTestId('next-up')).toHaveTextContent('Bu etabın soruları tamamlandı')
  })

  it('etap sonu: geçen ve elenen açıkça ayrılır (finished, son etap değil)', () => {
    mockReduced(false)
    renderView(state({ status: 'finished', teams: ranked(50, 40, 30, 20), stage: { advance_count: 2 } }))
    const rows = within(screen.getByTestId('board')).getAllByRole('group')
    expect(rows.map((r) => r.dataset.outcome)).toEqual(['advance', 'advance', 'out', 'out'])
    expect(screen.getAllByText(/Elendi/)).toHaveLength(2)
    expect(screen.getAllByText(/Geçer/)).toHaveLength(2)
    expect(screen.getAllByTestId('cut-line')).toHaveLength(1)
  })

  it('final: yarışma bitti bandı ve birinci', () => {
    mockReduced(false)
    renderView(state({ status: 'finished', teams: ranked(50, 40, 30), stage: { is_last: true } }))
    const banner = screen.getByTestId('final-banner')
    expect(banner).toHaveTextContent('Yarışma tamamlandı')
    expect(banner).toHaveTextContent('Birinci: Grup 1')
    expect(document.querySelector('[data-screen="final"]')).not.toBeNull()
  })
})

describe('azaltılmış hareket', () => {
  it.each([
    ['etap girişi', state({ status: 'lobby', stage: { ordinal: 2, advance_count: 2 }, teams: [team(1, { connected: true })] })],
    ['soru arası', state({ status: 'scoreboard', teams: ranked(30, 20) })],
    ['etap sonu', state({ status: 'finished', teams: ranked(50, 40, 30), stage: { advance_count: 1 } })],
    ['final', state({ status: 'finished', teams: ranked(50, 40, 30), stage: { is_last: true } })],
  ])('%s: animasyon sınıfı ve gecikme yok', (_name, s) => {
    mockReduced(true)
    const { container } = renderView(s)
    expect(container.innerHTML).not.toMatch(ANIM)
    expect(container.innerHTML).not.toContain('animation-delay')
  })

  it('hareket açıkken final damga sınıfı vardır (kontrol)', () => {
    mockReduced(false)
    const { container } = renderView(state({ status: 'finished', teams: ranked(50, 40, 30), stage: { is_last: true } }))
    expect(container.innerHTML).toContain('d-stamp')
  })
})

describe('soru geçişi töreni', () => {
  const view = (s: DisplayState) => (
    <I18nextProvider i18n={createI18n()}>
      <DisplayView state={s} connected receivedAt={Date.now()} />
    </I18nextProvider>
  )

  it('yeni soruda kart önce puan tablosunu örter, sonra soru çizilir ve şıklar dağıtılır', () => {
    mockReduced(false)
    vi.useFakeTimers()
    // jsdom'da Web Animations yok; tören yalnız destekleyen tarayıcıda oynar.
    Element.prototype.animate = vi.fn() as never
    try {
      const { rerender } = render(view(state({ status: 'scoreboard', teams: ranked(30, 20) })))
      rerender(view(state({ status: 'question_shown', teams: ranked(30, 20), question: question({ sq_id: 'sq-yeni' }) })))
      expect(screen.getByTestId('question-intro')).toHaveTextContent('7')
      expect(screen.getByTestId('board')).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(700)
      })
      expect(screen.queryByTestId('board')).toBeNull()
      const first = document.querySelector<HTMLElement>('[data-option-id]')
      expect(first?.className).toContain('d-deal')
      expect(first?.style.animationDelay).toBe('2000ms')
      act(() => {
        vi.advanceTimersByTime(2000)
      })
      expect(screen.queryByTestId('question-intro')).toBeNull()
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate
      vi.useRealTimers()
    }
  })

  it('tören sürerken süre başlarsa perde hemen kalkar', () => {
    mockReduced(false)
    vi.useFakeTimers()
    Element.prototype.animate = vi.fn() as never
    try {
      const q = question({ sq_id: 'sq-yeni' })
      const { rerender } = render(view(state({ status: 'scoreboard', teams: ranked(30, 20) })))
      rerender(view(state({ status: 'question_shown', teams: ranked(30, 20), question: q })))
      expect(screen.getByTestId('question-intro')).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(300)
      })
      rerender(view(state({ status: 'answering', teams: ranked(30, 20), question: q })))
      expect(screen.queryByTestId('question-intro')).toBeNull()
      expect(screen.queryByTestId('board')).toBeNull()
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate
      vi.useRealTimers()
    }
  })

  it('ilk çizimde (yeniden bağlanma) tören yok', () => {
    mockReduced(false)
    Element.prototype.animate = vi.fn() as never
    try {
      render(view(state({ status: 'question_shown', question: question({ sq_id: 'sq-yeni' }) })))
      expect(screen.queryByTestId('question-intro')).toBeNull()
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate
    }
  })

  it('azaltılmış harekette tören yok', () => {
    mockReduced(true)
    Element.prototype.animate = vi.fn() as never
    try {
      const { rerender } = render(view(state({ status: 'scoreboard', teams: ranked(30, 20) })))
      rerender(view(state({ status: 'question_shown', teams: ranked(30, 20), question: question({ sq_id: 'sq-yeni' }) })))
      expect(screen.queryByTestId('question-intro')).toBeNull()
      expect(document.querySelector('[data-option-id]')).not.toBeNull()
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate
    }
  })
})

describe('yeni lider damgası', () => {
  const renderBoard = (before: Map<string, number>) =>
    render(
      <I18nextProvider i18n={createI18n()}>
        <Board status="scoreboard" teams={ranked(30, 20)} rankBefore={before} />
      </I18nextProvider>,
    )
  const leaders = () => Array.from(document.querySelectorAll('.d-lead')).map((el) => (el as HTMLElement).dataset.rank)

  it('liderliğe yeni çıkan satır damgalanır; lider değişmediyse damga yok', () => {
    mockReduced(false)
    const [first = '', second = ''] = ranked(30, 20).map((t) => t.id)
    const view = renderBoard(new Map([[first, 2], [second, 1]]))
    expect(leaders()).toEqual(['1'])
    view.unmount()
    renderBoard(new Map([[first, 1], [second, 2]]))
    expect(leaders()).toEqual([])
  })

  it('azaltılmış harekette damga yok', () => {
    mockReduced(true)
    const [first = '', second = ''] = ranked(30, 20).map((t) => t.id)
    renderBoard(new Map([[first, 2], [second, 1]]))
    expect(leaders()).toEqual([])
  })
})

describe('ekran adı ve ses yuvaları', () => {
  it('durumdan ekran türetilir', () => {
    expect(displayScreenOf('lobby', null)).toBe('stage_intro')
    expect(displayScreenOf('revealed', null)).toBe('reveal')
    expect(displayScreenOf('finished', { isLast: true } as never)).toBe('final')
    expect(displayScreenOf('finished', null)).toBe('stage_end')
  })

  it('stage/board/final yuvaları geçişlere bağlı', () => {
    const snap = (status: string, version: number, extra: Record<string, unknown> = {}) => {
      const s = state({ status, stage: { ordinal: 1, is_last: extra.last === true } })
      if (s.session) s.session.version = version
      return snapshotOf(s)
    }
    expect(detectSlots(snap('revealed', 1), snap('scoreboard', 2))).toEqual(['board'])
    expect(detectSlots(snap('stage_results', 2), snap('finished', 3))).toEqual(['stage'])
    expect(detectSlots(snap('stage_results', 2), snap('finished', 3, { last: true }))).toEqual(['final'])
  })
})
