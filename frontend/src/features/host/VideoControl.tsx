import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { canSetVideoPlaying } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnPrimary, btnSecondary } from './ui'

/** Soru ya da ara slayt videosunu display'de oynatır/durdurur (`set_video_playing`); video yalnız display'de oynar. */
export function VideoControl({ state, runner, connected }: { state: HostState; runner: HostRunner; connected: boolean }): JSX.Element | null {
  const { t } = useTranslation('host')
  const session = state.session
  const video = session?.status === 'slide_shown' ? state.slide?.video : state.question?.video
  if (session === null || video === undefined || !canSetVideoPlaying(session.status)) return null
  const playing = video.playing
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="video-control">
      <button
        type="button"
        className={playing ? btnSecondary : btnPrimary}
        aria-pressed={playing}
        disabled={!connected || runner.pending !== null}
        onClick={() => {
          void runner.runAction(session.id, 'set_video_playing', session.version, { playing: !playing })
        }}
      >
        <span aria-hidden="true">{playing ? '❚❚' : '▶'}</span> {playing ? t('video.pause') : t('video.play')}
      </button>
      <span className="text-sm text-ink-muted">{playing ? t('video.playing') : t('video.paused')}</span>
    </div>
  )
}
