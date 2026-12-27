import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { HostState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import HostPage from '@/routes/HostPage'

import { GAME_ID, makeGameOverview, makeQuestion, makeState } from './hostFixtures'
import * as hostApiModule from './hostApi'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return {
    ...actual,
    hostLogout: vi.fn(),
    getHostState: vi.fn(),
    getHostScoreEvents: vi.fn(),
    hostAction: vi.fn(),
  }
})
vi.mock('./hostApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hostApi')>()
  return { ...actual, getHostGame: vi.fn() }
})
vi.mock('@/lib/sse', () => ({
  startSse: (opts: { onOpen?: () => void }) => {
    opts.onOpen?.()
    return () => undefined
  },
}))

const api = vi.mocked(client)
const hostApi = vi.mocked(hostApiModule)

function renderHost(): void {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/host/${GAME_ID}`]}>
          <Routes>
            <Route path="host/:gameId" element={<HostPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
}

/** "Düzelt ve ayarlar" çekmecesi M ile açılır. */
async function openPanel(): Promise<void> {
  await screen.findByTestId('primary-action')
  fireEvent.keyDown(document.body, { key: 'm' })
  await screen.findByRole('region', { name: 'Düzelt ve ayarlar' })
}

function signIn(state: HostState): void {
  setSession('host', 'shk_test', GAME_ID)
  api.getHostState.mockResolvedValue(state)
}

const revealedQuestion = makeQuestion({ status: 'revealed' })

beforeEach(() => {
  vi.clearAllMocks()
  clearSession('host')
  api.getHostScoreEvents.mockResolvedValue([])
  hostApi.getHostGame.mockResolvedValue(makeGameOverview())
})
afterEach(() => {
  clearSession('host')
})

describe('oturum ayarları', () => {
  it('set_players_enabled anahtarı enabled parametresini tersler', async () => {
    const user = userEvent.setup()
    signIn(makeState('lobby'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('lobby') })
    renderHost()
    await openPanel()
    const sw = await screen.findByRole('switch', { name: /Yarışmacı ekranı açık/ })
    expect(sw).toHaveAttribute('aria-checked', 'true')
    await user.click(sw)
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'set_players_enabled', 7, { enabled: false }, expect.any(String))
  })

  it('cevaplama sürerken yalnız şık anahtarı kalır; set_options_with_timer gönderir', async () => {
    signIn(makeState('answering'))
    renderHost()
    await openPanel()
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('answering') })
    const sw = screen.getByRole('switch')
    expect(sw).toHaveAccessibleName(/Şıklar süreyle birlikte gelsin/)
    fireEvent.click(sw)
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'set_options_with_timer', 7, { enabled: true }, expect.any(String))
    expect(screen.queryByLabelText('İçerik dili')).toBeNull()
  })

  it('set_locale seçilen dili gönderir', async () => {
    const user = userEvent.setup()
    signIn(makeState('revealed', { question: revealedQuestion }))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('revealed', { question: revealedQuestion }) })
    renderHost()
    await openPanel()
    await user.selectOptions(await screen.findByLabelText('İçerik dili'), 'en')
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'set_locale', 7, { locale: 'en' }, expect.any(String))
  })
})

describe('düzeltmeler', () => {
  it('soru iptali onaydan sonra sq_id ve neden ile gider', async () => {
    const user = userEvent.setup()
    signIn(makeState('revealed', { question: revealedQuestion }))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('revealed', { question: revealedQuestion }) })
    renderHost()
    await openPanel()
    await user.click(screen.getByRole('button', { name: 'Soruyu iptal et' }))
    const dialog = screen.getByRole('dialog', { name: 'Soru iptal edilsin mi?' })
    expect(dialog).toHaveTextContent('geri alınır')
    expect(api.hostAction).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Soruyu iptal et' }))
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'void_question', 7, { sq_id: 'sq-1', reason: 'Soru iptal edildi' }, expect.any(String))
  })

  it('rekey dokunulan şıkkı gönderir; zaten doğru olan şık seçilemez', async () => {
    const user = userEvent.setup()
    signIn(makeState('scoreboard', { question: revealedQuestion }))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('scoreboard', { question: revealedQuestion }) })
    renderHost()
    await openPanel()
    const group = screen.getByRole('group', { name: 'Doğru cevap' })
    expect(within(group).getByRole('button', { name: /Gizli doğru/ })).toBeDisabled()
    await user.click(within(group).getByRole('button', { name: /İstanbul/ }))
    expect(api.hostAction).toHaveBeenCalledWith(
      'sess-1',
      'rekey',
      7,
      { sq_id: 'sq-1', correct_option_id: 'opt-a', reason: 'Cevap anahtarı düzeltildi' },
      expect.any(String),
    )
    expect(await screen.findByText(/puanlar yeniden hesaplandı/)).toBeInTheDocument()
  })

  it('soru revealed değilken düzeltme paneli yoktur', async () => {
    signIn(makeState('answering'))
    renderHost()
    await openPanel()
    expect(screen.queryByRole('region', { name: 'Bu sorunun doğru cevabı' })).toBeNull()
  })
})

describe('klavye kısayolları', () => {
  const key = (k: string, extra: KeyboardEventInit = {}, target: Element = document.body): void => {
    fireEvent.keyDown(target, { key: k, ...extra })
  }

  it('Boşluk birincil eylemdir; odak bir düğmedeyken düğmenindir', async () => {
    signIn(makeState('question_shown'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('answering') })
    renderHost()
    await screen.findByRole('button', { name: 'Süreyi başlat' })
    key(' ', {}, screen.getByRole('button', { name: 'Klavye kısayolları' }))
    expect(api.hostAction).not.toHaveBeenCalled()
    key(' ')
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'start_timer', 7, {}, expect.any(String))
  })

  it('durum değişince birincil düğme kısa süre kilitlenir: basılı kalan Boşluk sonraki adımı tetiklemez', async () => {
    signIn(makeState('question_shown'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('answering') })
    renderHost()
    await screen.findByRole('button', { name: 'Süreyi başlat' })
    key(' ')
    const lock = await screen.findByRole('button', { name: 'Cevapları kilitle' })
    expect(lock).toHaveAttribute('aria-disabled', 'true')
    key(' ', { repeat: true })
    key(' ')
    expect(api.hostAction).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(lock).not.toHaveAttribute('aria-disabled')
    })
  })

  it('harfler düğme odaktayken de çalışır; yazı alanında ve Ctrl ile çalışmaz', async () => {
    signIn(makeState('answering'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('answering') })
    renderHost()
    await openPanel()
    key('l', {}, screen.getByLabelText('Neden'))
    key('l', { ctrlKey: true })
    expect(api.hostAction).not.toHaveBeenCalled()
    key('+', {}, screen.getByRole('button', { name: /Duraklat/ }))
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'add_time', 7, { seconds: 10 }, expect.any(String))
  })

  it('Cevabı aç: kısa Boşluk çalışmaz, 0.6 sn basılı tutmak çalışır', async () => {
    signIn(makeState('locked'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('revealed') })
    renderHost()
    await screen.findByRole('button', { name: 'Cevabı aç' })
    vi.useFakeTimers()
    try {
      key(' ')
      act(() => {
        vi.advanceTimersByTime(300)
      })
      fireEvent.keyUp(document.body, { key: ' ' })
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(api.hostAction).not.toHaveBeenCalled()
      key(' ')
      act(() => {
        vi.advanceTimersByTime(600)
      })
      expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'reveal', 7, {}, expect.any(String))
    } finally {
      vi.useRealTimers()
    }
  })

  it('M çekmeceyi açar, Esc kapatır; açık pencerede arkadaki kısayollar çalışmaz', async () => {
    signIn(makeState('answering'))
    renderHost()
    await openPanel()
    key('Escape')
    expect(screen.queryByRole('region', { name: 'Düzelt ve ayarlar' })).toBeNull()
    key('?')
    await screen.findByRole('dialog', { name: 'Klavye kısayolları' })
    key('l')
    key(' ')
    expect(api.hostAction).not.toHaveBeenCalled()
  })
})

describe('kumanda çubuğu', () => {
  it('soru iptali seçenek sorar; ardından sıradaki soru kendiliğinden gösterilir', async () => {
    const user = userEvent.setup()
    signIn(makeState('question_shown'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('scoreboard') })
    renderHost()
    await openPanel()
    await user.click(screen.getByRole('button', { name: 'Soruyu iptal et' }))
    expect(api.hostAction).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Puansız iptal et/ }))
    await waitFor(() => {
      expect(api.hostAction.mock.calls.map((c) => [c[1], c[3]])).toEqual([['skip', { discard: true }], ['show_question', {}]])
    })
  })

  it('sırada yalnız ertelenen soru kaldıysa kendiliğinden açılmaz', async () => {
    const user = userEvent.setup()
    signIn(makeState('question_shown'))
    const after = makeState('scoreboard')
    if (after.next_question) after.next_question.game_question_id = 'q-1'
    api.hostAction.mockResolvedValue({ applied: true, state: after })
    renderHost()
    await openPanel()
    await user.click(screen.getByRole('button', { name: 'Soruyu iptal et' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Sonra tekrar sor/ }))
    expect(await screen.findByRole('button', { name: 'Sonraki soruyu göster' })).toBeInTheDocument()
    expect(api.hostAction).toHaveBeenCalledTimes(1)
  })

  it('eşitlikte tam sayıda grup seçilmeden kesinleşmez; seçim gövdede gider', async () => {
    const user = userEvent.setup()
    signIn(
      makeState('stage_results', {
        results: {
          ranking: [1, 2].map((n) => ({ team_id: `team-id-${String(n)}`, rank: 1, total: 10, correct_count: 1, tiebreak_points: 0 })),
          tie: { rank: 1, team_ids: ['team-id-1', 'team-id-2'], slots: 1 },
          tiebreak: null,
          questions: [],
        },
      }),
    )
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('stage_results') })
    renderHost()
    const finalize = await screen.findByRole('button', { name: 'Etabı kesinleştir' })
    expect(finalize).toBeDisabled()
    await user.click(screen.getAllByRole('checkbox')[1] as HTMLElement)
    expect(finalize).toBeEnabled()
    await user.click(finalize)
    expect(api.hostAction).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Kesinleştir' }))
    expect(api.hostAction).toHaveBeenCalledWith(
      'sess-1',
      'finalize',
      7,
      { tie_resolution: { advancing_team_ids: ['team-id-2'] } },
      expect.any(String),
    )
  })

  it('birincilik eşitse tur dururken de seçim yapılmadan kesinleşmez; ortak birincilikte bütün gruplar gider', async () => {
    const user = userEvent.setup()
    signIn(
      makeState('stage_results', {
        results: {
          ranking: [1, 2].map((n) => ({ team_id: `team-id-${String(n)}`, rank: 1, total: 10, correct_count: 1, tiebreak_points: 0 })),
          tie: { rank: 1, team_ids: ['team-id-1', 'team-id-2'], slots: 1, final: true },
          tiebreak: { rounds_played: 0, questions_left: 1 },
          questions: [],
        },
      }),
    )
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('stage_results') })
    renderHost()
    expect(await screen.findByRole('button', { name: 'Eşitlik turu başlat' })).toBeEnabled()
    const finalize = screen.getByRole('button', { name: 'Etabı kesinleştir' })
    expect(finalize).toBeDisabled()
    await user.click(screen.getByRole('radio', { name: 'Ortak birincilik' }))
    await user.click(finalize)
    await user.click(screen.getByRole('button', { name: 'Kesinleştir' }))
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'finalize', 7, { tie_resolution: { advancing_team_ids: ['team-id-1', 'team-id-2'] } }, expect.any(String))
  })
})

describe('telefon sekmeleri', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('kumanda her sekmede görünür; süre başlayınca Gruplar sekmesi kendiliğinden öne gelir', async () => {
    signIn(makeState('question_shown'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('answering') })
    renderHost()
    expect(await screen.findByRole('tab', { name: 'Soru' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryAllByTestId('team-row')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Süreyi başlat' }))
    expect(await screen.findByRole('tab', { name: 'Gruplar 0/2' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByTestId('team-row')).toHaveLength(2)
    fireEvent.click(screen.getByRole('tab', { name: 'Düzelt' }))
    expect(screen.getByRole('timer', { name: 'Kalan süre' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cevapları kilitle' })).toBeInTheDocument()
  })

  it('Sol/Sağ ok tuşları sekmeler arasında gezinir ve odağı taşır', async () => {
    signIn(makeState('question_shown'))
    renderHost()
    fireEvent.keyDown(await screen.findByRole('tab', { name: 'Soru' }), { key: 'ArrowRight' })
    const teams = screen.getByRole('tab', { name: 'Gruplar' })
    expect(teams).toHaveAttribute('aria-selected', 'true')
    expect(teams).toHaveFocus()
    fireEvent.keyDown(teams, { key: 'ArrowLeft' })
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Soru' }), { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Düzelt' })).toHaveAttribute('aria-selected', 'true')
  })
  it('etapsız oyun tek düğme ve tek onayla biter; E kısayolu da onay ister, "etap" yazmaz', async () => {
    const user = userEvent.setup()
    const state = makeState('scoreboard')
    if (state.session) state.session.stage_count = 1
    signIn(state)
    api.hostAction.mockResolvedValue({ applied: true, state })
    renderHost()
    await screen.findByTestId('primary-action')
    await user.keyboard('e')
    expect(api.hostAction).not.toHaveBeenCalled()
    const dialog = screen.getByRole('dialog', { name: 'Oyun bitsin mi?' })
    expect(dialog).toHaveTextContent('Sorulmamış sorular oynanmaz.')
    expect(document.body.textContent).not.toMatch(/etap/i)
    await user.click(within(dialog).getByRole('button', { name: 'Bitir' }))
    expect(api.hostAction).toHaveBeenCalledExactlyOnceWith('sess-1', 'end_stage', 7, { finalize: true }, expect.any(String))
  })
})
