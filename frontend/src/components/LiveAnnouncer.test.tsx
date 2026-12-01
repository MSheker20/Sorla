import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { LiveAnnouncer } from './LiveAnnouncer'

describe('LiveAnnouncer', () => {
  it('metin mesajını nazik canlı bölgede çizer; lang verilmezse öznitelik koymaz', () => {
    const { container } = render(<LiveAnnouncer message="Merhaba" />)
    const region = container.querySelector('[aria-live="polite"]')
    expect(region).toHaveAttribute('role', 'status')
    expect(region).toHaveTextContent('Merhaba')
    expect(region).not.toHaveAttribute('lang')
  })

  it('lang verilirse bölgeye lang özniteliği yazılır', () => {
    const { container } = render(<LiveAnnouncer message="Hello" lang="en" />)
    expect(container.querySelector('[aria-live="polite"]')).toHaveAttribute('lang', 'en')
  })

  it('mesaj ReactNode olabilir: iç içe lang\'lı parça korunur', () => {
    const { container } = render(
      <LiveAnnouncer
        message={
          <>
            Soru 1: <span lang="en">What is it?</span>
          </>
        }
      />,
    )
    const region = container.querySelector('[aria-live="polite"]')
    expect(region).toHaveTextContent('Soru 1: What is it?')
    expect(region?.querySelector('span[lang="en"]')).toHaveTextContent('What is it?')
  })
})
