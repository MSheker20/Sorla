import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { HostState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import HostPage from '@/routes/HostPage'

import { GAME_ID, makeGameOverview, makeQuestion, makeState, makeTeam } from './hostFixtures'
import * as hostApiModule from './hostApi'
import { shortcutFor } from './hostLogic'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return {
    ...actual,
    hostLogout: vi.fn(),
    getHostState: vi.fn(),
    getHostScoreEvents: vi.fn(),
    hostAction: vi.fn(),
    hostSubmitAnswer: vi.fn(),
    hostDeleteAnswer: vi.fn(),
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
    const sw = await screen.findByRole('switch', { name: /Yarışmacı ekranı açık/ })
    expect(sw).toHaveAttribute('aria-checked', 'true')
    await user.click(sw)
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'set_players_enabled', 7, { enabled: false }, expect.any(String))
  })

  it('cevaplama sürerken anahtar ve dil seçimi çizilmez', async () => {
    signIn(makeState('answering'))
    renderHost()
    await screen.findByRole('button', { name: 'Kilitle' })
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByLabelText('İçerik dili')).toBeNull()
  })

  it('set_locale seçilen dili gönderir', async () => {
    const user = userEvent.setup()
    signIn(makeState('revealed', { question: revealedQuestion }))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('revealed', { question: revealedQuestion }) })
    renderHost()
    await user.selectOptions(await screen.findByLabelText('İçerik dili'), 'en')
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'set_locale', 7, { locale: 'en' }, expect.any(String))
  })
})

describe('düzeltmeler', () => {
  it('void_question neden olmadan açılmaz; neden yazılınca sq_id ve reason gider', async () => {
    const user = userEvent.setup()
    signIn(makeState('revealed', { question: revealedQuestion }))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('revealed', { question: revealedQuestion }) })
    renderHost()
    await user.click(await screen.findByRole('button', { name: 'Soruyu iptal et', expanded: false }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('geri alınır')
    const submitBtn = within(dialog).getByRole('button', { name: 'Soruyu iptal et' })
    expect(submitBtn).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Neden'), 'Yanlış soru')
    await user.click(submitBtn)
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'void_question', 7, { sq_id: 'sq-1', reason: 'Yanlış soru' }, expect.any(String))
  })

  it('rekey yeni doğru şıkkı ve nedeni gönderir; mevcut doğru şık listede yoktur', async () => {
    const user = userEvent.setup()
    signIn(makeState('scoreboard', { question: revealedQuestion }))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('scoreboard', { question: revealedQuestion }) })
    renderHost()
    await user.click(await screen.findByRole('button', { name: 'Doğru şıkkı düzelt' }))
    const form = screen.getByRole('group', { name: 'Doğru şıkkı düzelt' })
    expect(within(form).queryByRole('radio', { name: /Gizli doğru/ })).toBeNull()
    await user.click(within(form).getByRole('radio', { name: /A\s*İstanbul/ }))
    await user.type(within(form).getByLabelText('Neden'), 'Anahtar yanlıştı')
    await user.click(within(form).getByRole('button', { name: 'Doğruyu değiştir' }))
    expect(api.hostAction).toHaveBeenCalledWith(
      'sess-1',
      'rekey',
      7,
      { sq_id: 'sq-1', correct_option_id: 'opt-a', reason: 'Anahtar yanlıştı' },
      expect.any(String),
    )
  })

  it('soru revealed değilken düzeltme paneli yoktur', async () => {
    signIn(makeState('answering'))
    renderHost()
    await screen.findByRole('button', { name: 'Kilitle' })
    expect(screen.queryByRole('region', { name: 'Düzeltmeler' })).toBeNull()
  })
})

describe('cevap silme', () => {
  it('neden yazılınca DELETE çağrısı sq_id ile yapılır', async () => {
    const user = userEvent.setup()
    const base = makeState('answering')
    const state = makeState('answering', {
      question: base.question && { ...base.question, answer_mode: 'both' },
      teams: [makeTeam(1, { answer: { option_id: 'opt-a', source: 'player', accepted_at: '2026-12-01T10:00:01Z', response_ms: 900 } }), makeTeam(2)],
    })
    signIn(state)
    api.hostDeleteAnswer.mockResolvedValue({})
    renderHost()
    await user.click(await screen.findByRole('button', { name: 'Değiştir' }))
    const del = screen.getByRole('button', { name: 'Cevabı sil' })
    expect(del).toBeDisabled()
    await user.type(within(del.closest('form') as HTMLElement).getByLabelText('Neden'), 'Yanlış gruba girildi')
    await user.click(del)
    expect(api.hostDeleteAnswer).toHaveBeenCalledWith('sess-1', { sqId: 'sq-1', teamId: 'team-id-1', reason: 'Yanlış gruba girildi' })
  })
})

