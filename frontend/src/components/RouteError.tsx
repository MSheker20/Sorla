import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { isRouteErrorResponse, useRouteError } from 'react-router'

import { NoticeLink, NoticePage } from '@/components/NoticePage'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Rota düzeyi hata sınırı (CODING_RULES 7.2). */
export function RouteError(): JSX.Element {
  useScreenChrome('home', 'system')
  const error = useRouteError()
  const { t } = useTranslation(['errors', 'common'])
  const notFound = isRouteErrorResponse(error) && error.status === 404

  const title = notFound ? t('errors:not_found') : t('errors:unknown')
  usePageTitle()

  return (
    <NoticePage title={title}>
      <NoticeLink to="/">{t('common:actions.go_home')}</NoticeLink>
    </NoticePage>
  )
}
