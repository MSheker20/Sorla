import { render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import type { DisplayState } from '@/api/types'
import { createI18n } from '@/i18n'

import { boardWindow, cutInfo } from './derive'
import { DisplayView } from './DisplayView'
import { state, team } from './fixtures'

// 20'den fazla grup (açık girişte 100'e dek): tablo ilk 20 ya da kesmenin çevresi, lobi pul ızgarası.

function renderView(s: DisplayState) {
  return render(
    <I18nextProvider i18n={createI18n()}>
      <DisplayView state={s} connected receivedAt={Date.now()} />
    </I18nextProvider>,
  )
}

/** n grup, toplam azalan (eşitsiz); renk paleti 20'de sarar. */
function many(n: number, extra: (i: number) => Parameters<typeof team>[1] = () => ({})) {
  return Array.from({ length: n }, (_, i) =>
    team(i + 1, { total: (n - i) * 10, rank: i + 1, color: `team-${String((i % 20) + 1)}`, ...extra(i) }),
  )
}

const boardRanks = () =>
  within(screen.getByTestId('board'))
    .getAllByRole('group')
    .map((r) => Number(r.dataset.rank))

describe('boardWindow', () => {
  it('20 ve altı: hepsi; fazlası: ilk 20', () => {
    expect(boardWindow(20, null)).toEqual({ start: 0, end: 20 })
    expect(boardWindow(100, null)).toEqual({ start: 0, end: 20 })
  })

  it('kesme ilk 20 içindeyse baştan; dışındaysa çevresi; sonda taşmaz', () => {
    expect(boardWindow(100, { above: 19, tie: null })).toEqual({ start: 0, end: 20 })
    expect(boardWindow(100, { above: 30, tie: null })).toEqual({ start: 20, end: 40 })
    expect(boardWindow(40, { above: 38, tie: null })).toEqual({ start: 20, end: 40 })
  })

  it('eşit blok pencerede kalır; 20 satırdan uzunsa bloğun başından', () => {
    expect(boardWindow(100, { above: 28, tie: { start: 28, end: 33, slots: 2 } })).toEqual({ start: 20, end: 40 })
    expect(boardWindow(100, { above: 30, tie: { start: 30, end: 60, slots: 2 } })).toEqual({ start: 30, end: 50 })
  })
})

describe('büyük oyun: puan tablosu', () => {
  it('scoreboard: ilk 20 sıra ve kalanların özeti', () => {
    renderView(state({ status: 'scoreboard', teams: many(100) }))
    expect(boardRanks()).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
    expect(screen.getByTestId('board-more')).toHaveTextContent('+80 grup daha · sıranız telefonunuzda')
  })

  it('20 grupta özet yok', () => {
    renderView(state({ status: 'scoreboard', teams: many(20) }))
    expect(boardRanks()).toHaveLength(20)
    expect(screen.queryByTestId('board-more')).not.toBeInTheDocument()
  })

  it('stage_results: kesme 20 altındaysa çevresi, çizgi doğru satırda', () => {
    const teams = many(40)
    renderView(state({ status: 'stage_results', teams, stage: { advance_count: 30 } }))
    expect(cutInfo(teams, 30, false)).toEqual({ above: 30, tie: null })
    expect(boardRanks()).toEqual(Array.from({ length: 20 }, (_, i) => i + 21))
    const rows = within(screen.getByTestId('board')).getAllByRole('group')
    const lined = rows.findIndex((r) => r.querySelector('[data-testid="cut-line"]') !== null)
    expect(rows[lined]?.dataset.rank).toBe('31')
    expect(rows[lined - 1]?.dataset.outcome).toBe('advance')
    expect(rows[lined]?.dataset.outcome).toBe('out')
    expect(screen.getByTestId('board-more')).toHaveTextContent('↑ ilk 20 grup yukarıda')
  })
})

describe('büyük oyun: final ve lobi', () => {
  it('podyum alt listesi 10. sıraya dek, gerisi sayılır', () => {
    renderView(state({ status: 'finished', teams: many(100), stage: { is_last: true } }))
    const rest = within(screen.getByRole('list', { name: 'Diğer sıralar' }))
    expect(rest.getAllByRole('listitem')).toHaveLength(8) // 4–10 + özet
    expect(screen.getByTestId('podium-more')).toHaveTextContent('+90 grup daha')
  })

  it('çok eşit birinci: basamakta 3 pul + "+N", başlıkta en çok 5 ad', () => {
    renderView(state({ status: 'finished', teams: many(40, (i) => (i < 12 ? { rank: 1, total: 500 } : {})), stage: { is_last: true } }))
    const step = screen.getByTestId('podium').querySelector('[data-place="1"]') as HTMLElement
    expect(within(step).getAllByRole('img')).toHaveLength(3)
    expect(within(step).getByTestId('step-more')).toHaveTextContent('+9 grup')
    const banner = screen.getByTestId('final-banner')
    expect(banner).toHaveTextContent('Grup 5 · +7 grup')
    expect(banner).not.toHaveTextContent('Grup 6')
  })

  it('host katılımı kapatınca PIN, QR ve grup kodu anlatımı görünmez', () => {
    const s = state({ status: 'lobby', teams: many(3) })
    renderView({ ...s, join_closed: true })
    expect(screen.getByRole('heading', { name: 'Katılım kapandı' })).toBeInTheDocument()
    expect(screen.queryByTestId('qr-card')).toBeNull()
    expect(screen.queryByText('Kartındaki kod')).toBeNull()
  })

  it('açık giriş lobisi: 20 üstünde pul ızgarası ve son katılan 6 grup', () => {
    const s = state({ status: 'lobby', teams: many(73, () => ({ connected: true })) })
    renderView({ ...s, join: { pin: '482913', url: 'http://localhost/play#p=482913' } })
    const grid = screen.getByTestId('lobby-grid')
    expect(within(grid).getAllByRole('listitem')).toHaveLength(73)
    expect(screen.getByText('Son katılanlar')).toBeInTheDocument()
    expect(screen.getByText('Grup 73')).toBeInTheDocument()
    expect(screen.queryByText('Grup 67')).not.toBeInTheDocument()
  })

  it('hazır grup lobisi: ızgaranın altında bekleyen gruplar', () => {
    renderView(state({ status: 'lobby', teams: many(40, (i) => ({ connected: i >= 3 })) }))
    expect(screen.getByText('Bekleyen: 3 grup')).toBeInTheDocument()
    expect(screen.getByText('Grup 1')).toBeInTheDocument()
    expect(screen.queryByText('Grup 40')).not.toBeInTheDocument()
  })

  it('lobi: 20 grupta adlı liste kalır', () => {
    renderView(state({ status: 'lobby', teams: many(20) }))
    expect(screen.queryByTestId('lobby-grid')).not.toBeInTheDocument()
    expect(screen.getByText('Grup 20')).toBeInTheDocument()
  })
})
