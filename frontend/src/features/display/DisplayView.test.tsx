import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DisplayState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { DisplayView } from './DisplayView'
import { option, question, state, team, txt } from './fixtures'

function view(s: DisplayState, connected = true, receivedAt = Date.now()): ReactElement {
  return <DisplayView state={s} connected={connected} receivedAt={receivedAt} />
}

function renderView(s: DisplayState, connected = true, receivedAt = Date.now()) {
  const i18n = createI18n()
  const utils = render(<I18nextProvider i18n={i18n}>{view(s, connected, receivedAt)}</I18nextProvider>)
  return {
    ...utils,
    update(next: DisplayState, conn = true, at = Date.now()) {
      utils.rerender(<I18nextProvider i18n={i18n}>{view(next, conn, at)}</I18nextProvider>)
    },
  }
}

describe('lobi ve boş durum', () => {
  it('açık oturum yokken "yarışma henüz başlamadı" gösterir', () => {
    const s = state({ status: 'lobby', teams: [] })
    s.session = null
    // Oturum yokken content_locale bilinmez; dil önceki seçime/tarayıcıya döner.
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
    renderView(s)
    expect(screen.getByRole('heading', { level: 1, name: 'Yarışma henüz başlamadı' })).toBeInTheDocument()
  })

  it('lobide bağlanan grupları sayar ve katılım adresini yazar', () => {
    renderView(
      state({
        status: 'lobby',
        teams: [team(1, { connected: true }), team(2, { connected: false }), team(3, { connected: true })],
      }),
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Katılmak için' })).toBeInTheDocument()
    expect(screen.getByText('2 / 3 grup bağlandı')).toBeInTheDocument()
    expect(screen.getAllByText(`${window.location.host}/play`)).toHaveLength(1) // büyük adres; QR altyazısı tekrar etmez
    const slots = within(screen.getByRole('list', { name: 'Gruplar' })).getAllByRole('listitem')
    expect(slots.map((li) => li.dataset.connected)).toEqual(['true', 'false', 'true'])
  })

  it('arayüz dilini oturumun content_locale değerinden alır', () => {
    renderView(state({ status: 'lobby', content_locale: 'en', teams: [team(1, { connected: true })] }))
    expect(screen.getByRole('heading', { level: 1, name: 'To join' })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('en')
  })
})

describe('soru durumları', () => {
  it('question_shown: soru, şıklar ve HAZIR; hiçbir şık işaretli değil', () => {
    renderView(state({ status: 'question_shown', question: question() }))
    expect(screen.getByRole('heading', { level: 1, name: 'Başkent neresidir?' })).toBeInTheDocument()
    expect(screen.getByText('Soru 7 / 12')).toBeInTheDocument()
    expect(screen.getByText('Hazır')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').filter((li) => li.dataset.optionId !== undefined)).toHaveLength(4)
    expect(screen.getByRole('img', { name: 'Süre başlamadı' })).toBeInTheDocument()
  })

  it('doğru şık revealed olmadan işaretlenmez: alan yanlışlıkla gelse bile', () => {
    const leaky = question({ correct_option_id: 'ob', explanation: txt('Gizli açıklama') })
    const { container } = renderView(state({ status: 'answering', remaining_ms: 20_000, question: leaky }))
    expect(container.querySelector('[data-verdict]')).toBeNull()
    expect(container.querySelector('[data-correct]')).toBeNull()
    expect(screen.queryByText('Doğru')).not.toBeInTheDocument()
    expect(screen.queryByText('✓')).not.toBeInTheDocument()
    expect(screen.queryByText('Gizli açıklama')).not.toBeInTheDocument()
  })

  it('answering: kalan süreyi gösterir, yanıt veren grupları şıksız sayar', () => {
    renderView(
      state({
        status: 'answering',
        remaining_ms: 27_000,
        question: question(),
        teams: [team(1, { answered: true }), team(2, { answered: false }), team(3, { answered: true })],
      }),
    )
    expect(screen.getByRole('img', { name: 'Kalan süre 27 saniye' })).toBeInTheDocument()
    expect(screen.getAllByText('2 / 3 yanıt').length).toBeGreaterThan(0)
    const strip = within(screen.getByTestId('answer-strip')).getAllByRole('listitem')
    expect(strip.map((li) => li.dataset.answered)).toEqual(['true', 'false', 'true'])
  })

  it('son 5 saniyede closing görünümü: SON 5 çipi ve 5 tik', () => {
    const { container } = renderView(state({ status: 'answering', remaining_ms: 4_200, question: question() }))
    expect(screen.getByText('Son 5')).toBeInTheDocument()
    expect(container.querySelectorAll('line[data-tick="on"]')).toHaveLength(5)
  })

  it('paused: DURDU çipi ve sabit kalan süre', () => {
    renderView(state({ status: 'paused', remaining_ms: 12_000, question: question() }))
    expect(screen.getByText('Durdu')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Duraklatıldı, kalan süre 12 saniye' })).toBeInTheDocument()
  })

  it('locked: süre bittiyse SÜRE DOLDU, erken kilitlendiyse KİLİTLENDİ', () => {
    const first = renderView(state({ status: 'locked', remaining_ms: 0, question: question() }))
    expect(screen.getByText('Süre doldu')).toBeInTheDocument()
    first.unmount()
    renderView(state({ status: 'locked', remaining_ms: 9_000, question: question() }))
    expect(screen.getByText('Kilitlendi')).toBeInTheDocument()
  })

  it('soru yoksa iptal edilmiş soru sayfasını çizer', () => {
    renderView(state({ status: 'answering', remaining_ms: 10_000 }))
    expect(screen.getByRole('heading', { level: 1, name: 'Soru iptal edildi' })).toBeInTheDocument()
  })

  it('pasaj varsa 55/45 düzen kullanır', () => {
    const { container } = renderView(
      state({ status: 'question_shown', question: question({ passage: txt('Uzun bir metin parçası.') }) }),
    )
    expect(screen.getByText('Uzun bir metin parçası.')).toBeInTheDocument()
    const root = container.querySelector<HTMLElement>('[data-status="question_shown"].grid')
    expect(root?.style.gridTemplateColumns).toBe('55fr 45fr')
  })

  it('uzun soru metni küçülür ama kırpılmaz', () => {
    const long = 'Çok uzun soru metni '.repeat(20)
    renderView(state({ status: 'question_shown', question: question({ text: txt(long.trim()) }) }))
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading.textContent).toBe(long.trim())
    expect(heading.className).not.toContain('text-d-question')
  })

  it('soru görseli sabit kutuda: boyut görselden bağımsız, img contain, şık satırı 9.5 rem', () => {
    const { container } = renderView(
      state({ status: 'question_shown', question: question({ image_url: '/uploads/logo.png' }) }),
    )
    const box = screen.getByTestId('question-image')
    expect(box.className).toContain('h-[27rem]')
    // 16:9 kutu: video bantsız dolar, yatay görsel küçülmez.
    expect(box.className).toContain('w-[48rem]')
    expect(box.className).toContain('overflow-hidden')
    expect(container.querySelector('img')?.className).toContain('object-contain')
    expect(container.querySelector<HTMLElement>('ul.d-options')?.style.getPropertyValue('--d-opt-row')).toBe('9.5rem')
  })

  it('image_layout=below: görsel sorunun altında solda büyük, şıklar sağda tek sütun', () => {
    const { container } = renderView(
      state({ status: 'question_shown', question: question({ image_url: '/uploads/logo.png', image_layout: 'below' }) }),
    )
    const box = screen.getByTestId('question-image')
    expect(box.dataset.layout).toBe('below')
    expect(box.className).toContain('aspect-video')
    // Görsel başlık satırında değil, altta şıklarla yan yana durur.
    const headingRow = screen.getByRole('heading', { level: 1 }).closest('.flex.shrink-0.items-start')
    expect(headingRow?.contains(box)).toBe(false)
    const grid = container.querySelector<HTMLElement>('ul.d-options')
    expect(box.parentElement?.contains(grid ?? null)).toBe(true)
    expect(grid?.style.gridTemplateColumns).toContain('repeat(1,')
  })

  it('video: görselin yerinde gizlilik kipli YouTube oynatıcısı; host durumu postMessage ile uygulanır', async () => {
    const video = { id: 'dQw4w9WgXcQ', start_sec: 10, end_sec: 40, playing: false }
    const view = renderView(state({ status: 'question_shown', question: question({ video, image_layout: 'below' }) }))
    const container = view.container
    const box = screen.getByTestId('question-video')
    expect(box.dataset.layout).toBe('below')
    expect(screen.queryByTestId('question-image')).toBeNull()
    expect(container.querySelector<HTMLElement>('ul.d-options')?.style.getPropertyValue('--d-opt-row')).toBe('6.5rem')
    const frame = box.querySelector('iframe')
    if (frame === null) throw new Error('iframe yok')
    const src = new URL(frame.src)
    expect(src.origin).toBe('https://www.youtube-nocookie.com')
    expect(src.pathname).toBe('/embed/dQw4w9WgXcQ')
    expect(src.searchParams.get('start')).toBe('10')
    expect(src.searchParams.get('end')).toBe('40')
    expect(frame.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin')

    const win = frame.contentWindow
    if (win === null) throw new Error('contentWindow yok')
    const post = vi.spyOn(win, 'postMessage').mockImplementation(() => undefined)
    // İlk mesaj (initialDelivery) henüz hazır demek değildir: komut gönderilmez.
    const yt = (data: string): void => {
      window.dispatchEvent(new MessageEvent('message', { origin: 'https://www.youtube-nocookie.com', source: win, data }))
    }
    yt('{"event":"initialDelivery","info":{}}')
    expect(post).not.toHaveBeenCalledWith(expect.stringContaining('Video'), expect.anything())
    yt('{"event":"onReady"}')
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(expect.stringContaining('pauseVideo'), 'https://www.youtube-nocookie.com')
    })
    view.update(state({ status: 'question_shown', question: question({ video: { ...video, playing: true }, image_layout: 'below' }) }))
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(expect.stringContaining('playVideo'), 'https://www.youtube-nocookie.com')
    })
  })

  it('video: oynatıcı oynamıyorsa playVideo yinelenir, 3. denemede ses kapatılmadan oynatıcı dokunulabilir olur', () => {
    vi.useFakeTimers()
    try {
      const video = { id: 'dQw4w9WgXcQ', playing: true }
      renderView(state({ status: 'question_shown', question: question({ video }) }))
      const win = screen.getByTestId('question-video').querySelector('iframe')?.contentWindow
      if (win === null || win === undefined) throw new Error('contentWindow yok')
      const post = vi.spyOn(win, 'postMessage').mockImplementation(() => undefined)
      const yt = (data: string): void => {
        act(() => {
          window.dispatchEvent(new MessageEvent('message', { origin: 'https://www.youtube-nocookie.com', source: win, data }))
        })
      }
      yt('{"event":"onReady"}')
      yt('{"event":"infoDelivery","info":{"playerState":-1}}')
      const calls = (fn: string): number => post.mock.calls.filter(([m]) => typeof m === 'string' && m.includes(`"${fn}"`)).length
      expect(calls('playVideo')).toBe(1)
      const box = screen.getByTestId('question-video')
      expect(box.dataset.stuck).toBe('false')
      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(calls('playVideo')).toBe(4)
      expect(calls('mute')).toBe(0)
      expect(box.dataset.stuck).toBe('true')
      expect(box.querySelector('iframe')?.className).not.toContain('pointer-events-none')
      expect(within(box).getByText(/videoya dokunun|Tap the video/)).toBeTruthy()
      // Oynamaya başlayınca (sunucu dokundu) yineleme durur, oynatıcı yeniden tıklanamaz olur.
      yt('{"event":"infoDelivery","info":{"playerState":1}}')
      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(calls('playVideo')).toBe(4)
      expect(box.dataset.stuck).toBe('false')
      expect(box.querySelector('iframe')?.className).toContain('pointer-events-none')
      // Yüklemede takılırsa (Safari) 3 sn sonra yeniden denenir.
      yt('{"event":"infoDelivery","info":{"playerState":3}}')
      act(() => {
        vi.advanceTimersByTime(2000)
      })
      expect(calls('playVideo')).toBe(4)
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(calls('playVideo')).toBe(5)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ara slayt: başlık ve görsel ekranda, soru yok', () => {
    renderView({ ...state({ status: 'slide_shown' }), slide: { id: 'sl', title: txt('Mola'), image_url: '/uploads/ab/s.png' } })
    const stage = screen.getByTestId('slide-stage')
    expect(within(stage).getByRole('heading', { name: 'Mola' })).toBeInTheDocument()
    expect(stage.querySelector('img')?.getAttribute('src')).toBe('/uploads/ab/s.png')
  })

  it('görsel yüklenemezse yer tutucu gösterir, soru etkilenmez', async () => {
    const { container } = renderView(
      state({ status: 'question_shown', question: question({ image_url: '/uploads/x.png' }) }),
    )
    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    act(() => {
      img?.dispatchEvent(new Event('error'))
    })
    expect(await screen.findByText('görsel yüklenemedi')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Başkent neresidir?' })).toBeInTheDocument()
  })
})

describe('geri sayım', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('sunucunun verdiği kalan süreden geri sayar; paused donuk kalır', () => {
    renderView(state({ status: 'answering', remaining_ms: 10_000, question: question() }), true, Date.now())
    expect(screen.getByRole('img', { name: 'Kalan süre 10 saniye' })).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(3_000)
    })
    expect(screen.getByRole('img', { name: 'Kalan süre 7 saniye' })).toBeInTheDocument()
  })

  it('paused durumda zaman geçse de süre değişmez', () => {
    renderView(state({ status: 'paused', remaining_ms: 10_000, question: question() }), true, Date.now())
    act(() => {
      vi.advanceTimersByTime(5_000)
    })
    expect(screen.getByRole('img', { name: 'Duraklatıldı, kalan süre 10 saniye' })).toBeInTheDocument()
  })

  it('akış kopunca bant gecikmeli çıkar, dönünce kalkar', () => {
    const r = renderView(state({ status: 'answering', remaining_ms: 20_000, question: question() }), false)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Bağlantı koptu')
    r.update(state({ status: 'answering', remaining_ms: 20_000, question: question() }), true)
    act(() => {
      vi.advanceTimersByTime(10)
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('revealed', () => {
  const revealedState = () =>
    state({
      status: 'revealed',
      question: question({ correct_option_id: 'ob', explanation: txt('Ankara 1923 yılında başkent oldu.') }),
      teams: [
        team(1, { option_id: 'ob', question_delta: 10, total: 30, rank: 1 }),
        team(2, { option_id: 'oa', question_delta: 0, total: 20, rank: 2 }),
        team(3, { option_id: 'ob', question_delta: 10, total: 10, rank: 3 }),
      ],
      option_counts: { oa: 1, ob: 2 },
    })

  it('doğru şıkkı işaretler, diğerlerini yanlış gösterir', () => {
    const { container } = renderView(revealedState())
    const verdicts = Array.from(container.querySelectorAll<HTMLElement>('[data-option-id]')).map(
      (el) => `${el.dataset.optionId ?? ''}:${el.dataset.verdict ?? ''}`,
    )
    expect(verdicts).toEqual(['oa:wrong', 'ob:correct', 'oc:wrong', 'od:wrong'])
    expect(screen.getByText('Doğru')).toBeInTheDocument()
    // Zincir tepkimesi (DESIGN §6): doğru şık kalkar, yanlışlar düşer, tahta sarsılır.
    const motion = Array.from(container.querySelectorAll<HTMLElement>('[data-option-id]')).map((el) =>
      el.classList.contains('d-rise') ? 'rise' : el.classList.contains('d-fall') ? 'fall' : '',
    )
    expect(motion).toEqual(['fall', 'rise', 'fall', 'fall'])
    expect(container.querySelector('.d-options')?.classList.contains('d-shake')).toBe(true)
  })

  it('seçen grupları, puan farkını, dağılımı ve açıklamayı gösterir', () => {
    const { container } = renderView(revealedState())
    const b = container.querySelector<HTMLElement>('[data-option-id="ob"]')
    expect(b).not.toBeNull()
    if (b === null) return
    expect(within(b).getAllByText('+10 puan')).toHaveLength(1)
    expect(within(b).getByText('Grup 1')).toBeInTheDocument()
    expect(within(b).getByLabelText('2 grup bu şıkkı seçti')).toHaveTextContent('2')
    const a = container.querySelector<HTMLElement>('[data-option-id="oa"]')
    expect(a?.querySelectorAll('[data-team-id]')).toHaveLength(1)
    expect(screen.getByText('Ankara 1923 yılında başkent oldu.')).toBeInTheDocument()
  })

  it('ilk cevap veren 5 grubun adını yazar, kalanları sayıyla gösterir', () => {
    const s = revealedState()
    s.teams = Array.from({ length: 12 }, (_, i) => team(i + 1, { option_id: 'ob', question_delta: 10, answer_order: 12 - i }))
    const { container } = renderView(s)
    const b = container.querySelector('[data-option-id="ob"]')
    expect([...(b?.querySelectorAll('[data-team-id]') ?? [])].map((el) => el.textContent)).toEqual(['Grup 12', 'Grup 11', 'Grup 10', 'Grup 9', 'Grup 8'])
    expect(b).toHaveTextContent('+7')
  })

  it('üçüncü satıra taşan ad gösterilmez, sayıya eklenir', () => {
    // jsdom ölçmez: satır konumu, satırdaki ad sayısından türetilir (satırda 2 ad).
    const top = vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return Math.floor([...(this.parentElement?.children ?? [])].indexOf(this) / 2) * 60
    })
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(52)
    const s = revealedState()
    s.teams = Array.from({ length: 12 }, (_, i) => team(i + 1, { option_id: 'ob', question_delta: 10, answer_order: i + 1 }))
    const { container } = renderView(s)
    const b = container.querySelector('[data-option-id="ob"]')
    expect(b?.querySelectorAll('[data-team-id]')).toHaveLength(4)
    expect(b).toHaveTextContent('+8')
    top.mockRestore()
    height.mockRestore()
  })

  it('doğru şık alanı revealed olduğu halde yoksa hiçbir şıkka hüküm vermez', () => {
    const s = revealedState()
    delete s.question?.correct_option_id
    const { container } = renderView(s)
    expect(container.querySelector('[data-verdict]')).toBeNull()
  })

  it('değer tahmini: doğru değer ve tahminler uzaklık sırasıyla, puan alan işaretli', () => {
    const s = state({
      status: 'revealed',
      question: question({ type: 'numeric', options: [], correct_value: 42.5 }),
      teams: [team(1, { value: 100, total: 0, rank: 3 }), team(2, { value: 40, question_delta: 10, total: 10, rank: 1 }), team(3, { value: 45, question_delta: 10, total: 10, rank: 1 })],
    })
    const { container } = renderView(s)
    const reveal = container.querySelector('[data-testid="numeric-reveal"]')
    expect(reveal?.textContent).toContain('42,5')
    const items = [...(reveal?.querySelectorAll('li') ?? [])].map((li) => li.getAttribute('data-verdict'))
    expect(items).toEqual(['correct', 'correct', null])
  })

  it('birden çok doğru şık: hepsi doğru işaretlenir', () => {
    const s = revealedState()
    if (s.question !== undefined) s.question.correct_option_ids = ['oa', 'ob']
    const { container } = renderView(s)
    expect(container.querySelectorAll('[data-verdict="correct"]')).toHaveLength(2)
  })
})

describe('sıralama görünümleri', () => {
  const ranked = () => [
    team(1, { total: 120, rank: 1, question_delta: 10 }),
    team(2, { total: 110, rank: 2 }),
    team(3, { total: 110, rank: 2 }),
    team(4, { total: 90, rank: 4 }),
  ]

  it('scoreboard: sıraya göre dizer, eşit sıraları aynı numarayla yazar', () => {
    renderView(state({ status: 'scoreboard', teams: [...ranked()].reverse() }))
    expect(screen.getByRole('heading', { level: 1, name: 'Puan durumu' })).toBeInTheDocument()
    const rows = within(screen.getByTestId('board')).getAllByRole('group')
    expect(rows.map((r) => r.dataset.rank)).toEqual(['1', '2', '2', '4'])
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['Grup 1', 'Grup 2', 'Grup 3', 'Grup 4'])
  })

  it('scoreboard: soru öncesi sıraya göre sıra değişimi çipi gösterir', () => {
    const before = [team(1, { rank: 1, total: 10 }), team(2, { rank: 2, total: 5 })]
    const after = [team(1, { rank: 2, total: 12 }), team(2, { rank: 1, total: 15 })]
    const r = renderView(state({ status: 'locked', remaining_ms: 0, question: question(), teams: before }))
    r.update(state({ status: 'revealed', question: question({ correct_option_id: 'oa' }), teams: after }))
    r.update(state({ status: 'scoreboard', teams: after }))
    expect(screen.getByLabelText('1 sıra yükseldi')).toHaveTextContent('▲1')
    expect(screen.getByLabelText('1 sıra düştü')).toHaveTextContent('▼1')
  })

  it('stage_results ve finished başlıklarını gösterir', () => {
    const r = renderView(state({ status: 'stage_results', teams: ranked() }))
    expect(screen.getByRole('heading', { level: 1, name: 'Etap sonucu' })).toBeInTheDocument()
    r.update(state({ status: 'finished', teams: ranked() }))
    expect(screen.getByRole('heading', { level: 1, name: 'Etap tamamlandı' })).toBeInTheDocument()
  })

  it('11+ grupta iki sütuna böler', () => {
    const many = Array.from({ length: 12 }, (_, i) => team(i + 1, { rank: i + 1, total: 100 - i }))
    renderView(state({ status: 'scoreboard', teams: many }))
    expect(screen.getByTestId('board').style.gridTemplateColumns).toMatch(/^repeat\(2,/)
  })
})

describe('aborted ve host bağlantısı', () => {
  it('aborted: puan ve sıralama göstermez', () => {
    renderView(state({ status: 'aborted', teams: [team(1, { total: 99 })] }))
    expect(screen.getByRole('heading', { level: 1, name: 'Oyun bitti' })).toBeInTheDocument()
    expect(screen.queryByText('99')).not.toBeInTheDocument()
    expect(screen.queryByTestId('board')).not.toBeInTheDocument()
  })

  it('host_connected false iken içeriği örtmeyen gösterge çıkar', () => {
    renderView(state({ status: 'question_shown', question: question(), host_connected: false }))
    expect(screen.getByText('Sunucu bağlantısı bekleniyor')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Başkent neresidir?' })).toBeInTheDocument()
  })

  it('host bağlıyken gösterge yoktur', () => {
    renderView(state({ status: 'question_shown', question: question(), host_connected: true }))
    expect(screen.queryByText('Sunucu bağlantısı bekleniyor')).not.toBeInTheDocument()
  })
})

describe('ses', () => {
  const plays: string[] = []
  let blockFirst = true
  let pauses = 0

  class FakeAudio {
    src: string
    constructor(src: string) {
      this.src = src
    }
    currentTime = 0
    duration = 10
    addEventListener(): void {}
    removeEventListener(): void {}
    pause(): void {
      pauses += 1
    }
    play(): Promise<void> {
      if (blockFirst) {
        blockFirst = false
        return Promise.reject(new DOMException('blocked', 'NotAllowedError'))
      }
      plays.push(this.src)
      return Promise.resolve()
    }
  }

  beforeEach(() => {
    plays.length = 0
    pauses = 0
    blockFirst = true
    vi.stubGlobal('Audio', FakeAudio)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('otomatik oynatma engellenirse tek "sesi aç" düğmesi çıkar ve tıklayınca çalar', async () => {
    const user = userEvent.setup()
    const q = question({ audio_url: '/uploads/q.mp3', audio: { playing: true }, options: [option(0), { ...option(1), audio_url: '/uploads/b.mp3' }] })
    renderView(state({ status: 'question_shown', question: q }))
    const btn = await screen.findByRole('button', { name: 'Sesi aç' })
    expect(plays).toEqual([])
    await user.click(btn)
    expect(plays).toEqual(['/uploads/q.mp3'])
    expect(screen.queryByRole('button', { name: 'Sesi aç' })).not.toBeInTheDocument()
  })

  it('host durdurup yeniden başlatır; süre başlayınca ses kesilmez', () => {
    blockFirst = false
    const at = (status: string, playing: boolean): DisplayState =>
      state({ status, remaining_ms: 5_000, question: question({ audio_url: '/uploads/q.mp3', audio: { playing } }) })
    const view = renderView(at('question_shown', false))
    expect(plays).toEqual([])
    view.update(at('question_shown', true))
    expect(plays).toEqual(['/uploads/q.mp3'])
    view.update(at('answering', true))
    expect(plays).toHaveLength(1)
    expect(pauses).toBe(0)
    view.update(at('answering', false))
    expect(pauses).toBe(1)
    view.update(at('answering', true))
    expect(plays).toHaveLength(2)
  })

  it('çalan sesi soru kartında ya da şıkkında gösterir; host durdurunca gösterge gider', async () => {
    blockFirst = false
    const at = (audio: { playing: boolean; track?: number }): DisplayState =>
      state({
        status: 'question_shown',
        question: question({ audio_url: '/uploads/q.mp3', audio, options: [option(0), { ...option(1), audio_url: '/uploads/b.mp3' }] }),
      })
    const view = renderView(at({ playing: true, track: 0 }))
    expect(await screen.findByText('Ses çalıyor')).toBeInTheDocument()
    view.update(at({ playing: true, track: 2 }))
    await waitFor(() => {
      expect(plays).toEqual(['/uploads/q.mp3', '/uploads/b.mp3'])
      expect(screen.queryByText('Ses çalıyor')).toBeNull()
      expect(screen.getByTestId('sound-wave')).toBeInTheDocument()
    })
    view.update(at({ playing: false, track: 2 }))
    expect(screen.queryByTestId('sound-wave')).toBeNull()
  })

  it('şıklar süreyle gelirse önce yalnız soru görünür; soru sesi baştan başlamaz', () => {
    blockFirst = false
    const base = { audio_url: '/uploads/q.mp3', audio: { playing: true } }
    const view = renderView(state({ status: 'question_shown', question: question({ ...base, options: [], options_hidden: true }) }))
    expect(document.querySelectorAll('[data-option-id]')).toHaveLength(0)
    const shown = question(base)
    view.update(state({ status: 'answering', remaining_ms: 5_000, question: shown }))
    expect(document.querySelectorAll('[data-option-id]')).toHaveLength(shown.options.length)
    expect(plays).toEqual(['/uploads/q.mp3'])
    expect(pauses).toBe(0)
  })

  it('ses yoksa düğme çıkmaz; süre akarken açılan sayfa geriye dönük çalmaz', () => {
    renderView(state({ status: 'question_shown', question: question() }))
    expect(screen.queryByRole('button', { name: 'Sesi aç' })).not.toBeInTheDocument()
    blockFirst = false
    const q = question({ audio_url: '/uploads/q.mp3', audio: { playing: true } })
    renderView(state({ status: 'answering', remaining_ms: 5_000, question: q }))
    expect(plays).toEqual([])
  })
})
