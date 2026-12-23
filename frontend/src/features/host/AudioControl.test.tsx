import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { HostState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { makeQuestion, makeState } from './hostFixtures'
import type { HostRunner } from './useHostRunner'
import { AudioControl } from './AudioControl'

function setup(state: HostState): HostRunner {
  const runner: HostRunner = { pending: null, notice: null, dismiss: vi.fn(), run: vi.fn(), runAction: vi.fn().mockResolvedValue(true) }
  render(
    <I18nextProvider i18n={createI18n()}>
      <AudioControl state={state} runner={runner} connected />
    </I18nextProvider>,
  )
  return runner
}

const audio = { playing: false }

beforeEach(() => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
})

describe('AudioControl (set_audio_playing)', () => {
  it('sesli soruda çal düğmesi set_audio_playing gönderir', async () => {
    const state = makeState('answering', { question: makeQuestion({ audio }) })
    const runner = setup(state)
    await userEvent.click(screen.getByRole('button', { name: /Sesi çal/ }))
    expect(runner.runAction).toHaveBeenCalledWith(state.session?.id, 'set_audio_playing', state.session?.version, { playing: true })
  })

  it('çalarken durdur gösterir', () => {
    setup(makeState('revealed', { question: makeQuestion({ audio: { playing: true } }) }))
    expect(screen.getByRole('button', { name: /Sesi durdur/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('sessiz soruda görünmez', () => {
    setup(makeState('answering', { question: makeQuestion() }))
    expect(screen.queryByTestId('audio-control')).toBeNull()
  })

  it('skorbordda görünmez', () => {
    setup(makeState('scoreboard', { question: makeQuestion({ audio }) }))
    expect(screen.queryByTestId('audio-control')).toBeNull()
  })
})
