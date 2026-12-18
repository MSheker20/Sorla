import { render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import type { DisplayQuestion } from '@/api/types'
import { createI18n } from '@/i18n'

import { DisplayView } from './DisplayView'
import { question, state } from './fixtures'

function view(q: Partial<DisplayQuestion>) {
  return render(
    <I18nextProvider i18n={createI18n()}>
      <DisplayView state={state({ status: 'answering', remaining_ms: 10_000, question: question(q) })} connected receivedAt={Date.now()} />
    </I18nextProvider>,
  )
}

const hidden = (el: Element | null): boolean => el?.closest('.d-zoom-out') !== null

describe('canlı büyütme ve soru boyutu', () => {
  it('soru boyutu başlangıç kademesini büyütür', () => {
    view({ text_size: 'huge' })
    expect(screen.getByRole('heading', { level: 1 }).className).toContain('text-[7.5rem]')
  })

  it('metin büyütmede medya ve şıklar gizlenir, DOM\'da kalır', () => {
    view({ image_url: '/uploads/a.png', zoom: 'text' })
    expect(hidden(screen.getByTestId('question-image'))).toBe(true)
    expect(hidden(document.querySelector('.d-options'))).toBe(true)
    expect(hidden(screen.getByRole('heading', { level: 1 }))).toBe(false)
  })

  it('medya büyütmede soru gizlenir, medya görünür', () => {
    view({ image_url: '/uploads/a.png', zoom: 'media' })
    expect(hidden(screen.getByTestId('question-image'))).toBe(false)
    expect(hidden(screen.getByRole('heading', { level: 1 }))).toBe(true)
  })

  it('medyasız soruda medya büyütmesi yok sayılır', () => {
    view({ zoom: 'media' })
    expect(hidden(screen.getByRole('heading', { level: 1 }))).toBe(false)
  })

  it('kalın kelime işaretsiz çizilir, gövde incelir; soru yazı tipi uygulanır', () => {
    view({ text: { text: 'Hangisi **değildir**?', locale: 'tr' }, font: 'lora' })
    const h1 = screen.getByRole('heading', { level: 1, name: 'Hangisi değildir?' })
    expect(h1.className).toContain('font-medium')
    expect(h1.querySelector('strong')).toHaveTextContent('değildir')
    expect((document.querySelector('[data-zoom]') as HTMLElement).style.fontFamily).toContain('Lora Variable')
  })
})
