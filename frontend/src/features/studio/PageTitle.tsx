import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { LogoMark } from '@/components/Wordmark'
import { usePageTitle } from '@/hooks/usePageTitle'

import { NotificationBell } from './NotificationBell'
import { btnIcon } from './ui'

/** Menü sayfalarının başlığı; telefonda yan menü olmadığından marka işareti (anasayfaya gider) ve zil burada durur. */
export function PageTitle({ children }: { children: string }): JSX.Element {
  const { t } = useTranslation('studio')
  usePageTitle(children)
  return (
    <div className="flex items-center gap-2.5 max-md:w-full">
      <Link to="/studio" className="shrink-0 rounded-pill md:hidden">
        <LogoMark className="h-11 w-12" />
        <span className="sr-only">{t('home.title')}</span>
      </Link>
      <h1 className="text-2xl font-extrabold max-sm:text-xl max-md:flex-1">{children}</h1>
      <NotificationBell className={`${btnIcon} md:hidden`} />
    </div>
  )
}
