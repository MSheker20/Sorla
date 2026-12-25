import { act, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DisplayState } from '@/api/types'
import { createI18n } from '@/i18n'

import { cutInfo, stageOf, timeLimitOf } from './derive'
import { DisplayView } from './DisplayView'
import { question, state, team } from './fixtures'
import { detectSlots, slotAssetKey, snapshotOf, SOUND_SLOTS } from './soundSlots'

function renderView(s: DisplayState, connected = true, receivedAt = Date.now()) {
  const i18n = createI18n()
  const utils = render(
    <I18nextProvider i18n={i18n}>
      <DisplayView state={s} connected={connected} receivedAt={receivedAt} />
    </I18nextProvider>,
  )
  return {
    ...utils,
    update(next: DisplayState, conn = true, at = Date.now()) {
      utils.rerender(
        <I18nextProvider i18n={i18n}>
          <DisplayView state={next} connected={conn} receivedAt={at} />
        </I18nextProvider>,
      )
    },
  }
}

const ranked = (...totals: number[]) =>
  totals.map((total, i) => team(i + 1, { total, rank: 1 + totals.filter((x) => x > total).length }))

describe('stageOf / timeLimitOf', () => {
  it('stage yoksa null, varsa alanları okur', () => {
    expect(stageOf(state({ status: 'lobby' }))).toBeNull()
    const s = stageOf(state({ status: 'lobby', stage: { ordinal: 2, stage_count: 3, advance_count: 4, is_last: true } }))
    expect(s).toMatchObject({ ordinal: 2, stageCount: 3, advanceCount: 4, isLast: true, tiePending: false })
  })

  it('time_limit_ms yalnızca pozitif sayıysa döner', () => {
    expect(timeLimitOf(state({ status: 'answering', time_limit_ms: 30_000 }))).toBe(30_000)
    expect(timeLimitOf(state({ status: 'answering' }))).toBeNull()
    expect(timeLimitOf(state({ status: 'answering', time_limit_ms: 0 }))).toBeNull()
  })
})

describe('cutInfo', () => {
  it('eşitlik yoksa çizgi X satırdan sonra', () => {
    expect(cutInfo(ranked(50, 40, 30, 20), 2, false)).toEqual({ above: 2, tie: null })
  })
  it('kesme noktasındaki eşitlikte çizgi eşit bloğun üstüne çekilir', () => {
    expect(cutInfo(ranked(50, 40, 40, 20), 2, true)).toEqual({ above: 1, tie: { start: 1, end: 3, slots: 1 } })
  })
  it('eşitlik kesme noktasında değilse blok yok', () => {
    expect(cutInfo(ranked(50, 50, 30, 20), 3, true)).toEqual({ above: 3, tie: null })
  })
  it('advance yoksa ya da tümü geçiyorsa null', () => {
    expect(cutInfo(ranked(50, 40), null, false)).toBeNull()
    expect(cutInfo(ranked(50, 40), 2, false)).toBeNull()
  })
})

describe('halka oranı time_limit_ms ile', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('kalan / toplam süre oranını çizer; ilk görülen değere bağlı değildir', () => {
    // Soru 30 sn; ilk açılışta 15 sn kalmış (yeniden bağlanma): oran 0.5 olmalı.
    const { container } = renderView(
      state({ status: 'answering', remaining_ms: 15_000, time_limit_ms: 30_000, question: question() }),
    )
    const arc = container.querySelector('circle[stroke-dashoffset]')
    const circumference = 2 * Math.PI * 44
    expect(Number(arc?.getAttribute('stroke-dashoffset'))).toBeCloseTo(circumference * 0.5, 1)
  })

  it('time_limit_ms yoksa en büyük görülen değere döner (yedek)', () => {
    const { container } = renderView(state({ status: 'answering', remaining_ms: 15_000, question: question() }))
    const arc = container.querySelector('circle[stroke-dashoffset]')
    expect(Number(arc?.getAttribute('stroke-dashoffset'))).toBeCloseTo(0, 1)
  })
})

describe('etap şeridi', () => {
  it('soru ekranında "Etap 1/2 · Soru 7 / 12"', () => {
    renderView(state({ status: 'question_shown', question: question(), stage: { ordinal: 1, stage_count: 2 } }))
    expect(screen.getByText('Etap 1/2 · Soru 7 / 12')).toBeInTheDocument()
  })
  it('lobide etap numarası ve adı', () => {
    renderView(state({ status: 'lobby', stage: { ordinal: 1, stage_count: 2, name: 'Eleme Turu' } }))
    expect(screen.getByText('Etap 1/2')).toBeInTheDocument()
    expect(screen.getByText('Eleme Turu')).toBeInTheDocument()
  })
})

