import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState, Zoom } from '@/api/types'

import { canSetZoom } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnPrimary, btnSecondary } from './ui'

/** Display'de soruyu ya da medyayı tam ekran büyütür (`set_zoom`); aynı düğme büyütmeyi kapatır. */
export function ZoomControl({ state, runner, connected }: { state: HostState; runner: HostRunner; connected: boolean }): JSX.Element | null {
  const { t } = useTranslation('host')
  const session = state.session
  if (session === null || !canSetZoom(session.status)) return null
  // Ara slaytta yalnız medya büyütülür; soruda metin her zaman, medya varsa medya da.
  const onSlide = session.status === 'slide_shown'
  const item = onSlide ? state.slide : state.question
  if (item === undefined) return null
  const zoom = session.zoom ?? 'none'
  const hasMedia = (item.image_url !== undefined && item.image_url !== '') || item.video !== undefined
  const modes: Exclude<Zoom, 'none'>[] = onSlide ? (hasMedia ? ['media'] : []) : hasMedia ? ['text', 'media'] : ['text']
  if (modes.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="zoom-control" role="group" aria-label={t('zoom.label')}>
      {modes.map((mode) => {
        const on = zoom === mode
        return (
          <button
            key={mode}
            type="button"
            className={on ? btnPrimary : btnSecondary}
            aria-pressed={on}
            disabled={!connected || runner.pending !== null}
            onClick={() => {
              void runner.runAction(session.id, 'set_zoom', session.version, { zoom: on ? 'none' : mode })
            }}
          >
            {t(`zoom.${mode}`)}
          </button>
        )
      })}
      {zoom !== 'none' && <span className="text-sm text-ink-muted">{t('zoom.on')}</span>}
    </div>
  )
}
