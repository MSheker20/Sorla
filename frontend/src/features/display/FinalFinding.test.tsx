import { render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, expect, it, vi } from 'vitest'

import type { DisplayFinding, DisplayState, FinalView } from '@/api/types'
import { createI18n } from '@/i18n'

import { DisplayView } from './DisplayView'
import { state, team, txt } from './fixtures'

function reduced(on: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: on && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}
afterEach(() => {
  vi.unstubAllGlobals()
})

function final(view: FinalView, summary?: DisplayFinding): DisplayState {
  return { ...state({ status: 'finished', stage: { is_last: true } }), final_view: view, ...(summary === undefined ? {} : { summary }) }
}
const ui = (s: DisplayState, i18n = createI18n()) => (
  <I18nextProvider i18n={i18n}>
    <DisplayView state={s} connected receivedAt={0} />
  </I18nextProvider>
)
const HARDEST: DisplayFinding = {
  question: {
    text: txt('Zor **soru**'),
    options: ['A', 'B', 'C'].map((label, i) => ({ label, text: txt(`Şık ${label}`), count: [1, 0, 5][i] ?? 0, correct: i === 0 })),
    correct: 1,
    teams: 6,
    top_wrong: { option: 'C', count: 5 },
  },
}
const { id, name, color, shape, fill } = team(1)
const TEAM = { id, name, color, shape, fill }

it('en zor soru: doğru şık işaretli, en çok yanıltan şık ayrı bir an olarak sonra gelir', () => {
  reduced(false)
  const i18n = createI18n()
  const view = render(ui(final('podium'), i18n))
  expect(screen.getByTestId('podium')).toBeInTheDocument()
  view.rerender(ui(final('hardest', HARDEST), i18n))
  expect(screen.queryByTestId('podium')).toBeNull()
  expect(screen.getByRole('heading', { name: 'En zor soru' })).toBeInTheDocument()
  expect(document.querySelector('[data-correct="true"]')).toHaveTextContent('Şık A')
  const list = screen.getByRole('list').parentElement
  const wrong = screen.getByText('5 grup C dedi!')
  const delay = (el: HTMLElement | null): number => parseInt(el?.style.animationDelay ?? '', 10)
  expect(delay(list)).toBeGreaterThan(0)
  expect(delay(wrong)).toBeGreaterThan(delay(list))
  // Ekran okuyucu: bulgu değişimi duyurulur.
  expect(screen.getByText('En zor soru: Zor soru 6 gruptan 1 grup bildi')).toBeInTheDocument()
})

it('tek grubun seçtiği yanlış şık ayrıca duyurulmaz', () => {
  reduced(false)
  if (HARDEST.question === undefined) throw new Error('soru yok')
  render(ui(final('hardest', { question: { ...HARDEST.question, top_wrong: { option: 'B', count: 1 } } })))
  expect(screen.queryByText(/dedi!/)).toBeNull()
})

it('Şimşek ve Durdurulamayanlar: grup adı gecikmeli damgalanır, çok eşitlikte "+N"', () => {
  reduced(false)
  const i18n = createI18n()
  const view = render(ui(final('fastest', { teams: [TEAM], avg_ms: 2140 }), i18n))
  expect(screen.getByRole('heading', { name: 'Şimşek' })).toBeInTheDocument()
  expect(screen.getByText('Grup 1').closest('.d-stamp')).not.toBeNull()
  expect(screen.getByText('Doğru cevaplarında ortalama 2,1 saniye')).toBeInTheDocument()
  view.rerender(ui(final('streak', { teams: Array.from({ length: 7 }, (_, i) => ({ ...TEAM, id: String(i) })), length: 4 }), i18n))
  expect(screen.getByRole('heading', { name: 'Durdurulamayanlar' })).toBeInTheDocument()
  expect(screen.getAllByText('Grup 1')).toHaveLength(5)
  expect(screen.getByText('+2 grup')).toBeInTheDocument()
  expect(screen.getByText('Üst üste 4 doğru')).toBeInTheDocument()
})

it('azaltılmış harekette sonuç beklemeden görünür', () => {
  reduced(true)
  render(ui(final('fastest', { teams: [TEAM], avg_ms: 2000 })))
  expect(screen.getByText('Grup 1').closest('.d-stamp')).toBeNull()
  expect(screen.getByTestId('final-finding').innerHTML).not.toContain('animation-delay')
})
