import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FitToHeight } from './FitToHeight'

/** jsdom yerleşim hesaplamaz: ölçüleri elle veririz. */
function measure(el: HTMLElement, values: Partial<Record<'clientHeight' | 'scrollHeight' | 'offsetHeight', number>>): void {
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(el, name, { configurable: true, value })
  }
}

class FakeObserver {
  static instances: FakeObserver[] = []
  observed: Element[] = []
  disconnect = vi.fn()
  callback: () => void
  constructor(callback: () => void) {
    this.callback = callback
    FakeObserver.instances.push(this)
  }
  observe(el: Element): void {
    this.observed.push(el)
  }
  unobserve(): void {}
}

afterEach(() => {
  vi.unstubAllGlobals()
  FakeObserver.instances = []
})

function setup(outerHeight: number, contentHeight: number) {
  // Her çağrıda yeni öğe: React aynı öğeyi atlar, yeniden sığdırma çalışmaz.
  const ui = () => (
    <FitToHeight>
      <p>içerik</p>
    </FitToHeight>
  )
  const utils = render(ui())
  const outer = utils.container.firstElementChild as HTMLElement
  const inner = outer.firstElementChild as HTMLElement
  measure(outer, { clientHeight: outerHeight })
  measure(inner, { scrollHeight: contentHeight, offsetHeight: contentHeight })
  // Ölçüler verildikten sonra yeniden sığdırmayı tetikle.
  utils.rerender(ui())
  return { outer, inner, utils }
}

describe('FitToHeight', () => {
  it('sığan içerikte ölçeklemez ve data-clipped işareti koymaz', () => {
    const { outer, inner } = setup(500, 400)
    expect(inner.style.transform).toBe('')
    expect(outer).not.toHaveAttribute('data-clipped')
  })

  it('biraz taşan içeriği küçültür; yine de sığdığı için data-clipped yoktur', () => {
    const { outer, inner } = setup(500, 600)
    expect(inner.style.transform).toMatch(/^scale\(0\.[78]/)
    expect(outer).not.toHaveAttribute('data-clipped')
  })

  it('en küçük ölçekte (0.7) bile sığmıyorsa kök öğe data-clipped="true" olur', () => {
    const { outer, inner } = setup(100, 500)
    expect(inner.style.transform).toBe('scale(0.7)')
    expect(outer).toHaveAttribute('data-clipped', 'true')
  })

  it('içerik küçülüp sığınca işaret kalkar', () => {
    const { outer, inner, utils } = setup(100, 500)
    expect(outer).toHaveAttribute('data-clipped', 'true')
    measure(inner, { scrollHeight: 90, offsetHeight: 90 })
    utils.rerender(
      <FitToHeight>
        <p>kısa</p>
      </FitToHeight>,
    )
    expect(outer).not.toHaveAttribute('data-clipped')
  })

  it('hem dış kutuyu hem iç içeriği izler; sökülünce disconnect eder', () => {
    vi.stubGlobal('ResizeObserver', FakeObserver)
    const { outer, inner, utils } = setup(500, 400)
    const observer = FakeObserver.instances[0]
    expect(observer?.observed).toEqual([outer, inner])
    utils.unmount()
    expect(observer?.disconnect).toHaveBeenCalledTimes(1)
  })
})
