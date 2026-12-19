import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { HostState, VersusMatch } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import * as hostApiModule from './hostApi'
import { GAME_ID, makeGameOverview, makeQuestion, makeState, makeTeam } from './hostFixtures'
import { answerScope, availableControls, canCorrectQuestion } from './hostLogic'
import { HostPanel } from './HostPanel'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, getHostState: vi.fn(), getHostScoreEvents: vi.fn(), hostAction: vi.fn(), hostSubmitAnswer: vi.fn() }
})
vi.mock('./hostApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hostApi')>()
  return { ...actual, getHostGame: vi.fn(), hostSubmitVote: vi.fn() }
})
vi.mock('@/lib/sse', () => ({
  startSse: (opts: { onOpen?: () => void }) => {
    opts.onOpen?.()
    return () => undefined
  },
}))
const api = vi.mocked(client)
const hostApi = vi.mocked(hostApiModule)

const match = (id: string, round: number, over: Partial<VersusMatch> = {}): VersusMatch => ({
  id, round, slot: 0, entry_a_id: 'e1', entry_b_id: 'e2', winner_entry_id: null, decided_by: null, revote_used: false, ...over,
})

/** 3 giriş: m1 ilk tur, m2 final. */
function vs(status: string, current: 'm1' | 'm2', over: Partial<VersusMatch> = {}, state: Partial<HostState> = {}): HostState {
  const matches = [match('m1', 1), match('m2', 2)].map((m) => (m.id === current ? { ...m, ...over } : m))
  return makeState(status, {
    question: makeQuestion({
      type: 'versus',
      answer_mode: 'both',
      correct_option_id: null,
      text: { tr: 'En iyi oyun?' },
      options: [
        { id: 'e1', label: 'A', text: { tr: 'Satranç' }, is_correct: false },
        { id: 'e2', label: 'B', text: { tr: 'Tetris' }, is_correct: false },
      ],
      versus: { match_id: current, entries: [{ id: 'e1', text: { tr: 'Satranç' } }, { id: 'e2', text: { tr: 'Tetris' } }], matches },
    }),
    ...state,
  })
}
const primary = (s: HostState): string | undefined => availableControls(s).find((c) => c.primary)?.id

async function show(s: HostState): Promise<void> {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  setSession('host', 'shk_test', GAME_ID)
  api.getHostState.mockResolvedValue(s)
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <HostPanel gameId={GAME_ID} />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  await screen.findByTestId('primary-action')
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getHostScoreEvents.mockResolvedValue([])
  hostApi.getHostGame.mockResolvedValue(makeGameOverview())
  hostApi.hostSubmitVote.mockImplementation((_s, v) => Promise.resolve({ option_id: v.entryId, source: 'host', accepted_at: '', response_ms: null }))
  api.hostAction.mockResolvedValue({} as never)
})
afterEach(() => {
  clearSession('host')
})

describe('"O mu bu mu" host akışı', () => {
  it('birincil eylem tek düğmede sırayla ilerler', () => {
    expect(primary(vs('question_shown', 'm1'))).toBe('start_timer')
    expect(primary(vs('answering', 'm1'))).toBe('reveal')
    expect(primary(vs('locked', 'm1'))).toBe('reveal')
    expect(primary(vs('revealed', 'm1'))).toBe('resolve_tie')
    expect(primary(vs('revealed', 'm1', { winner_entry_id: 'e1', decided_by: 'votes' }))).toBe('next_match')
    expect(primary(vs('revealed', 'm2', { winner_entry_id: 'e1', decided_by: 'votes' }))).toBe('show_question')
    expect(primary(vs('revealed', 'm2', { winner_entry_id: 'e1', decided_by: 'votes' }, { next_question: undefined }))).toBe('end_stage')
    // Finali bitmeden etap bitirilemez; sunucu da reddeder.
    expect(availableControls(vs('revealed', 'm1')).map((c) => c.id)).not.toContain('end_stage')
    expect(canCorrectQuestion(vs('revealed', 'm2', { winner_entry_id: 'e1' }))).toBe(false)
  })

  it('düğme adları: sıradaki oylama, kazanan ve şampiyon', async () => {
    await show(makeState('lobby', { next_question: { game_question_id: 'q', type: 'versus', text: { tr: 'En iyi oyun?' }, options: [], correct_option_id: null, entry_count: 8 } }))
    expect(screen.getByTestId('primary-action')).toHaveTextContent('Tabloyu göster')
    expect(screen.getByText('8 giriş · 7 eşleşme')).toBeVisible()
  })

  it('finalde "Şampiyonu göster" yazar, canlı sayımı gösterir, puan ve doğru cevap düğmesi yoktur', async () => {
    await show(vs('locked', 'm2', {}, { option_counts: { e1: 3, e2: 1 } }))
    expect(screen.getByTestId('primary-action')).toHaveTextContent('Şampiyonu göster')
    expect(screen.getByText('3 oy')).toBeVisible()
    expect(screen.queryByText('Doğru cevabı göster')).toBeNull()
    expect(screen.queryByText(/10 puan/)).toBeNull()
  })

  it('beraberlikte Boşluk kura çeker; yeniden oylama bir kezdir', async () => {
    await show(vs('revealed', 'm1', { revote_used: true }))
    const panel = screen.getByTestId('versus-tie')
    expect(within(panel).queryByRole('button', { name: /Yeniden oylat/ })).toBeNull()
    fireEvent.keyDown(document.body, { key: ' ' })
    await waitFor(() => {
      expect(api.hostAction).toHaveBeenCalled()
    })
    expect(JSON.stringify(api.hostAction.mock.calls[0])).toContain('"mode":"coin"')
  })

  it('"Ben seçerim" girişi gönderir', async () => {
    await show(vs('revealed', 'm1'))
    await userEvent.click(screen.getByRole('button', { name: 'B: Tetris' }))
    const call = JSON.stringify(api.hostAction.mock.calls[0])
    expect(call).toContain('"mode":"host"')
    expect(call).toContain('"entry_id":"e2"')
  })

  it('A tuşu geçerli eşleşmeye oy yazar; verilen oy değiştirilemez', async () => {
    const voted = makeTeam(2, { answer: { option_id: 'e1', source: 'player', accepted_at: '', response_ms: null } })
    await show(vs('answering', 'm1', {}, { teams: [makeTeam(1), voted] }))
    const rows = screen.getAllByTestId('team-row')
    expect(within(rows[1] as HTMLElement).getByRole('button', { name: /: B$/ })).toBeDisabled()
    fireEvent.keyDown(document.body, { key: 'b' })
    await waitFor(() => {
      expect(hostApi.hostSubmitVote).toHaveBeenCalledWith('sess-1', { matchId: 'm1', teamId: 'team-id-1', entryId: 'e2' }, expect.any(String))
    })
    expect(api.hostSubmitAnswer).not.toHaveBeenCalled()
  })

  it('yeniden oylama yereldeki seçimleri ayırır', () => {
    expect(answerScope(vs('answering', 'm1').question)).not.toBe(answerScope(vs('answering', 'm1', { revote_used: true }).question))
  })
})
