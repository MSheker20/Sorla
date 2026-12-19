import { act, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { DisplayState, VersusMatch } from '@/api/types'
import { previewBracket } from '@/features/studio/previewLogic'
import { createI18n } from '@/i18n'

import { DisplayView } from './DisplayView'
import { question, state, team, txt, type StateOptions } from './fixtures'
import { detectSlots, snapshotOf } from './soundSlots'

const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `e${String(i + 1)}`)

/** Sunucu yanıtı: geçerli eşleşme tablodaki ilk kararsız eşleşmedir (ya da `matchId`). */
function versusState(n: number, o: StateOptions & { matchId?: string; edit?: (m: VersusMatch) => VersusMatch }): DisplayState {
  const matches = previewBracket(ids(n)).map(o.edit ?? ((m) => m))
  const current = matches.find((m) => (o.matchId === undefined ? m.decided_by === null : m.id === o.matchId))
  if (current === undefined) throw new Error('eşleşme yok')
  const side = (id: string | null, label: string) => ({ id: id ?? '', label, text: txt(`Oyun ${(id ?? '').slice(1)}`) })
  return state({
    ...o,
    question: question({
      type: 'versus',
      text: txt('En iyi oyun?'),
      options: [side(current.entry_a_id, 'A'), side(current.entry_b_id, 'B')],
      versus: { match_id: current.id, matches, entries: ids(n).map((id) => ({ id, text: txt(`Oyun ${id.slice(1)}`) })) },
    }),
  })
}
const decide = (id: string, winner: string | null, by: VersusMatch['decided_by'] = 'votes') => (m: VersusMatch): VersusMatch =>
  m.id === id ? { ...m, winner_entry_id: winner, decided_by: winner === null ? null : by } : m

function show(s: DisplayState) {
  const i18n = createI18n()
  const ui = (x: DisplayState) => (
    <I18nextProvider i18n={i18n}>
      <DisplayView state={x} connected receivedAt={Date.now()} />
    </I18nextProvider>
  )
  const r = render(ui(s))
  return {
    update: (x: DisplayState) => {
      r.rerender(ui(x))
    },
    say: () => document.querySelector('[aria-live="polite"]')?.textContent,
  }
}

