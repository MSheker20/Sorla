import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createI18n } from '@/i18n'

import { audioEngine, MAX_VOICES } from './audioEngine'
import { DisplayView } from './DisplayView'
import { state } from './fixtures'
import { CEREMONY_SOUNDS, SOUND_SLOTS } from './soundSlots'
import { StartOverlay } from './StartOverlay'
import { synthesize } from './synth'

/** Düğüm grafiği çizilmeden çağrıları sayan sahte AudioContext. */
function param() {
  return {
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  }
}
function node() {
  const n: Record<string, unknown> = {
    connect: vi.fn((to: unknown) => to ?? n),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    gain: param(),
    frequency: param(),
    Q: param(),
    threshold: param(),
    knee: param(),
    ratio: param(),
    attack: param(),
    release: param(),
    getChannelData: () => new Float32Array(8),
  }
  return n
}

let created: FakeContext[] = []
let oscStarts = 0

class FakeContext {
  state: 'running' | 'suspended' = 'suspended'
  currentTime = 0
  sampleRate = 8000
  destination = node()
  resume = vi.fn(() => {
    this.state = 'running'
    return Promise.resolve()
  })
  close = vi.fn(() => Promise.resolve())
  constructor() {
    created.push(this)
  }
  createGain = () => node()
  createDynamicsCompressor = () => node()
  createBiquadFilter = () => node()
  createBuffer = () => node()
  createBufferSource = () => {
    const n = node()
    return n
  }
  createOscillator = () => {
    const n = node()
    ;(n.start as ReturnType<typeof vi.fn>).mockImplementation(() => {
      oscStarts += 1
    })
    return n
  }
}

beforeEach(() => {
  created = []
  oscStarts = 0
  vi.stubGlobal('AudioContext', FakeContext)
})
afterEach(() => {
  audioEngine.reset()
  vi.unstubAllGlobals()
})

describe('Damga sentezi', () => {
  it('13 yuvanın hepsi bir süre döndürür; final ve stage azaltılmış harekette kısalır', () => {
    const ctx = new FakeContext() as unknown as AudioContext
    const out = node() as unknown as AudioNode
    for (const slot of [...SOUND_SLOTS, ...CEREMONY_SOUNDS]) {
      const d = synthesize(ctx, out, slot, 0, { reduced: false })
      expect(d).toBeGreaterThan(0)
      expect(d).toBeLessThanOrEqual(3.8)
    }
    expect(synthesize(ctx, out, 'final', 0, { reduced: false })).toBe(3.8)
    expect(synthesize(ctx, out, 'final', 0, { reduced: true })).toBe(1.6)
    expect(synthesize(ctx, out, 'stage', 0, { reduced: false })).toBeCloseTo(0.7)
    expect(synthesize(ctx, out, 'stage', 0, { reduced: true })).toBeCloseTo(0.3)
    expect(synthesize(ctx, out, 'join', 0, { reduced: true })).toBeCloseTo(0.07)
  })
})

describe('ses motoru', () => {
  it('başlatılmadan sessizdir; başlatınca bağlam açılır ve çalar', async () => {
    audioEngine.play('lock', false)
    expect(created).toHaveLength(0)
    expect(oscStarts).toBe(0)
    expect(await audioEngine.start()).toBe(true)
    expect(created).toHaveLength(1)
    expect(created[0]?.state).toBe('running')
    audioEngine.play('lock', false)
    expect(oscStarts).toBe(2)
  })

  it('AudioContext yoksa başlatma başarısız olur ama hata atmaz', async () => {
    vi.stubGlobal('AudioContext', undefined)
    expect(await audioEngine.start()).toBe(false)
    expect(audioEngine.isStarted()).toBe(false)
  })

  it('aynı anda en çok 2 ses: üçüncüde en eskisi kesilir; tik yer yoksa atlanır', async () => {
    await audioEngine.start()
    audioEngine.play('lock', false)
    audioEngine.play('question', false)
    const before = oscStarts
    audioEngine.play('tick', false)
    expect(oscStarts).toBe(before)
    audioEngine.play('correct', false)
    expect(oscStarts).toBeGreaterThan(before)
    expect(MAX_VOICES).toBe(2)
  })
})

describe('Başlat katmanı', () => {
  it('düğme odaklıdır; tıklayınca ses motoru açılır', async () => {
    const user = userEvent.setup()
    render(
      <I18nextProvider i18n={createI18n()}>
        <StartOverlay onStart={() => undefined} />
      </I18nextProvider>,
    )
    const button = screen.getByRole('button')
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true')
    expect(button).toHaveFocus()
    await user.tab()
    expect(button).toHaveFocus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(audioEngine.isStarted()).toBe(true)
    })
  })
})

describe('tema yuvası boşsa varsayılan sentez', () => {
  it('Başlat sonrası geçişte sentez çalar, tema dosyası varsa Audio kullanılır', async () => {
    await audioEngine.start()
    const i18n = createI18n()
    const make = (status: string, version: number, theme?: Parameters<typeof state>[0]['theme']) => {
      const s = state({ status, remaining_ms: status === 'locked' ? 0 : 5000, theme })
      if (s.session !== null) s.session.version = version
      return <I18nextProvider i18n={i18n}><DisplayView state={s} connected receivedAt={Date.now()} /></I18nextProvider>
    }
    const r = render(make('answering', 5))
    expect(oscStarts).toBe(0)
    r.rerender(make('locked', 6))
    expect(oscStarts).toBe(2)

    const played: string[] = []
    vi.stubGlobal(
      'Audio',
      class {
        src: string
        constructor(src: string) {
          this.src = src
        }
        play() {
          played.push(this.src)
          return Promise.resolve()
        }
        pause() {}
      },
    )
    const theme = { colors: null, font_family: 'system', style: 'stamp', assets: { sound_board: '/uploads/b.mp3' } }
    const before = oscStarts
    r.rerender(make('scoreboard', 7, theme))
    expect(played).toEqual(['/uploads/b.mp3'])
    expect(oscStarts).toBe(before)
  })
})