describe('stage_results', () => {
  it('advance_count çizgisini ve GEÇER etiketini gösterir', () => {
    renderView(state({ status: 'stage_results', teams: ranked(50, 40, 30, 20), stage: { advance_count: 2 } }))
    expect(screen.getByText('İlk 2 grup geçer')).toBeInTheDocument()
    expect(screen.getAllByTestId('cut-line')).toHaveLength(1)
    const rows = within(screen.getByTestId('board')).getAllByRole('group')
    expect(rows[2]?.querySelector('[data-testid="cut-line"]')).not.toBeNull()
    expect(within(rows[1] as HTMLElement).getByText('Geçer')).toBeInTheDocument()
    expect(screen.queryByTestId('tie-notice')).not.toBeInTheDocument()
  })

  it('tie_pending: eşitlik çipi, kesikli blok; hangi grubun geçeceği belirtilmez', () => {
    renderView(
      state({ status: 'stage_results', teams: ranked(50, 40, 40, 20), stage: { advance_count: 2, tie_pending: true } }),
    )
    const chip = screen.getByTestId('tie-notice')
    expect(chip).toHaveTextContent('Eşitlik · karar bekleniyor')
    expect(chip).toHaveTextContent('1 yer / 2 grup')
    const rows = within(screen.getByTestId('board')).getAllByRole('group')
    expect(rows.map((r) => r.dataset.tie)).toEqual([undefined, 'true', 'true', undefined])
    // Kesin geçen (üst) ve elenen (alt) etiketlenir; eşit blok etiketsiz kalır.
    expect(rows.map((r) => r.dataset.outcome)).toEqual(['advance', undefined, undefined, 'out'])
  })

  it('stage yoksa çizgi çizilmez', () => {
    renderView(state({ status: 'stage_results', teams: ranked(50, 40, 30) }))
    expect(screen.queryByTestId('cut-line')).not.toBeInTheDocument()
  })
})

describe('finished', () => {
  it('son etapta podyum: ilk üç basamak + kalan şerit', () => {
    renderView(
      state({ status: 'finished', teams: ranked(50, 40, 30, 20, 10), stage: { is_last: true } }),
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Final' })).toBeInTheDocument()
    const podium = screen.getByTestId('podium')
    expect(Array.from(podium.querySelectorAll('[data-place]')).map((e) => (e as HTMLElement).dataset.place)).toEqual([
      '2',
      '1',
      '3',
    ])
    expect(within(screen.getByRole('list', { name: 'Diğer sıralar' })).getAllByRole('listitem')).toHaveLength(2)
  })

  it('son etap değilse sıralama tablosu', () => {
    renderView(state({ status: 'finished', teams: ranked(50, 40), stage: { is_last: false } }))
    expect(screen.getByRole('heading', { level: 1, name: 'Etap tamamlandı' })).toBeInTheDocument()
    expect(screen.queryByTestId('podium')).not.toBeInTheDocument()
  })
})

describe('lobi QR', () => {
  it('genel /play adresi için QR çizer; grup kodu içermez', () => {
    renderView(state({ status: 'lobby', teams: [team(1, { connected: true })] }))
    const qr = screen.getByRole('img', { name: 'Katılım sayfası için QR kodu' })
    expect(qr.querySelector('path')?.getAttribute('d')).toMatch(/^M\d/)
  })

  it('QR sabit kartta: 20 rem kare, kart ≤ %30 genişlik', () => {
    renderView(state({ status: 'lobby', teams: [team(1, { connected: true })] }))
    const qr = screen.getByRole('img', { name: 'Katılım sayfası için QR kodu' })
    expect(qr.getAttribute('class')).toContain('size-[20rem]')
    expect(screen.getByTestId('qr-card').className).toContain('max-w-[30vw]')
  })
})

describe('açık giriş PIN', () => {
  const join = { pin: '482913', url: 'https://sorla.example/play#p=482913' }

  it('lobide büyük PIN gösterir ve QR kartı ≤ %45 yükseklik taşır', () => {
    renderView({ ...state({ status: 'lobby', teams: [team(1, { connected: true })] }), join })
    expect(screen.getByTestId('game-pin')).toHaveTextContent('482913')
    expect(screen.getByTestId('qr-card').className).toContain('max-h-[45vh]')
    expect(screen.queryByTestId('pin-chip')).not.toBeInTheDocument()
  })

  it('lobi dışında küçük PIN çipi gösterir; hazır gruplarda PIN yoktur', () => {
    renderView({ ...state({ status: 'scoreboard' }), join })
    expect(screen.getByTestId('pin-chip')).toHaveTextContent('PIN 482913')
    renderView(state({ status: 'lobby', teams: [team(1, { connected: true })] }))
    expect(screen.queryByTestId('game-pin')).not.toBeInTheDocument()
  })
})

describe('offline sayacı', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  it('deneme sayısı her yoklama aralığında artar', () => {
    renderView(state({ status: 'lobby' }), false)
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(screen.getByRole('alert')).toHaveTextContent('deneme 1')
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(screen.getByRole('alert')).toHaveTextContent('deneme 3')
  })
})

