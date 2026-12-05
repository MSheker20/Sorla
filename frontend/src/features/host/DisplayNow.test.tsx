import { render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import type { HostState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { DisplayNow } from './DisplayNow'
import { availableControls, displayScreenOf, screenAfter } from './hostLogic'

function hostState(status: string, hasNext = true): HostState {
  return {
    server_now: '2026-01-01T00:00:00Z',
    session: { id: 's', stage_id: 'st', status, version: 1, rev: 1, content_locale: 'tr', players_enabled: true, deadline_at: null, remaining_ms: null, host_connected: true, last_transition: null },
    game: { id: 'g', join_mode: 'teams', status: 'open' },
    host_devices: [],
    display_connected: true,
    teams: [],
    option_counts: {},
    ...(hasNext ? { next_question: { game_question_id: 'q2', text: { tr: 'x' }, correct_option_id: null } } : {}),
  }
}

function show(status: string, hasNext = true) {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  render(
    <I18nextProvider i18n={createI18n()}>
      <DisplayNow state={hostState(status, hasNext)} />
    </I18nextProvider>,
  )
}

describe('DisplayNow', () => {
  it('lobide "Etap girişi" ve ilerleyince "Soru"', () => {
    show('lobby')
    const el = screen.getByTestId('display-now')
    expect(el).toHaveTextContent('Display şu an: Etap girişi')
    expect(el).toHaveTextContent('İlerleyince: Soru')
  })

  it('scoreboard: Soru arası; sonraki soru yoksa etap sonucuna ilerler', () => {
    show('scoreboard', false)
    expect(screen.getByTestId('display-now')).toHaveTextContent('Soru arası')
    expect(screen.getByTestId('display-now')).toHaveTextContent('İlerleyince: Etap sonucu')
  })

  it('soru sırasında ekran değişmeyen birincil eylemde ilerleme ipucu yok', () => {
    show('answering')
    expect(screen.getByTestId('display-now')).not.toHaveTextContent('İlerleyince')
  })
})

describe('geçiş denetimi (yalnız geçerli durumda)', () => {
  it('etap girişinden soruya yalnız lobide; soru arasından sonrakine yalnız scoreboard/revealed', () => {
    const ids = (s: string) => availableControls(hostState(s)).map((c) => c.id)
    expect(ids('lobby')).toContain('show_question')
    expect(ids('answering')).not.toContain('show_question')
    expect(ids('scoreboard')).toContain('show_question')
    expect(ids('stage_results')).not.toContain('show_question')
    expect(displayScreenOf('stage_results')).toBe('stage_results')
    expect(screenAfter('finalize')).toBe('stage_end')
  })
})
