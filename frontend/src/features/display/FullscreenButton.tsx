import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { useFullscreen } from './useFullscreen'

/**
 * Tam ekran aç/kapat (DESIGN §5.1 üst şerit sağı). Sabit ad + `aria-pressed`; `F` tuşu aynı işi yapar.
 * Hedef boyutu: 44 px alt sınırı (WCAG 2.5.8/AAA), büyük ekranda 3.5 rem. Fullscreen API yoksa çizilmez.
 */
export function FullscreenButton(): JSX.Element | null {
  const { t } = useTranslation('display')
  const { supported, active, toggle } = useFullscreen()
  if (!supported) return null
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-keyshortcuts="F"
      aria-label={t('fullscreen.label')}
      title={t('fullscreen.hint')}
      onClick={toggle}
      className="flex size-[max(44px,3.5rem)] shrink-0 cursor-pointer items-center justify-center rounded-1 border-[length:var(--bw-2)] border-line bg-paper text-ink-muted hover:border-ink hover:text-ink aria-pressed:border-ink aria-pressed:text-ink focus-visible:outline-[length:var(--bw-2)] focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[55%]" focusable="false">
        <path
          d={active ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="butt"
        />
      </svg>
    </button>
  )
}
