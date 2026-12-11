import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { HostState } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { makeQuestion, makeState } from './hostFixtures'
import type { HostRunner } from './useHostRunner'
import { VideoControl } from './VideoControl'

function setup(state: HostState): HostRunner {
  const runner: HostRunner = { pending: null, notice: null, dismiss: vi.fn(), run: vi.fn(), runAction: vi.fn().mockResolvedValue(true) }
  render(
    <I18nextProvider i18n={createI18n()}>
      <VideoControl state={state} runner={runner} connected />
    </I18nextProvider>,
  )
  return runner
}

const video = { id: 'dQw4w9WgXcQ', autoplay: false, playing: false }

beforeEach(() => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
})

describe('VideoControl (set_video_playing)', () => {
  it('videolu soruda oynat düğmesi set_video_playing gönderir', async () => {
    const state = makeState('answering', { question: makeQuestion({ video }) })
    const runner = setup(state)
    await userEvent.click(screen.getByRole('button', { name: /Videoyu oynat/ }))
    expect(runner.runAction).toHaveBeenCalledWith(state.session?.id, 'set_video_playing', state.session?.version, { playing: true })
  })

  it('oynarken durdur gösterir', () => {
    setup(makeState('revealed', { question: makeQuestion({ video: { ...video, playing: true } }) }))
    expect(screen.getByRole('button', { name: /Videoyu durdur/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('videosuz soruda görünmez', () => {
    setup(makeState('answering', { question: makeQuestion() }))
    expect(screen.queryByTestId('video-control')).toBeNull()
  })

  it('skorbordda görünmez', () => {
    setup(makeState('scoreboard', { question: makeQuestion({ video }) }))
    expect(screen.queryByTestId('video-control')).toBeNull()
  })
})
