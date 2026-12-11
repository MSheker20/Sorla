import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { pickText } from './hostLogic'
import { panelCls } from './ui'

/** Ekrandaki (slide_shown) ya da "İleri"nin açacağı ara slayt: başlık ve görsel küçük resmi. */
export function SlidePreview({ state, locales }: { state: HostState; locales: readonly string[] }): JSX.Element | null {
  const { t } = useTranslation('host')
  const current = state.session?.status === 'slide_shown'
  const slide = current ? state.slide : state.next_slide
  if (slide === undefined) return null
  const title = pickText(slide.title, locales)
  return (
    <section data-testid="slide-preview" aria-label={t(current ? 'slide.current' : 'slide.next')} className={`${panelCls} flex items-center gap-4`}>
      {slide.image_url !== undefined && <img src={slide.image_url} alt="" className="h-16 w-28 shrink-0 rounded-1 object-cover" />}
      <div className="flex min-w-0 flex-col gap-1">
        <span className="font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted">{t(current ? 'slide.current' : 'slide.next')}</span>
        <span className="font-semibold break-words">{title !== '' ? title : t(slide.video !== undefined ? 'slide.video' : 'slide.image')}</span>
      </div>
    </section>
  )
}