describe('tema', () => {
  afterEach(() => {
    document.getElementById('theme-overrides')?.remove()
  })
  const theme = {
    colors: { background: '#101820', surface: '#1b2733', text: '#f2f2f2', primary: '#ffb000', on_primary: '#101820', accent: '#7fd1b9' },
    font_family: 'system', style: 'stamp',
    assets: { logo: '/uploads/logo.png' },
  }

  it('temayı uygular, logoyu çizer, sökülünce temizler', () => {
    const { container, unmount } = renderView(state({ status: 'lobby', theme }))
    expect(document.getElementById('theme-overrides')?.textContent).toContain('--c-accent:#ffb000')
    expect(container.querySelector('header img')?.getAttribute('src')).toBe('/uploads/logo.png')
    unmount()
    expect(document.getElementById('theme-overrides')).toBeNull()
  })

  it('güvensiz logo URL\'sini çizmez', () => {
    const { container } = renderView(
      state({ status: 'lobby', theme: { ...theme, assets: { logo: 'https://evil.example/x.png' } } }),
    )
    expect(container.querySelector('header img')).toBeNull()
  })

  it('arka plan görseli yalnız lobi ve finalde; güvensiz URL çizilmez', () => {
    const bg = { ...theme, assets: { background_image: '/uploads/bg.jpg' } }
    const view = renderView(state({ status: 'lobby', theme: bg }))
    expect(screen.getByTestId('theme-backdrop').style.backgroundImage).toBe('url("/uploads/bg.jpg")')
    view.update(state({ status: 'scoreboard', theme: bg }))
    expect(screen.queryByTestId('theme-backdrop')).toBeNull()
    view.update(state({ status: 'finished', theme: bg, stage: { is_last: true } }))
    expect(screen.getByTestId('theme-backdrop')).toBeInTheDocument()
    view.update(state({ status: 'lobby', theme: { ...theme, assets: { background_image: 'https://evil.example/x")' } } }))
    expect(screen.queryByTestId('theme-backdrop')).toBeNull()
  })
})

