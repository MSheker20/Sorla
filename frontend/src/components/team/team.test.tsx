import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { TeamBadge } from './TeamBadge'
import { teamHue } from './hues'
import { TeamMark } from './TeamMark'
import { SHAPE_PATHS, TEAM_SHAPES } from './shapes'

describe('TeamMark', () => {
  it('10 şeklin tümü için yol tanımlıdır', () => {
    for (const s of TEAM_SHAPES) expect(SHAPE_PATHS[s]).toMatch(/^M/)
  })

  it('varsayılan olarak dekoratiftir ve renk değişkenini yazar', () => {
    const { container } = render(<TeamMark team={{ color: 'team-3', shape: 'triangle', fill: 'solid' }} />)
    const svg = container.querySelector('svg')
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('data-g', '2')
    expect(svg?.style.getPropertyValue('--g-h')).toBe('48')
    expect(container.querySelector('path')).toHaveAttribute('data-shape', 'triangle')
  })

  it('ring dolgusu kontur olarak çizilir', () => {
    const { container } = render(<TeamMark team={{ color: 'team-11', shape: 'star', fill: 'ring' }} />)
    expect(container.querySelector('path')).toHaveAttribute('fill', 'none')
  })

  it('bilinmeyen şekil ve renk güvenli yedeğe düşer', () => {
    const { container } = render(<TeamMark team={{ color: 'x', shape: 'bogus', fill: '?' }} label="Grup" />)
    expect(container.querySelector('path')).toHaveAttribute('data-shape', 'circle')
    expect(container.querySelector('path')).toHaveAttribute('data-fill', 'solid')
    expect(screen.getByRole('img', { name: 'Grup' })).toBeInTheDocument()
  })

  it('hue üretimi tablodaki ilk değerlerle eşleşir', () => {
    expect([0, 1, 2, 3, 19].map(teamHue)).toEqual([335, 167, 48, 240, 205])
  })
})

describe('TeamBadge', () => {
  it('numara ve adı gösterir', () => {
    render(<TeamBadge team={{ color: 'team-1', shape: 'circle', fill: 'solid', number: 4 }} name="Kırmızı Kediler" />)
    expect(screen.getByText('4')).toBeInTheDocument()
    expect(screen.getByTitle('Kırmızı Kediler')).toBeInTheDocument()
  })
})
