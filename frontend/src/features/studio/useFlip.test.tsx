import { render } from '@testing-library/react'
import { useRef, type JSX } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useFlip } from './useFlip'

function List({ ids }: { ids: string[] }): JSX.Element {
  const ref = useRef<HTMLUListElement>(null)
  useFlip(ref, ids.join())
  return (
    <ul ref={ref}>
      {ids.map((id) => (
        <li key={id} data-flip={id}>
          {id}
        </li>
      ))}
    </ul>
  )
}

function setReduced(reduced: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}

describe('useFlip', () => {
  const animate = vi.fn()
  beforeEach(() => {
    // jsdom yerleşim yapmaz: offsetTop = sıra × 50.
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return Array.from(this.parentElement?.children ?? []).indexOf(this) * 50
    })
    HTMLElement.prototype.animate = animate
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    animate.mockReset()
  })

  it('sıra değişince kartlar eski yerinden kayar', () => {
    setReduced(false)
    const { rerender } = render(<List ids={['a', 'b', 'c']} />)
    expect(animate).not.toHaveBeenCalled()
    rerender(<List ids={['c', 'a', 'b']} />)
    const moves = animate.mock.calls.map(([frames]) => (frames as Keyframe[])[0]?.transform)
    expect(moves).toEqual(['translateY(100px)', 'translateY(-50px)', 'translateY(-50px)'])
  })

  it('prefers-reduced-motion açıkken animasyon yok', () => {
    setReduced(true)
    const { rerender } = render(<List ids={['a', 'b', 'c']} />)
    rerender(<List ids={['c', 'a', 'b']} />)
    expect(animate).not.toHaveBeenCalled()
  })
})
