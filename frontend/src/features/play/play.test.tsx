import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { JSX } from 'react'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { getToken, setSession } from '@/api/session'
import type { PlaySession, PlayState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { formatCode, normalizeCode } from './code'
import { JoinScreen } from './JoinScreen'
import { isVoteOnly } from './own'
import { PlayScreen } from './PlayScreen'

const { playJoinMock, playPinMock, postAnswerMock } = vi.hoisted(() => ({
  playJoinMock: vi.fn(),
  playPinMock: vi.fn(),
  postAnswerMock: vi.fn(),
}))

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, playJoin: playJoinMock, playPin: playPinMock, postPlayAnswer: postAnswerMock }
})

function wrap(ui: JSX.Element): JSX.Element {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en')
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return (
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </I18nextProvider>
  )
}

const THEME_STYLE_ID = 'theme-overrides'
const THEME = {
  colors: { background: '#101820', surface: '#1b2733', text: '#f2f2f2', primary: '#ffb000', on_primary: '#101820', accent: '#00a6a6' },
  font_family: 'system', style: 'stamp',
  assets: {},
}

const TEAM = {
  id: 't1',
  number: 3,
  name: { text: 'Blue Eagles', locale: 'en' },
  color: 'team-1',
  shape: 'circle',
  fill: 'solid',
}

function makeState(
  over: Omit<Partial<PlayState>, 'session'> & {
    status?: string
    session?: Partial<PlaySession>
  } = {},
): PlayState {
  const { status = 'answering', session, ...rest } = over
  return {
    server_now: '2026-12-01T10:00:00Z',
    team: TEAM,
    session: {
      status,
      version: 1,
      rev: 1,
      deadline_at: null,
      remaining_ms: 20_000,
      host_connected: true,
      content_locale: 'en',
      ordinal: 1,
      total_questions: 5,
      time_limit_ms: null,
      ...session,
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
      {
        team_id: 't1',
        number: 3,
        name: { text: 'Blue Eagles', locale: 'en' },
        color: 'team-1',
        shape: 'circle',
        fill: 'solid',
        total: 120,
        rank: 2,
      },
      {
        team_id: 't2',
        number: 4,
        name: { text: 'Red Cats', locale: 'en' },
        color: 'team-2',
        shape: 'square',
        fill: 'solid',
        total: 150,
        rank: 1,
      },
    ],
    available_locales: ['en'],
    ...rest,
  }
}

/** Şık düğmeleri (üst çubuktaki dil seçici hariç). */
function optionButtons(): HTMLElement[] {
  return within(screen.getByRole('group', { name: 'Answer options' })).getAllByRole('button')
}

function renderScreen(state: PlayState, offline = false): void {
  render(wrap(<PlayScreen state={state} offline={offline} receivedAt={Date.now()} />))
}

beforeEach(() => {
  playJoinMock.mockReset()
  playPinMock.mockReset()
  postAnswerMock.mockReset()
})

describe('kod biçimleme', () => {
  it('tire, boşluk, küçük harf ve karışan karakterleri toleranslı işler', () => {
    expect(normalizeCode('ab12-cd34')).toBe('AB12CD34')
    expect(normalizeCode(' ab 12 oi lx9 ')).toBe('AB12011X')
    expect(formatCode('AB12CD34')).toBe('AB12-CD34')
    expect(formatCode('AB1')).toBe('AB1')
  })
})

describe('kod girişi', () => {
  it('biçimlenmiş kodu normalleştirip playJoin çağırır', async () => {
    playJoinMock.mockResolvedValue({})
    const user = userEvent.setup()
    render(wrap(<JoinScreen />))
    const input = screen.getByLabelText('PIN or team code')
    expect(screen.getByRole('button', { name: 'Join' })).toBeDisabled()
    await user.type(input, 'ab12-cd34')
    expect(input).toHaveValue('AB12-CD34')
    await user.click(screen.getByRole('button', { name: 'Join' }))
    expect(playJoinMock).toHaveBeenCalledTimes(1)
    expect(playJoinMock).toHaveBeenCalledWith({ code: 'AB12CD34' })
  })

  it('geçersiz kodu errors.<kod> ile gösterir', async () => {
    playJoinMock.mockRejectedValue(new ApiError('invalid_code', 404))
    render(wrap(<JoinScreen initialCode="ZZZZ9999" />))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText(/not valid|invalid/i)).toBeInTheDocument()
    expect(within(alert).getByText(/scan the QR/i)).toBeInTheDocument()
  })

  it('#c= ile gelen kodla otomatik katılmayı dener', async () => {
    playJoinMock.mockResolvedValue({})
    render(wrap(<JoinScreen initialCode="ab12-cd34" />))
    await waitFor(() => {
      expect(playJoinMock).toHaveBeenCalledWith({ code: 'AB12CD34' })
    })
  })
})

