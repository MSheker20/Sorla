import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { canSetVideoPlaying } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnPrimary, btnSecondary } from './ui'

/** Sorunun sesini (soru, sonra şıklar) display'de çalar/durdurur (`set_audio_playing`); host ses indirmez (S25). */
export function AudioControl({ state, runner, connected }: { state: HostState; runner: HostRunner; connected: boolean }): JSX.Element | null {
  const { t } = useTranslation('host')
  const session = state.session
  const audio = state.question?.audio
  if (session === null || audio === undefined || session.status === 'slide_shown' || !canSetVideoPlaying(session.status)) return null
  const playing = audio.playing
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="audio-control">
      <button
        type="button"
        className={playing ? btnSecondary : btnPrimary}
        aria-pressed={playing}
        disabled={!connected || runner.pending !== null}
        onClick={() => {
          void runner.runAction(session.id, 'set_audio_playing', session.version, { playing: !playing })
        }}
      >
        <span aria-hidden="true">{playing ? '❚❚' : '▶'}</span> {playing ? t('audio.pause') : t('audio.play')}
      </button>
      <span className="text-sm text-ink-muted">{playing ? t('audio.playing') : t('audio.paused')}</span>
    </div>
  )
}
