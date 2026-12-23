import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { isRouteErrorResponse, Link, useRouteError } from 'react-router'

import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Rota düzeyi hata sınırı (CODING_RULES 7.2). */
export function RouteError(): JSX.Element {
  useScreenChrome('home', 'system')
  const error = useRouteError()
  const { t } = useTranslation(['errors', 'common'])
  const notFound = isRouteErrorResponse(error) && error.status === 404

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-paper p-5 text-ink">
      <h1 className="text-2xl font-extrabold">
        {notFound ? t('errors:not_found') : t('errors:unknown')}
      </h1>
      <Link to="/" className="font-bold text-accent underline underline-offset-4">
        {t('common:actions.go_home')}
      </Link>
    </main>
  )
}
