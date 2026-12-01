import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { CompetitionStatus } from '@/api/types'

import { studioText } from './errorText'

const TONE: Record<CompetitionStatus, string> = {
  draft: 'border-line text-ink-muted',
  ready: 'border-ok text-ok',
  live: 'border-accent text-accent',
  finished: 'border-ink text-ink',
  archived: 'border-line text-ink-muted',
}

/** Durum yalnız renkle değil metinle de verilir (CODING_RULES 7.7). */
export function StatusBadge({ status }: { status: CompetitionStatus }): JSX.Element {
  const { i18n } = useTranslation('studio')
  return (
    <span className={`inline-flex items-center rounded-1 border-(length:--bw-1) px-2 text-xs font-bold uppercase ${TONE[status]}`}>
      {studioText(i18n, `status.${status}`)}
    </span>
  )
}
