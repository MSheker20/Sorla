import { act, render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DisplayState } from '@/api/types'
import { createI18n } from '@/i18n'

import { DisplayView } from './DisplayView'
import { option, question, state, team } from './fixtures'

const T0 = 1_000_000

function setup(initial: DisplayState) {
  const i18n = createI18n()
  const ui = (s: DisplayState, at: number) => (
    <I18nextProvider i18n={i18n}>
      <DisplayView state={s} connected receivedAt={at} />
    </I18nextProvider>
  )
  const utils = render(ui(initial, Date.now()))
  const region = (): HTMLElement => {
    const el = utils.container.ownerDocument.querySelector<HTMLElement>('[aria-live="polite"]')
    if (el === null) throw new Error('canlı bölge yok')
    return el
  }
  return {
    region,
    /** Bölgedeki mevcut duyuru düğümü: aynı düğüm = yeni duyuru çıkmadı. */
    node: () => region().firstElementChild,
    say: () => region().textContent,
    update(next: DisplayState) {
      utils.rerender(ui(next, Date.now()))
    },
  }
}

const q = question({ options: [option(0), option(1), option(2), option(3)], correct_option_id: 'ob' })

describe('display duyuruları (aria-live)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('kalıcı, nazik bir canlı bölge çizer ve açılışta sessizdir', () => {
    const a = setup(state({ status: 'question_shown', question: q }))
    expect(a.region()).toHaveAttribute('aria-live', 'polite')
    expect(a.region()).toHaveAttribute('role', 'status')
    expect(a.say()).toBe('')
  })

  it('durum geçişlerinde kısa bir duyuru yapar', () => {
    const a = setup(state({ status: 'lobby' }))
    a.update(state({ status: 'question_shown', question: q }))
    expect(a.say()).toBe('Soru 7 / 12: Başkent neresidir?')

    a.update(state({ status: 'answering', question: q, remaining_ms: 30_000, time_limit_ms: 30_000 }))
    expect(a.say()).toBe('Süre başladı, 30 saniye')

    a.update(state({ status: 'paused', question: q, remaining_ms: 20_000 }))
    expect(a.say()).toBe('Duraklatıldı')

    a.update(state({ status: 'answering', question: q, remaining_ms: 20_000, time_limit_ms: 30_000 }))
    expect(a.say()).toBe('Süre devam ediyor, 20 saniye')

    a.update(state({ status: 'locked', question: q, remaining_ms: 5_000 }))
    expect(a.say()).toBe('Cevaplar kilitlendi')

    a.update(state({ status: 'revealed', question: q }))
    expect(a.say()).toBe('Cevap açıldı. Doğru şık: B')

    a.update(state({ status: 'scoreboard', teams: [team(1), team(2)] }))
    expect(a.say()).toBe('Puan durumu')

    a.update(state({ status: 'stage_results', stage: {} }))
    expect(a.say()).toBe('Etap sonucu')

    a.update(state({ status: 'finished', stage: { is_last: true } }))
    expect(a.say()).toBe('Yarışma tamamlandı')
  })

  it('aynı durumdaki yeniden çizimler ve puan/katılım değişimleri sessizdir', () => {
    const a = setup(state({ status: 'scoreboard', teams: [team(1)] }))
    a.update(state({ status: 'lobby', teams: [team(1)] }))
    const before = a.node()
    a.update(state({ status: 'lobby', teams: [team(1, { connected: true }), team(2, { connected: true })] }))
    expect(a.node()).toBe(before)
  })

  it('iptal edilen oturumu duyurur', () => {
    const a = setup(state({ status: 'lobby' }))
    a.update(state({ status: 'aborted' }))
    expect(a.say()).toBe('Oturum sonlandırıldı')
  })

  it('süre eşiklerinde (10, 5) ve süre dolunca birer kez duyurur; saniye saniye değil', () => {
    const a = setup(state({ status: 'answering', question: q, remaining_ms: 12_000, time_limit_ms: 30_000 }))
    expect(a.say()).toBe('')
    const seen: string[] = []
    let last = a.node()
    // 12 sn → 0 sn: her saniye ilerlet, duyuru düğümü her değiştiğinde metni kaydet.
    for (let s = 1; s <= 12; s++) {
      act(() => {
        vi.advanceTimersByTime(1_000)
      })
      if (a.node() !== last) {
        seen.push(a.say())
        last = a.node()
      }
    }
    expect(seen).toEqual(['Kalan süre 10 saniye', 'Kalan süre 5 saniye', 'Süre doldu'])
  })

  it('süre doldu duyurusundan sonra gelen kilit geçişi tekrar konuşmaz', () => {
    const a = setup(state({ status: 'answering', question: q, remaining_ms: 2_000, time_limit_ms: 30_000 }))
    act(() => {
      vi.advanceTimersByTime(2_500)
    })
    expect(a.say()).toBe('Süre doldu')
    const node = a.node()
    a.update(state({ status: 'locked', question: q, remaining_ms: 0 }))
    expect(a.say()).toBe('Süre doldu')
    expect(a.node()).toBe(node)
  })

  it('süre uzatılınca (sayaç artınca) eşik tekrarı olmaz', () => {
    const a = setup(state({ status: 'answering', question: q, remaining_ms: 11_000, time_limit_ms: 30_000 }))
    act(() => {
      vi.advanceTimersByTime(1_500)
    })
    expect(a.say()).toBe('Kalan süre 10 saniye')
    const node = a.node()
    // Host 30 sn ekledi: aynı durum ve soru, sayaç yukarı sıçrar.
    a.update(state({ status: 'answering', question: q, remaining_ms: 40_000, time_limit_ms: 30_000 }))
    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(a.node()).toBe(node)
  })

  it('yeniden çekimle saniye 11→10→11→10 zıplasa da 10 sn eşiği bir kez söylenir', () => {
    const a = setup(state({ status: 'answering', question: q, remaining_ms: 12_000, time_limit_ms: 30_000 }))
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(a.say()).toBe('Kalan süre 10 saniye')
    const node = a.node()
    a.update(state({ status: 'answering', question: q, remaining_ms: 11_000, time_limit_ms: 30_000 }))
    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(a.node()).toBe(node)
  })

  it('süre uzatıldıktan sonra eşikler yeniden duyurulur', () => {
    const a = setup(state({ status: 'answering', question: q, remaining_ms: 11_000, time_limit_ms: 30_000 }))
    act(() => {
      vi.advanceTimersByTime(1_500)
    })
    expect(a.say()).toBe('Kalan süre 10 saniye')
    const node = a.node()
    a.update(state({ status: 'answering', question: q, remaining_ms: 40_000, time_limit_ms: 30_000 }))
    for (let s = 0; s < 30; s++) {
      act(() => {
        vi.advanceTimersByTime(1_000)
      })
    }
    expect(a.say()).toBe('Kalan süre 10 saniye')
    expect(a.node()).not.toBe(node)
  })

  it('süre dolup yeniden açılan soruda elle kilit yine duyurulur', () => {
    const a = setup(state({ status: 'answering', question: q, remaining_ms: 2_000, time_limit_ms: 30_000 }))
    act(() => {
      vi.advanceTimersByTime(2_500)
    })
    expect(a.say()).toBe('Süre doldu')
    a.update(state({ status: 'locked', question: q, remaining_ms: 0 }))
    expect(a.say()).toBe('Süre doldu')
    a.update(state({ status: 'answering', question: q, remaining_ms: 20_000, time_limit_ms: 30_000 }))
    expect(a.say()).toBe('Süre başladı, 20 saniye')
    // Host bu kez elle kilitledi: süre dolmadı, duyuru bastırılmamalı.
    a.update(state({ status: 'locked', question: q, remaining_ms: 15_000 }))
    expect(a.say()).toBe('Cevaplar kilitlendi')
  })

  it('içerik metni arayüzden farklı dildeyse mesajda lang\'lı parça olur', () => {
    const en = question({ text: { text: 'What is the capital?', locale: 'en' } })
    const a = setup(state({ status: 'lobby' }))
    a.update(state({ status: 'question_shown', question: en }))
    expect(a.say()).toBe('Soru 7 / 12: What is the capital?')
    const span = a.region().querySelector('span[lang]')
    expect(span).toHaveAttribute('lang', 'en')
    expect(span).toHaveTextContent('What is the capital?')
  })

  it('içerik arayüzle aynı dildeyse lang\'lı parça eklenmez', () => {
    const a = setup(state({ status: 'lobby' }))
    a.update(state({ status: 'question_shown', question: q }))
    expect(a.say()).toBe('Soru 7 / 12: Başkent neresidir?')
    expect(a.region().querySelector('[lang]')).toBeNull()
  })
})