describe('ses yuvaları', () => {
  it('13 yuva ve varlık anahtarı eşlemesi', () => {
    expect(SOUND_SLOTS).toHaveLength(13)
    expect(slotAssetKey('tick-end')).toBe('sound_tick_end')
    expect(slotAssetKey('join')).toBe('sound_join')
  })

  const snap = (o: Parameters<typeof state>[0], version = 5) => {
    const s = state(o)
    if (s.session !== null) s.session.version = version
    return snapshotOf(s)
  }

  it('geçiş → yuva', () => {
    const lobby = snap({ status: 'lobby', teams: [team(1, { connected: false })] })
    const lobby2 = snap({ status: 'lobby', teams: [team(1, { connected: true })] }, 6)
    expect(detectSlots(lobby, lobby2)).toEqual(['join'])
    const shown = snap({ status: 'question_shown', question: question() }, 7)
    expect(detectSlots(lobby2, shown)).toEqual(['question'])
    const ans = snap({ status: 'answering', question: question() }, 8)
    expect(detectSlots(shown, ans)).toEqual(['start'])
    expect(detectSlots(ans, snap({ status: 'locked', question: question() }, 9))).toEqual(['lock'])
    const locked = snap({ status: 'locked', question: question() }, 9)
    const good = snap(
      {
        status: 'revealed',
        question: question({ correct_option_id: 'oa' }),
        teams: [team(1, { option_id: 'oa' })],
      },
      10,
    )
    const bad = snap(
      {
        status: 'revealed',
        question: question({ correct_option_id: 'oa' }),
        teams: [team(1, { option_id: 'ob' })],
      },
      10,
    )
    expect(detectSlots(locked, good)).toEqual(['correct'])
    expect(detectSlots(locked, bad)).toEqual(['wrong'])
    expect(detectSlots(good, snap({ status: 'scoreboard' }, 11))).toEqual(['board'])
    expect(detectSlots(good, snap({ status: 'finished', stage: { is_last: true } }, 11))).toEqual(['final'])
    expect(detectSlots(good, snap({ status: 'finished', stage: { is_last: false } }, 11))).toEqual(['stage'])
  })

  it('büyük final: perde, yarış ve sıralar ortak ses; birinci temanın final sesi, podyum sessiz', () => {
    const at = (view: NonNullable<DisplayState['final_view']>, version: number) => {
      const s = state({ status: 'finished', stage: { is_last: true } })
      if (s.session !== null) s.session.version = version
      return snapshotOf({ ...s, final_view: view })
    }
    const results = snap({ status: 'stage_results', stage: { is_last: true } }, 10)
    expect(detectSlots(results, at('curtain', 11))).toEqual(['curtain'])
    expect(detectSlots(at('curtain', 11), at('race', 12))).toEqual(['race'])
    expect(detectSlots(at('race', 12), at('race', 13))).toEqual([])
    expect(detectSlots(at('race', 12), at('third', 13))).toEqual(['place'])
    expect(detectSlots(at('third', 13), at('second', 14))).toEqual(['place'])
    expect(detectSlots(at('second', 14), at('first', 15))).toEqual(['final'])
    expect(detectSlots(at('first', 15), at('podium', 16))).toEqual([])
    expect(detectSlots(at('curtain', 11), at('podium', 12))).toEqual(['final'])
    expect(detectSlots(at('podium', 16), at('hardest', 17))).toEqual([])
  })

  it('ilk durum, paused, geriye dönük sürüm ve aynı durum sessiz', () => {
    const a = snap({ status: 'answering', question: question() }, 8)
    expect(detectSlots(null, a)).toEqual([])
    expect(detectSlots(a, snap({ status: 'paused', question: question() }, 9))).toEqual([])
    expect(detectSlots(snap({ status: 'locked', question: question() }, 9), snap({ status: 'answering', question: question() }, 8))).toEqual([])
    expect(detectSlots(a, a)).toEqual([])
  })

  it('etap girişinde lobiye geçişte stage sesi', () => {
    const prev = snap({ status: 'finished', stage: { ordinal: 1, is_last: false } }, 5)
    const next = snap({ status: 'lobby', stage: { ordinal: 2 } }, 6)
    expect(detectSlots(prev, next)).toEqual(['stage'])
  })
})

describe('tema sesleri çalma', () => {
  const played: string[] = []
  beforeEach(() => {
    played.length = 0
    vi.stubGlobal(
      'Audio',
      class {
        ended = false
        paused = false
        src: string
        constructor(src: string) {
          this.src = src
        }
        play() {
          played.push(this.src)
          return Promise.resolve()
        }
        pause() {
          this.paused = true
        }
      },
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const withTheme = (o: Parameters<typeof state>[0], version: number) => {
    const s = state({
      ...o,
      theme: { colors: null, font_family: 'system', style: 'stamp', assets: { sound_lock: '/uploads/lock.mp3', sound_offline: '/uploads/off.mp3' } },
    })
    if (s.session !== null) s.session.version = version
    return s
  }

  it('yüklenmiş yuvayı geçişte çalar, ilk durumda ve yüklenmemiş yuvada sessiz', () => {
    const r = renderView(withTheme({ status: 'answering', remaining_ms: 20_000, question: question() }, 5))
    expect(played).toEqual([])
    r.update(withTheme({ status: 'locked', remaining_ms: 0, question: question() }, 6))
    expect(played).toEqual(['/uploads/lock.mp3'])
    // 'board' yuvası tanımlı değil: sessiz.
    r.update(withTheme({ status: 'scoreboard' }, 7))
    expect(played).toEqual(['/uploads/lock.mp3'])
  })

  it('offline: bant çıktığında bir kez çalar', () => {
    vi.useFakeTimers()
    try {
      const r = renderView(withTheme({ status: 'lobby' }, 5), true)
      r.update(withTheme({ status: 'lobby' }, 5), false)
      act(() => {
        vi.advanceTimersByTime(2_000)
      })
      expect(played).toEqual(['/uploads/off.mp3'])
    } finally {
      vi.useRealTimers()
    }
  })
})