describe('klavye kısayolları', () => {
  it('Boşluk süreyi başlatır; ipucu ekranda görünür', async () => {
    signIn(makeState('question_shown'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('answering') })
    renderHost()
    const hints = await screen.findByTestId('shortcut-hints')
    expect(hints).toHaveTextContent('Boşluk')
    fireEvent.keyDown(document.body, { key: ' ' })
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'start_timer', 7, {}, expect.any(String))
  })

  it('durum değişince telefon sekmesi korunur (görünüm yeniden kurulmaz)', async () => {
    signIn(makeState('question_shown'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('answering') })
    renderHost()
    fireEvent.click(await screen.findByRole('tab', { name: 'Gruplar' }))
    fireEvent.keyDown(document.body, { key: ' ' })
    expect(await screen.findByRole('heading', { name: 'Süre akıyor' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Gruplar' })).toHaveAttribute('aria-selected', 'true')
  })

  it('odak button ya da input içindeyken kısayol çalışmaz', async () => {
    const user = userEvent.setup()
    signIn(makeState('answering'))
    renderHost()
    const btn = await screen.findByRole('button', { name: 'Duraklat' })
    btn.focus()
    fireEvent.keyDown(btn, { key: ' ' })
    fireEvent.keyDown(btn, { key: 'l' })
    expect(api.hostAction).not.toHaveBeenCalled()
    await user.click(screen.getByText('Oturumu iptal et', { selector: 'summary' }))
    const input = screen.getByLabelText(/ABORT yazın/)
    fireEvent.keyDown(input, { key: 'l' })
    expect(api.hostAction).not.toHaveBeenCalled()
  })

  it('L kilitler, T +10 sn ekler; Ctrl ile birlikte çalışmaz', async () => {
    signIn(makeState('answering'))
    api.hostAction.mockResolvedValue({ applied: true, state: makeState('answering') })
    renderHost()
    await screen.findByRole('button', { name: 'Kilitle' })
    fireEvent.keyDown(document.body, { key: 'l', ctrlKey: true })
    expect(api.hostAction).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 't' })
    expect(api.hostAction).toHaveBeenCalledWith('sess-1', 'add_time', 7, { seconds: 10 }, expect.any(String))
  })

  it('cevabı aç ve iptal için kısayol yoktur (kilitli durumda Boşluk işlemez)', async () => {
    signIn(makeState('locked'))
    renderHost()
    await screen.findByRole('button', { name: 'Cevabı aç (basılı tut)' })
    fireEvent.keyDown(document.body, { key: ' ' })
    fireEvent.keyDown(document.body, { key: 'r' })
    fireEvent.keyDown(document.body, { key: 'a' })
    expect(api.hostAction).not.toHaveBeenCalled()
  })
})

describe('telefon sekmeleri', () => {
  it('durum kartı (süre ve eylemler) her sekmede görünür; soru önizlemesi yalnız Soru sekmesinde', async () => {
    signIn(makeState('answering'))
    renderHost()
    fireEvent.click(await screen.findByRole('tab', { name: 'Gruplar' }))
    const status = screen.getByRole('region', { name: 'Durum' })
    let el: HTMLElement | null = status
    while (el !== null) {
      expect(el.className).not.toContain('max-lg:hidden')
      el = el.parentElement
    }
    expect(within(status).getByRole('timer', { name: 'Kalan süre' })).toBeInTheDocument()
  })

  it('Sol/Sağ ok tuşları sekmeler arasında gezinir ve odağı taşır', async () => {
    signIn(makeState('answering'))
    renderHost()
    const question = await screen.findByRole('tab', { name: 'Soru' })
    fireEvent.keyDown(question, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Gruplar' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Gruplar' })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Gruplar' }), { key: 'ArrowLeft' })
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Soru' }), { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Düzelt' })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('shortcutFor', () => {
  it('durum başına Boşluk eşlemesi ve izin dışı eylemlerin elenmesi', () => {
    const id = (status: string, key = ' '): string | null => {
      const a = shortcutFor(makeState(status), key)
      return a === null ? null : a.kind === 'control' ? a.id : a.kind
    }
    expect(id('lobby')).toBe('show_question')
    expect(id('question_shown')).toBe('start_timer')
    expect(id('answering')).toBe('pause')
    expect(id('paused')).toBe('resume')
    expect(id('revealed')).toBe('show_scoreboard')
    expect(id('scoreboard')).toBe('show_question')
    expect(id('locked')).toBeNull()
    expect(id('stage_results')).toBeNull()
    expect(id('answering', 'l')).toBe('close')
    expect(id('lobby', 'l')).toBeNull()
    expect(id('answering', 't')).toBe('add_time')
    expect(id('question_shown', 't')).toBeNull()
    const noNext = makeState('scoreboard')
    delete noNext.next_question
    expect(shortcutFor(noNext, ' ')).toEqual({ kind: 'control', id: 'end_stage' })
    expect(shortcutFor(makeState('answering'), 'x')).toBeNull()
  })
})