describe('PIN ile açık giriş', () => {
  it('PIN doğrulanır, grup adı sorulur ve playJoin pin + team_name ile çağrılır', async () => {
    playPinMock.mockResolvedValue({ game_id: 'g1', title: 'Quiz night' })
    playJoinMock.mockResolvedValue({})
    const onJoined = vi.fn()
    const user = userEvent.setup()
    render(wrap(<JoinScreen onJoined={onJoined} />))
    const pin = screen.getByLabelText('PIN or team code')
    await user.type(pin, '123456')
    expect(pin).toHaveValue('123456')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(playPinMock).toHaveBeenCalledWith('123456')
    const name = await screen.findByLabelText('Team name')
    expect(name).toHaveFocus()
    await user.type(name, '  Blue Eagles ')
    await user.click(screen.getByRole('button', { name: 'Join' }))
    expect(playJoinMock).toHaveBeenCalledWith({ pin: '123456', teamName: 'Blue Eagles' })
    await waitFor(() => {
      expect(onJoined).toHaveBeenCalled()
    })
  })

  it('tek alan: 7 rakam gönderilemez; 8 rakam grup kodu sayılır', async () => {
    playJoinMock.mockResolvedValue({})
    const user = userEvent.setup()
    render(wrap(<JoinScreen />))
    const input = screen.getByLabelText('PIN or team code')
    await user.type(input, '1234567')
    expect(screen.getByRole('button', { name: 'Join' })).toBeDisabled()
    await user.type(input, '8')
    expect(input).toHaveValue('1234-5678')
    await user.click(screen.getByRole('button', { name: 'Join' }))
    expect(playJoinMock).toHaveBeenCalledWith({ code: '12345678' })
    expect(playPinMock).not.toHaveBeenCalled()
  })

  it('grup adı 24 karakterle sınırlıdır ve sayaç gösterilir; katılım ekranı oyunun temasını almaz', async () => {
    playPinMock.mockResolvedValue({ game_id: 'g1', title: 'Quiz night', theme: THEME })
    const user = userEvent.setup()
    render(wrap(<JoinScreen initialPin="123456" />))
    const name = await screen.findByLabelText('Team name')
    expect(screen.getByText('0/24')).toBeInTheDocument()
    await user.type(name, 'a'.repeat(30))
    expect(name).toHaveValue('a'.repeat(24))
    expect(screen.getByText('24/24')).toBeInTheDocument()
    expect(document.getElementById(THEME_STYLE_ID)).toBeNull()
    expect(document.documentElement.dataset.screen).toBe('home')
  })

  it('#p= ile gelen PIN otomatik doğrulanıp ad adımına geçer', async () => {
    playPinMock.mockResolvedValue({ game_id: 'g1', title: 'Quiz night' })
    render(wrap(<JoinScreen initialPin="654321" />))
    expect(await screen.findByLabelText('Team name')).toBeInTheDocument()
    expect(playPinMock).toHaveBeenCalledWith('654321')
  })

  it('team_name_taken hatasında ad adımında kalır ve çevrilmiş metni gösterir', async () => {
    playPinMock.mockResolvedValue({ game_id: 'g1', title: 'Quiz night' })
    playJoinMock.mockRejectedValue(new ApiError('team_name_taken', 409))
    const user = userEvent.setup()
    render(wrap(<JoinScreen initialPin="123456" />))
    await user.type(await screen.findByLabelText('Team name'), 'Blue')
    await user.click(screen.getByRole('button', { name: 'Join' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That team name is taken.')
    expect(screen.getByLabelText('Team name')).toBeInTheDocument()
  })

  it('invalid_pin 429 Retry-After süresini gösterir', async () => {
    playPinMock.mockRejectedValue(new ApiError('rate_limited', 429, 30))
    const user = userEvent.setup()
    render(wrap(<JoinScreen />))
    await user.type(screen.getByLabelText('PIN or team code'), '111111')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 30 seconds.')
  })
})

describe('play şık düğmeleri (DESIGN §3.1.5)', () => {
  it('soru, pasaj ve şık metinleri render edilmez; düğmeler harf + şekil taşır', () => {
    // Sunucu hatayla metin gönderse bile play bunları çizmez (K3 savunması).
    const hostile = makeState()
    const q = hostile.question as unknown as Record<string, unknown>
    q.text = { text: 'Where was the first press?', locale: 'en' }
    q.options = [
      { id: 'o1', label: 'A', text: { text: 'Istanbul', locale: 'en' } },
      { id: 'o2', label: 'B', text: { text: 'Edirne', locale: 'en' } },
    ]
    renderScreen(hostile)
    expect(screen.queryByText('Where was the first press?')).toBeNull()
    expect(screen.queryByText('Istanbul')).toBeNull()
    expect(screen.queryByText('Edirne')).toBeNull()
    const [a, b] = optionButtons()
    expect(a).toHaveAccessibleName('Option A')
    expect(b).toHaveAccessibleName('Option B')
    expect(a?.querySelector('svg')).not.toBeNull()
    expect(a).toHaveTextContent('A')
    expect(a?.querySelector('[data-opt="0"]')).not.toBeNull()
    expect(b?.querySelector('[data-opt="1"]')).not.toBeNull()
  })
})

describe('durum ekranları', () => {
  it('puan tablosu: başlık "soru bekleniyor" değil', () => {
    renderScreen(makeState({ status: 'scoreboard', question: undefined }))
    expect(screen.getByText('Scoreboard')).toBeInTheDocument()
    expect(screen.queryByText('Waiting for a question')).not.toBeInTheDocument()
  })

  it('lobi: soru bekleniyor, takım kimliği ve puan görünür', () => {
    renderScreen(makeState({ status: 'lobby', question: undefined }))
    expect(screen.getByText('Waiting for a question')).toBeInTheDocument()
    expect(screen.getByTitle('Blue Eagles')).toBeInTheDocument()
    expect(screen.getByText('120')).toBeInTheDocument()
  })

  it('soru gösteriliyor: şıklar devre dışı ve "süre başlamadı" çipi', () => {
    renderScreen(makeState({ status: 'question_shown' }))
    expect(screen.getByText('Timer not started')).toBeInTheDocument()
    for (const b of optionButtons()) expect(b).toHaveAttribute('aria-disabled', 'true')
  })

  it('cevaplama: şıklar etkin, en az 120 px hedef, sayaç görünür', () => {
    renderScreen(makeState())
    const buttons = optionButtons()
    expect(buttons).toHaveLength(2)
    for (const b of buttons) {
      expect(b).toHaveAttribute('aria-disabled', 'false')
      expect(b.className).toContain('min-h-[7.5rem]')
    }
    expect(screen.getByRole('timer')).toHaveTextContent('0:20')
  })

  it('eşitlik turu: eşit kümede olmayan grup şık görmez, izler; eşit grup tur etiketini görür', () => {
    renderScreen(makeState({ tie: { team_ids: ['t2', 't3'], round: 1 } }))
    expect(screen.queryByRole('group', { name: 'Answer options' })).not.toBeInTheDocument()
    expect(screen.getByText('Tiebreak round 1: you are watching this round')).toBeInTheDocument()
    cleanup()
    renderScreen(makeState({ tie: { team_ids: ['t1', 't2'], round: 2 } }))
    expect(optionButtons()).toHaveLength(2)
    expect(screen.getByText(/Tiebreak round 2/)).toBeInTheDocument()
  })

  it('cevap gönderildi: seçilen şık işaretli, kilitli bant, değiştirme yok', () => {
    renderScreen(
      makeState({
        my_answer: { option_id: 'o2', accepted_at: '2026-12-01T10:00:05Z' },
      }),
    )
    expect(screen.queryByRole('group', { name: 'Answer options' })).toBeNull()
    expect(screen.getByRole('region', { name: 'B sent, locked in' })).toBeInTheDocument()
    expect(screen.getByText('Your answer is received and locked')).toBeInTheDocument()
    expect(screen.queryByText(/change|undo/i)).not.toBeInTheDocument()
  })

  it('duraklatıldı: çip görünür, şıklar devre dışı', () => {
    renderScreen(makeState({ status: 'paused' }))
    expect(screen.getByText('Paused')).toBeInTheDocument()
    for (const b of optionButtons()) expect(b).toHaveAttribute('aria-disabled', 'true')
  })

  it('locked: süre doldu bandı, kendi cevap işaretli kalır', () => {
    renderScreen(
      makeState({
        status: 'locked',
        my_answer: { option_id: 'o1', accepted_at: 'x' },
      }),
    )
    expect(screen.getByRole('region', { name: 'A sent, locked in' })).toBeInTheDocument()
    expect(screen.queryByText('Time is up. Waiting for the result')).not.toBeInTheDocument()
    expect(screen.getByText('Your answer is received and locked')).toBeInTheDocument()
  })

  it('locked ve cevapsız: süre doldu bandı', () => {
    renderScreen(makeState({ status: 'locked' }))
    expect(screen.getByText('Time is up. Waiting for the result')).toBeInTheDocument()
  })

  it('revealed: doğru şık, kendi yanlış cevabı ve puan', () => {
    const base = makeState({
      status: 'revealed',
      my_delta: 0,
      my_answer: { option_id: 'o2', accepted_at: 'x', correct: false },
    })
    if (base.question) base.question.correct_option_id = 'o1'
    renderScreen(base)
    expect(screen.queryByText('CORRECT')).not.toBeInTheDocument()
    expect(screen.getByText('Correct answer: A')).toBeInTheDocument()
    expect(screen.getByText('Wrong')).toBeInTheDocument()
    expect(screen.getByText('No points on this question')).toBeInTheDocument()
  })

  it('revealed: doğru, yanlış ve cevapsız sonuç kartı birbirinden ayrılır', () => {
    const card = (correct: boolean | null): HTMLElement => {
      const s = makeState({
        status: 'revealed',
        my_delta: correct === true ? 10 : 0,
        ...(correct === null ? {} : { my_answer: { option_id: correct ? 'o1' : 'o2', accepted_at: 'x', correct } }),
      })
      if (s.question) s.question.correct_option_id = 'o1'
      renderScreen(s)
      const el = screen.getByRole('region', { name: 'Result' })
      cleanup()
      return el
    }
    expect(card(true)).toHaveAttribute('data-result', 'correct')
    expect(card(false)).toHaveAttribute('data-result', 'wrong')
    const none = card(null)
    expect(none).toHaveAttribute('data-result', 'none')
    expect(none).toHaveTextContent('You did not answer this question')
    expect(none).toHaveTextContent('Correct answer: A')
  })

  it('revealed: kazanılan puan işaretli gösterilir', () => {
    const s = makeState({
      status: 'revealed',
      my_delta: 10,
      my_answer: { option_id: 'o1', accepted_at: 'x', correct: true },
    })
    if (s.question) s.question.correct_option_id = 'o1'
    renderScreen(s)
    expect(screen.getByText('+10 pts')).toBeInTheDocument()
  })

  it('cevap açılmadan doğru şık işareti yoktur', () => {
    renderScreen(makeState({ status: 'locked' }))
    expect(screen.queryByText('CORRECT')).not.toBeInTheDocument()
  })

  it('scoreboard: sıra kartı ve sıralama listesi', () => {
    renderScreen(makeState({ status: 'scoreboard', question: undefined }))
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
    expect(screen.getByRole('list')).toBeInTheDocument()
  })

  it('stage_results ve finished', () => {
    renderScreen(makeState({ status: 'stage_results', question: undefined }))
    expect(screen.getByText('Stage over. Waiting for the result')).toBeInTheDocument()
  })

  it('yalnız oylama oynandıysa son etap sonucunda ve bitişte 0 puanlı sıra yoktur', () => {
    const zero = (status: string): PlayState => {
      const base = makeState({ status, question: undefined })
      return { ...base, stage: { name: { text: 'Final', locale: 'tr' }, ordinal: 1, stage_count: 1 }, scoreboard: base.scoreboard.map((r) => ({ ...r, total: 0, rank: 1 })) }
    }
    const results = zero('stage_results')
    renderScreen(results)
    expect(screen.getByText('Look at the screen')).toBeInTheDocument()
    expect(screen.queryByText('Standings are not final yet.')).toBeNull()
    expect(isVoteOnly(results)).toBe(true)
    expect(isVoteOnly(zero('scoreboard'))).toBe(false)
    expect(isVoteOnly({ ...results, stage: { name: { text: 'Final', locale: 'tr' }, ordinal: 1, stage_count: 2 } })).toBe(false)
    expect(isVoteOnly({ ...results, scoreboard: results.scoreboard.map((r, i) => ({ ...r, total: i })) })).toBe(false)
  })

  it('finished: etap sonucu kartı', () => {
    renderScreen(makeState({ status: 'finished', question: undefined }))
    expect(screen.getByText('Stage result')).toBeInTheDocument()
  })

  it('finished: son etapta "yarışma tamamlandı" yazar', () => {
    const base = makeState({ status: 'finished', question: undefined })
    renderScreen({ ...base, stage: { name: { text: 'Final', locale: 'tr' }, ordinal: 2, stage_count: 2 } })
    expect(screen.getByText('Competition complete')).toBeInTheDocument()
    expect(screen.queryByText('Stage result')).not.toBeInTheDocument()
  })

  it('büyük final, puanlar kapalı: sıra, puan ve "+puan" yok; doğru cevap yine görünür', () => {
    const closed = { scoreboard: [], session: { scores_closed: true }, stage: { name: { text: '', locale: 'en' }, ordinal: 1, stage_count: 1 } }
    renderScreen(makeState({ ...closed, status: 'revealed', my_answer: { option_id: 'o1', accepted_at: 'x', correct: true } }))
    expect(screen.getByRole('region', { name: 'Result' })).toHaveTextContent('CORRECT')
    expect(screen.getByText('Scores are closed')).toBeInTheDocument()
    expect(screen.queryByText('No points on this question')).toBeNull()
    for (const status of ['scoreboard', 'stage_results']) {
      cleanup()
      renderScreen(makeState({ ...closed, status, question: undefined }))
      expect(screen.getByText('Scores are closed')).toBeInTheDocument()
      expect(screen.queryByRole('list')).toBeNull()
    }
    cleanup()
    renderScreen(makeState({ ...closed, status: 'finished', question: undefined }))
    expect(screen.getByText('Look at the screen')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Join another game' })).toBeNull()
  })

  it('büyük final: birinci açılınca kazanan kendi renginde "You won!" görür, diğeri kendi sonucunu', () => {
    const last = { status: 'finished', question: undefined, stage: { name: { text: '', locale: 'en' }, ordinal: 1, stage_count: 1 } }
    renderScreen(makeState({ ...last, won: true }))
    expect(screen.getByTestId('won')).toHaveTextContent('You won!')
    expect(screen.getByTestId('won')).toHaveAttribute('data-g', '0')
    cleanup()
    renderScreen(makeState(last))
    expect(screen.queryByTestId('won')).toBeNull()
    expect(screen.getByText('Competition complete')).toBeInTheDocument()
  })

  it('son etaptaki eşitlik turu birincilik içindir', () => {
    renderScreen(makeState({ tie: { team_ids: ['t1', 't2'], round: 1 }, stage: { name: { text: '', locale: 'en' }, ordinal: 2, stage_count: 2 } }))
    expect(screen.getByText(/Tiebreak round 1 for first place/)).toBeInTheDocument()
  })

  it('oyun özeti: kendi bulguları, en zor soru övgüsü; elenen grup genel sırasını görür', () => {
    const base = makeState({ status: 'finished', question: undefined })
    const stage = { name: { text: 'Final', locale: 'tr' }, ordinal: 1, stage_count: 1 }
    const summary = { rank: 5, team_count: 8, total: 600, finished_at: '2026-12-19T10:00:00Z', correct: 6, questions: 9, avg_ms: 2140, longest_streak: 4, hardest: { ordinal: 3, correct: 2 } }
    renderScreen({ ...base, stage, summary })
    const box = within(screen.getByTestId('team-summary'))
    expect(box.getByText('You were one of 2 teams to get the toughest question (question 3)!')).toBeInTheDocument()
    expect(box.getByText('6/9')).toBeInTheDocument()
    expect(box.getByText('2.1 s')).toBeInTheDocument()
    expect(box.queryByText('Overall rank')).toBeNull()
    cleanup()
    renderScreen({ ...base, scoreboard: [], stage: { ...stage, ordinal: 2, stage_count: 2 }, summary: { ...summary, avg_ms: null, hardest: { ordinal: 3, correct: 1 } } })
    expect(screen.getByText('You were the only team to get the toughest question!')).toBeInTheDocument()
    expect(screen.getByText('5 / 8')).toBeInTheDocument()
    expect(screen.queryByText('Average time')).toBeNull()
  })

  it('Message canlı bölge değildir: finished/aborted ekranında role=status ve aria-live metni yok (tek bölge LiveAnnouncer)', () => {
    renderScreen(makeState({ status: 'aborted', question: undefined }))
    const title = screen.getByText('The game is over')
    expect(title.closest('[role="status"]')).toBeNull()
    expect(title.closest('[aria-live]')).toBeNull()
  })

  it('son etap bitince ya da iptalde "Join another game" oturumu bırakır; ara etapta düğme yok', async () => {
    const user = userEvent.setup()
    setSession('play', 'tok')
    const base = makeState({ status: 'finished', question: undefined })
    renderScreen({ ...base, stage: { name: { text: 'Final', locale: 'tr' }, ordinal: 2, stage_count: 2 } })
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"success":true,"data":{}}', { status: 200 }))
    await user.click(screen.getByRole('button', { name: 'Join another game' }))
    // Sunucuda cihaz da iptal edilir (DELETE /play/session), sonra yerel oturum silinir.
    await waitFor(() => {
      expect(getToken('play')).toBeNull()
    })
    expect(fetchMock.mock.calls[0]?.[0]).toContain('/play/session')
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('DELETE')
    fetchMock.mockRestore()
    cleanup()
    renderScreen({ ...base, stage: { name: { text: 'Eleme', locale: 'tr' }, ordinal: 1, stage_count: 2 } })
    expect(screen.queryByRole('button', { name: 'Join another game' })).toBeNull()
  })

  it('aborted: puan gösterilmez', () => {
    renderScreen(makeState({ status: 'aborted', question: undefined }))
    expect(screen.getByText('The game is over')).toBeInTheDocument()
    expect(screen.queryByText('Standings')).not.toBeInTheDocument()
  })

  it('players_disabled: soru ve şık çizilmez, host mesajı ve sıra kartı gösterilir', () => {
    renderScreen(
      makeState({
        status: 'answering',
        session: { players_disabled: true },
        question: undefined,
      }),
    )
    expect(screen.getByText('Answer entry is off. The host takes the answers.')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Answer options' })).toBeNull()
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
  })

  it('bağlantı koptu bandı ve devre dışı şıklar', () => {
    renderScreen(makeState(), true)
    expect(screen.getByText('Connection lost. Reconnecting…')).toBeInTheDocument()
    for (const b of optionButtons()) expect(b).toHaveAttribute('aria-disabled', 'true')
  })

  it('host bağlı değil: bloklamayan şerit, şıklar etkin kalır', () => {
    renderScreen(makeState({ session: { host_connected: false } }))
    expect(screen.getByText('Waiting for the host connection')).toBeInTheDocument()
    expect(optionButtons()[0]).toHaveAttribute('aria-disabled', 'false')
  })

  it('can_answer false (mod host): "cevabı host giriyor" çipi', () => {
    const s = makeState()
    if (s.question) s.question.can_answer = false
    renderScreen(s)
    expect(screen.getByText('The host enters the answer')).toBeInTheDocument()
  })
})

describe('cevap gönderimi', () => {
  it('çift dokunma tek istek gönderir ve cevabı kilitler', async () => {
    let resolve: (v: { option_id: string; accepted_at: string }) => void = () => undefined
    postAnswerMock.mockReturnValue(
      new Promise((r) => {
        resolve = r
      }),
    )
    const user = userEvent.setup()
    renderScreen(makeState())
    const [a, b] = optionButtons()
    if (a === undefined || b === undefined) throw new Error('şık yok')
    await user.click(a)
    await user.click(a)
    await user.click(b)
    expect(postAnswerMock).toHaveBeenCalledTimes(1)
    expect(postAnswerMock.mock.calls[0]?.slice(0, 2)).toEqual(['sq1', 'o1'])
    expect(await screen.findByText('Sending…')).toBeInTheDocument()
    resolve({ option_id: 'o1', accepted_at: '2026-12-01T10:00:05Z' })
    expect(await screen.findByText('Your answer is received and locked')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'A sent, locked in' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Answer options' })).toBeNull()
    expect(postAnswerMock).toHaveBeenCalledTimes(1)
  })

  it('409 already_answered: başka cihaz mesajı gösterilir', async () => {
    postAnswerMock.mockRejectedValue(new ApiError('already_answered', 409))
    const user = userEvent.setup()
    renderScreen(makeState())
    await user.click(optionButtons()[0] as HTMLElement)
    expect(await screen.findByText("Your team's answer came from another device")).toBeInTheDocument()
  })

  it('answer_window_closed reddi çevrilmiş mesajla gösterilir', async () => {
    postAnswerMock.mockRejectedValue(new ApiError('answer_window_closed', 409))
    const user = userEvent.setup()
    renderScreen(makeState())
    await user.click(optionButtons()[1] as HTMLElement)
    expect(await screen.findByText('The time to answer has run out.')).toBeInTheDocument()
  })

  it.each([
    ['game_paused', 'The timer is paused.'],
    ['team_not_in_stage', 'This team is not competing in this stage.'],
    ['request_id_reused', 'This request ID was already used for a different request. Start the action again.'],
  ])('%s reddi errors.* metniyle gösterilir', async (code, text) => {
    postAnswerMock.mockRejectedValue(new ApiError(code, 409))
    const user = userEvent.setup()
    renderScreen(makeState())
    await user.click(optionButtons()[0] as HTMLElement)
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it('409 already_answered data.option_id ile grubun kendi cevabını işaretler', async () => {
    postAnswerMock.mockRejectedValue(new ApiError('already_answered', 409, null, { option_id: 'o2' }))
    const user = userEvent.setup()
    renderScreen(makeState())
    await user.click(optionButtons()[0] as HTMLElement)
    expect(await screen.findByText("Your team's answer came from another device")).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'B sent, locked in' })).toBeInTheDocument()
  })

  it('ağ hatasında aynı request_id ile yeniden dener', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      postAnswerMock
        .mockRejectedValueOnce(new ApiError('network_error', 0))
        .mockResolvedValueOnce({ option_id: 'o1', accepted_at: 'x' })
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      renderScreen(makeState())
      await user.click(optionButtons()[0] as HTMLElement)
      await vi.advanceTimersByTimeAsync(1_100)
      await waitFor(() => {
        expect(postAnswerMock).toHaveBeenCalledTimes(2)
      })
      expect(postAnswerMock.mock.calls[0]?.[2]).toBe(postAnswerMock.mock.calls[1]?.[2])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('etap adı', () => {
  it('state.stage varsa etap adı gösterilir, yoksa gösterilmez', () => {
    const s = makeState()
    s.stage = { name: { text: 'Qualifiers', locale: 'en' }, ordinal: 1, stage_count: 3 }
    const { unmount } = render(wrap(<PlayScreen state={s} offline={false} receivedAt={Date.now()} />))
    expect(screen.getByTestId('stage-name')).toHaveTextContent('Stage: Qualifiers')
    unmount()
    // Etapsız oyunda ad yazılmaz.
    s.stage.stage_count = 1
    renderScreen(s)
    expect(screen.queryByTestId('stage-name')).toBeNull()
    cleanup()
    renderScreen(makeState())
    expect(screen.queryByTestId('stage-name')).toBeNull()
  })

  it('time_limit_ms çubuk oranının tabanıdır (soru ilk görüldüğünde de)', () => {
    renderScreen(makeState({ session: { remaining_ms: 15_000, time_limit_ms: 30_000 } }))
    const bar = screen.getByTestId('timer').querySelector('.h-full') as HTMLElement
    expect(bar.style.width).toBe('50%')
  })
})

describe('PlayPage #c= kodu', () => {
  it('kodu adres çubuğundan siler ve katılımı dener', async () => {
    const { default: PlayPage } = await import('@/routes/PlayPage')
    playJoinMock.mockRejectedValue(new ApiError('invalid_code', 404))
    window.history.replaceState(null, '', '/play#c=ab12-cd34')
    render(wrap(<PlayPage />))
    await waitFor(() => {
      expect(playJoinMock).toHaveBeenCalledWith({ code: 'AB12CD34' })
    })
    expect(window.location.hash).toBe('')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
