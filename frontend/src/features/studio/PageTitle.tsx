import type { JSX, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { LogoMark } from '@/components/Wordmark'

/** Menü sayfalarının başlığı; telefonda yan menü olmadığından marka işareti (anasayfaya gider) burada durur. */
export function PageTitle({ children }: { children: ReactNode }): JSX.Element {
  const { t } = useTranslation('studio')
  return (
    <div className="flex items-center gap-2.5">
      <Link to="/studio" className="shrink-0 rounded-pill md:hidden">
        <LogoMark className="h-11 w-12" />
        <span className="sr-only">{t('home.title')}</span>
      </Link>
      <h1 className="text-2xl font-extrabold max-sm:text-xl">{children}</h1>
    </div>
  )
}
