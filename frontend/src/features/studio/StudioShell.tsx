import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, Outlet } from 'react-router'

import { LanguageSwitch } from '@/components/LanguageSwitch'

import { getMe, studioKeys } from './studioApi'
import { ToastProvider } from './Toast'
import { btnSecondary } from './ui'

const NAV_ITEM =
  'flex min-h-10 items-center rounded-1 border-(length:--bw-1) border-transparent px-3 text-sm font-semibold text-ink hover:bg-paper-2 aria-[current=page]:border-ink aria-[current=page]:bg-paper-2'

/** Masaüstü öncelikli kabuk (DESIGN §5.4): üst çubuk, sol gezinme, orta içerik. */
export function StudioShell({ onLogout }: { onLogout: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const queryClient = useQueryClient()
  // Oturum kapanınca (kabuk sökülünce) stüdyo verisi önbellekte kalmaz.
  useEffect(
    () => () => {
      queryClient.removeQueries({ queryKey: ['studio'] })
    },
    [queryClient],
  )
  const me = useQuery({ queryKey: studioKeys.me(), queryFn: ({ signal }) => getMe(signal), retry: false, staleTime: 5 * 60_000 })

  return (
    <ToastProvider>
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <a
        href="#studio-main"
        className="sr-only z-(--z-overlay) rounded-1 bg-ink px-3 py-2 text-sm font-semibold text-paper focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        {t('skip_to_main')}
      </a>
      <header className="sticky top-0 z-(--z-sticky) flex flex-wrap items-center gap-4 border-b-(length:--bw-1) border-line bg-paper px-5 py-2">
        <p className="font-mono text-md font-bold">{t('app_name')}</p>
        <div className="ml-auto flex flex-wrap items-center gap-4">
          {me.data && (
            <p className="text-sm text-ink-muted" aria-label={t('topbar.signed_in_as')}>
              {me.data.name !== '' ? me.data.name : me.data.email}
            </p>
          )}
          <LanguageSwitch />
          <button type="button" className={btnSecondary} onClick={onLogout}>
            {t('topbar.logout')}
          </button>
        </div>
      </header>
      <div className="flex flex-1 flex-col lg:flex-row">
        <nav
          aria-label={t('nav.label')}
          className="flex shrink-0 gap-1 border-b-(length:--bw-1) border-line p-3 lg:w-60 lg:flex-col lg:border-r-(length:--bw-1) lg:border-b-0"
        >
          <NavLink to="/studio/competitions" className={NAV_ITEM}>
            {t('nav.competitions')}
          </NavLink>
          <NavLink to="/studio/themes" className={NAV_ITEM}>
            {t('nav.themes')}
          </NavLink>
          <NavLink to="/studio/media" className={NAV_ITEM}>
            {t('nav.media')}
          </NavLink>
          <NavLink to="/studio/admins" className={NAV_ITEM}>
            {t('nav.admins')}
          </NavLink>
          <NavLink to="/studio/account" className={NAV_ITEM}>
            {t('nav.account')}
          </NavLink>
        </nav>
        <main id="studio-main" tabIndex={-1} className="min-w-0 flex-1 p-5 focus:outline-none lg:p-6">
          <div className="mx-auto w-full max-w-5xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
    </ToastProvider>
  )
}
