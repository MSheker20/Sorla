import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostSlide } from '@/api/types'

import { pickText } from './hostLogic'

interface SlidePreviewProps {
  slide: HostSlide | undefined
  /** Ekrandaki slayt mı (slide_shown), yoksa birincil düğmenin açacağı sıradaki mi. */
  current?: boolean
  locales: readonly string[]
}

/** Ara slayt: başlık ve görsel küçük resmi. */
export function SlidePreview({ slide, current = false, locales }: SlidePreviewProps): JSX.Element | null {
  const { t } = useTranslation('host')
  if (slide === undefined) return null
  const title = pickText(slide.title, locales)
  return (
    <section data-testid="slide-preview" aria-label={t(current ? 'slide.current' : 'slide.next')} className="flex items-center gap-4">
      {slide.image_url !== undefined && <img src={slide.image_url} alt="" className="h-16 w-28 shrink-0 rounded-1 object-cover" />}
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-sm text-ink-muted">{t(current ? 'slide.current' : 'slide.next')}</span>
        <span className="text-lg font-bold break-words">{title !== '' ? title : t(slide.video !== undefined ? 'slide.video' : 'slide.image')}</span>
      </div>
    </section>
  )
}