describe('"O mu bu mu" projeksiyonu', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('tablo: 5 girişte bay "tur atladı" yazar, geçerli eşleşme işaretlidir', () => {
    show(versusState(5, { status: 'question_shown' }))
    const table = screen.getByTestId('versus-bracket')
    expect(within(table).getAllByText('tur atladı')).toHaveLength(3)
    expect(within(table).getAllByRole('list')).toHaveLength(3)
    const current = table.querySelector('[aria-current="step"]')
    expect(current).toHaveTextContent('Oyun 4')
    expect(current).toHaveTextContent('Oyun 5')
    expect(screen.getByText('Eşleşme 1 / 4')).toBeInTheDocument()
  })

  it('16 girişte ilk tur tek başına, sonraki tur üç sütunlu tablo', () => {
    const v = show(versusState(16, { status: 'question_shown' }))
    expect(within(screen.getByTestId('versus-round')).getAllByRole('listitem')).toHaveLength(8)
    const second = (m: VersusMatch): VersusMatch => (m.id === '2-0' ? { ...m, entry_a_id: 'e1', entry_b_id: 'e3' } : m)
    v.update(versusState(16, { status: 'question_shown', matchId: '2-0', edit: second }))
    expect(within(screen.getByTestId('versus-bracket')).getAllByRole('list')).toHaveLength(3)
  })

  it('oylama: kaç grubun oy verdiği yazar; sayım yalnız sunucu gönderirse çizilir', () => {
    const teams = [team(1, { answered: true }), team(2), team(3)]
    const v = show(versusState(4, { status: 'answering', remaining_ms: 8000, time_limit_ms: 10_000, teams }))
    expect(screen.getByText('3 gruptan 1 grup oy verdi')).toBeInTheDocument()
    expect(screen.queryByTestId('vote-bar')).not.toBeInTheDocument()
    v.update(versusState(4, { status: 'answering', remaining_ms: 8000, teams, option_counts: { e1: 1, e2: 0 } }))
    expect(screen.getAllByTestId('vote-bar')[0]).toHaveStyle({ transform: 'scaleX(1)' })
  })

  it('sonuç: kazanan, yüzde, oy ve oy veren gruplar; beraberlikte kazanan yok', () => {
    const teams = [team(1, { option_id: 'e1', answer_order: 1 }), team(2, { option_id: 'e1', answer_order: 2 }), team(3, { option_id: 'e2', answer_order: 3 })]
    const v = show(versusState(4, { status: 'revealed', matchId: '1-0', edit: decide('1-0', 'e1'), teams, option_counts: { e1: 2, e2: 1 } }))
    const won = screen.getByRole('region', { name: 'Oyun 1' })
    expect(won).toHaveAttribute('data-result', 'won')
    expect(won).toHaveTextContent('%67')
    expect(won).toHaveTextContent('2 oy')
    expect(within(won).getByText('Grup 1')).toBeInTheDocument()
    v.update(versusState(4, { status: 'revealed', option_counts: { e1: 1, e2: 1 } }))
    expect(screen.getAllByText('Berabere').length).toBeGreaterThan(0)
    expect(document.querySelector('[data-result]')).toBeNull()
  })

  it('final sonuçlanınca ve oylama oyunu bitince şampiyonu gösterir', () => {
    const v = show(versusState(2, { status: 'revealed', matchId: '1-0', edit: decide('1-0', 'e2', 'coin'), option_counts: { e1: 1, e2: 1 } }))
    expect(within(screen.getByTestId('champion')).getByRole('heading', { name: 'Oyun 2' })).toBeInTheDocument()
    const champion = { question: txt('En iyi oyun?'), text: txt('Oyun 2') }
    v.update({ ...state({ status: 'stage_results', stage: { is_last: true } }), champion })
    expect(screen.getByTestId('champion')).toBeInTheDocument()
    expect(v.say()).toBe('Şampiyon: Oyun 2')
    expect(screen.queryByText('Etap sonucu')).not.toBeInTheDocument()
    v.update({ ...state({ status: 'finished', stage: { is_last: true } }), champion: { question: txt('En iyi oyun?'), text: txt('Oyun 2') } })
    expect(screen.getByTestId('champion')).toBeInTheDocument()
    expect(screen.queryByTestId('podium')).not.toBeInTheDocument()
  })

  it('duyurular: eşleşme, beraberlik ve kararı durum değişmeden okunur', () => {
    vi.useFakeTimers()
    const v = show(versusState(4, { status: 'answering', remaining_ms: 9000 }))
    act(() => {
      v.update(versusState(4, { status: 'revealed' }))
    })
    expect(v.say()).toBe('Berabere')
    act(() => {
      v.update(versusState(4, { status: 'revealed', matchId: '1-0', edit: decide('1-0', 'e2', 'host') }))
    })
    expect(v.say()).toBe('Kazanan: Oyun 2')
    act(() => {
      v.update(versusState(4, { status: 'question_shown', matchId: '1-1', edit: decide('1-0', 'e2') }))
    })
    expect(v.say()).toBe('Sıradaki eşleşme: Oyun 3 mı, Oyun 4 mı?')
  })

  it('sesler: kazanan "correct", beraberlik sessiz, karar gelince çalar, şampiyon "final"', () => {
    const snap = (s: DisplayState) => snapshotOf(s)
    const locked = snap(versusState(4, { status: 'locked' }))
    const tie = snap(versusState(4, { status: 'revealed' }))
    const won = snap(versusState(4, { status: 'revealed', matchId: '1-0', edit: decide('1-0', 'e1') }))
    expect(detectSlots(locked, won)).toEqual(['correct'])
    expect(detectSlots(locked, tie)).toEqual([])
    expect(detectSlots(tie, won)).toEqual(['correct'])
    expect(detectSlots(won, won)).toEqual([])
    expect(detectSlots(won, snap({ ...state({ status: 'stage_results' }), champion: { question: txt('En iyi oyun?'), text: txt('Oyun 1') } }))).toEqual([])
    expect(detectSlots(locked, snap(versusState(2, { status: 'revealed', matchId: '1-0', edit: decide('1-0', 'e1') })))).toEqual(['final'])
  })
})
