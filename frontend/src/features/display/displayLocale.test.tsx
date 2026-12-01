import { render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import { createI18n } from '@/i18n'

import { DisplayView } from './DisplayView'
import { option, question, state, txt } from './fixtures'

describe('display içerik dili (set_locale)', () => {
  it('oturum dili en: arayüz en; eksik çeviride varsayılana düşen şık kendi diliyle işaretlenir', () => {
    const q = question({
      text: txt('What is the capital?', 'en'),
      options: [{ ...option(0), text: txt('Ankara', 'en') }, option(1, 'Yalnız Türkçe')],
    })
    render(
      <I18nextProvider i18n={createI18n()}>
        <DisplayView state={state({ status: 'question_shown', content_locale: 'en', question: q })} connected receivedAt={Date.now()} />
      </I18nextProvider>,
    )
    expect(document.documentElement.lang).toBe('en')
    expect(screen.getByRole('heading', { level: 1, name: 'What is the capital?' })).toHaveAttribute('lang', 'en')
    expect(screen.getByText('Ankara')).toHaveAttribute('lang', 'en')
    expect(screen.getByText('Yalnız Türkçe')).toHaveAttribute('lang', 'tr')
  })
})
