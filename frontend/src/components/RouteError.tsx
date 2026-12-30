import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { isRouteErrorResponse, useRouteError } from 'react-router'

import { getSession, hasAdminAccess } from '@/api/session'
import { NoticeLink, NoticePage } from '@/components/NoticePage'
import { useFeedback } from '@/features/feedback/useFeedback'
import { btnPrimary } from '@/features/studio/ui'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Hatanın kısa metni. Adreslerdeki sorgu ve `#` parçası atılır: bilet ya da PIN taşıyabilirler. */
function describe(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : isRouteErrorResponse(error) ? `HTTP ${String(error.status)}` : ''
  return Array.from(text.replace(/[?#]\S*/g, '').replace(/\s+/g, ' ').trim()).slice(0, 300).join('')
}

/** Hatayı kim bildirebilir: stüdyoda hesap, host ekranında host oturumu (yoksa hesap). Yarışmacı ve yansıtma ekranında kimse. */
function reporter(path: string): 'admin' | 'host' | null {
  if (path.startsWith('/host/') && getSession('host') !== null) return 'host'
  return /^\/(studio|host)(\/|$)/.test(path) && hasAdminAccess() ? 'admin' : null
}

/** Rota düzeyi hata sınırı (CODING_RULES 7.2). */
export function RouteError(): JSX.Element {
  useScreenChrome('home', 'system')
  const error = useRouteError()
  const { t } = useTranslation(['errors', 'common'])
  const notFound = isRouteErrorResponse(error) && error.status === 404

  const title = notFound ? t('errors:not_found') : t('errors:unknown')
  usePageTitle()
  const auth = notFound ? null : reporter(window.location.pathname)
  const { openFeedback, popup } = useFeedback(auth ?? 'admin', { error: describe(error) })

  return (
    <NoticePage title={title}>
      <div className="flex flex-wrap gap-3">
        {auth !== null && (
          <button type="button" className={btnPrimary} onClick={openFeedback}>
            {t('common:feedback.report')}
          </button>
        )}
        <NoticeLink to="/">{t('common:actions.go_home')}</NoticeLink>
      </div>
      {popup}
    </NoticePage>
  )
}
