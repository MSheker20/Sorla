import { fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { HostState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { makeQuestion, makeState, makeTeam } from './hostFixtures'
import { SettingsPanel } from './SettingsPanel'
import type { HostRunner } from './useHostRunner'

function runner(): HostRunner {
  return {
    pending: null,
    notice: null,
    dismiss: vi.fn(),
    run: vi.fn(),
    runAction: vi.fn().mockResolvedValue(true),
  }
}

function withLocales(s: HostState, contentLocales: string[]): HostState {
  if (s.session === null) throw new Error('oturum yok')
  return { ...s, session: { ...s.session, content_locales: contentLocales, default_locale: 'tr' } }
}

function renderPanel(state: HostState, r = runner()): void {
  render(
    <I18nextProvider i18n={createI18n()}>
      <SettingsPanel state={state} runner={r} connected />
    </I18nextProvider>,
  )
}

/** Yalnızca TR metinli içerik: çıkarım yalnız `tr` bulur. */
function trOnly(status: string, over: Partial<HostState> = {}): HostState {
  return makeState(status, {
    question: makeQuestion({
      text: { tr: 'Yalnız Türkçe' },
      options: [
        { id: 'o1', label: 'A', text: { tr: 'Bir' }, is_correct: false },
        { id: 'o2', label: 'B', text: { tr: 'İki' }, is_correct: true },
      ],
    }),
    teams: [makeTeam(1, { name: { tr: 'Grup 1' } }), makeTeam(2, { name: { tr: 'Grup 2' } })],
    ...over,
  })
}

beforeEach(() => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
})

describe('SettingsPanel içerik dili (set_locale)', () => {
  it('seçenekleri oturumun content_locales listesinden alır (eksik çeviride de)', () => {
    renderPanel(withLocales(trOnly('revealed'), ['tr', 'en']))
    const select = screen.getByLabelText('İçerik dili')
    expect(within(select).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual(['tr', 'en'])
  })

  it('tek içerik dilinde seçici gösterilmez (metinde başka dil olsa da)', () => {
    renderPanel(withLocales(makeState('revealed'), ['tr']))
    expect(screen.queryByLabelText('İçerik dili')).toBeNull()
  })

  it('content_locales yoksa metinlerden çıkarıma döner', () => {
    renderPanel(makeState('revealed'))
    const select = screen.getByLabelText('İçerik dili')
    expect(within(select).getAllByRole('option')).toHaveLength(2)
  })
})

describe('SettingsPanel büyük final (set_grand_final)', () => {
  const withFinal = (over: Partial<NonNullable<HostState['session']>>): HostState => {
    const s = makeState('scoreboard')
    if (s.session !== null) Object.assign(s.session, { grand_final: true, scores_closed: false, ...over })
    return s
  }

  it('puanlar açıkken doğrudan değişir', () => {
    const r = runner()
    renderPanel(withFinal({}), r)
    fireEvent.click(screen.getByRole('switch', { name: /Büyük final/ }))
    expect(r.runAction).toHaveBeenCalledWith('sess-1', 'set_grand_final', 7, { enabled: false })
  })

  it('puanlar kapalıyken önce onay sorar', () => {
    const r = runner()
    renderPanel(withFinal({ scores_closed: true }), r)
    fireEvent.click(screen.getByRole('switch', { name: /Büyük final/ }))
    expect(r.runAction).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Puanlar açılsın mı?' })).getByRole('button', { name: 'Puanları aç' }))
    expect(r.runAction).toHaveBeenCalledWith('sess-1', 'set_grand_final', 7, { enabled: false })
  })

  it('puanlar açıldıktan sonra yeniden açılamaz', () => {
    renderPanel(withFinal({ grand_final: false, grand_final_locked: true }))
    expect(screen.getByRole('switch', { name: /Büyük final/ })).toBeDisabled()
    expect(screen.getByText('Puanlar açıldı; bu oyunda yeniden gizlenemez.')).toBeInTheDocument()
  })
})
