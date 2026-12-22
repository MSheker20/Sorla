import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { BETA, CURRENT, releaseName } from '@/lib/changelog'

/** Wordmark yanındaki küçük "Beta" rozeti; BETA false ise hiçbir şey çizmez. */
export function BetaBadge({ className = '' }: { className?: string }): JSX.Element | null {
  const { t } = useTranslation()
  if (!BETA) return null
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border-(length:--bw-2) border-edge bg-paper px-2 font-mono text-xs leading-5 font-bold tracking-wide text-ink uppercase ${className}`}
    >
      {t('release.beta')}
    </span>
  )
}

/** Sürüm satırı: sürüm adı · Beta · Yenilikler bağlantısı. */
export function VersionLine({ className = '' }: { className?: string }): JSX.Element {
  const { t } = useTranslation()
  return (
    <span className={`font-mono text-ink-muted ${className}`}>
      {releaseName(CURRENT)}
      {BETA && ` · ${t('release.beta')}`}
      {' · '}
      <Link to="/changelog" className="underline underline-offset-2 hover:text-ink">
        {t('release.whats_new')}
      </Link>
    </span>
  )
}
