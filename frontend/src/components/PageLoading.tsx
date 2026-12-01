import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

/** Lazy rota yüklenirken gösterilir. */
export function PageLoading(): JSX.Element {
  const { t } = useTranslation()
  return (
    <div role="status" className="flex min-h-dvh items-center justify-center bg-paper text-ink-muted">
      {t('status.loading')}
    </div>
  )
}
