import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { availableControls, displayScreenOf, screenAfter } from './hostLogic'

/** "Display şu an: <ekran>" ve birincil eylemle geçilecek ekran (DESIGN §5.2). */
export function DisplayNow({ state }: { state: HostState }): JSX.Element | null {
  const { t } = useTranslation('host')
  const status = state.session?.status
  if (status === undefined) return null
  const now = displayScreenOf(status)
  if (now === null) return null
  const primary = availableControls(state).find((c) => c.primary)
  const next = primary === undefined ? null : screenAfter(primary.id)
  return (
    <p data-testid="display-now" className="flex flex-wrap items-center gap-x-4 text-sm text-ink-muted">
      <span>
        {t('display_now.label')}: <strong className="text-ink">{t(`display_now.screen.${now}`)}</strong>
      </span>
      {next !== null && next !== now && (
        <span>
          {t('display_now.next')}: {t(`display_now.screen.${next}`)}
        </span>
      )}
    </p>
  )
}
