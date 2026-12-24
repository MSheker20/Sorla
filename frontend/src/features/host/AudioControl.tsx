import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { canSetVideoPlaying, optionsHidden } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnPrimary, btnSecondary } from './ui'

/**
 * Sorunun sesini display'de çalar/durdurur (`set_audio_playing`); host ses indirmez (S25). Şıklarda da ses varsa her
 * sesin kendi düğmesi olur, "Hepsi" soruyu ve şıkları sırayla çalar.
 */
export function AudioControl({ state, runner, connected }: { state: HostState; runner: HostRunner; connected: boolean }): JSX.Element | null {
  const { t } = useTranslation('host')
  const session = state.session
  const question = state.question
  const audio = question?.audio
  if (session === null || question === undefined || audio === undefined || session.status === 'slide_shown' || !canSetVideoPlaying(session.status)) return null
  const hidden = optionsHidden(state)
  // Numaralar sunucunun `track` değeridir: yok = hepsi, 0 = soru, 1-6 = şık.
  const options = question.options.flatMap((o, i) => (o.has_audio === true ? [{ track: i + 1, label: o.label, name: t('audio.option', { letter: o.label }), off: hidden }] : []))
  const all = { track: undefined, label: t('audio.all'), name: t('audio.all_name'), off: false }
  const own = { track: 0, label: t('audio.question'), name: t('audio.question_name'), off: false }
  const buttons: { track: number | undefined; label: string; name: string; off: boolean }[] =
    options.length === 0
      ? [{ track: audio.track, label: '', name: '', off: false }]
      : [...(options.length + (question.has_audio === true ? 1 : 0) > 1 ? [all] : []), ...(question.has_audio === true ? [own] : []), ...options]

  return (
    <div role="group" aria-label={t('audio.label')} className="flex flex-wrap items-center gap-3" data-testid="audio-control">
      {buttons.map((b) => {
        // Tek ses varsa seçim önemsizdir: kendiliğinden başlayan ses (`track` yok) de onundur.
        const playing = audio.playing && (buttons.length === 1 || audio.track === b.track)
        const strong = buttons.length === 1 ? !playing : playing
        const action = t(playing ? 'audio.pause' : 'audio.play')
        return (
          <button
            key={String(b.track)}
            type="button"
            className={strong ? btnPrimary : btnSecondary}
            aria-pressed={playing}
            aria-label={b.name === '' ? undefined : `${b.label}: ${action}, ${b.name}`}
            disabled={!connected || runner.pending !== null || b.off}
            onClick={() => {
              void runner.runAction(session.id, 'set_audio_playing', session.version, playing ? { playing: false } : { playing: true, track: b.track })
            }}
          >
            <span aria-hidden="true">{playing ? '❚❚' : '▶'}</span> {b.label === '' ? action : b.label}
          </button>
        )
      })}
      <span className="text-sm text-ink-muted">{audio.playing ? t('audio.playing') : t('audio.paused')}</span>
    </div>
  )
}
