import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, ViewTransition, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'

import { Signature, Wordmark } from '@/components/Wordmark'
import { BetaBadge, VersionLine } from '@/components/ReleaseInfo'
import { ShortcutHelp } from '@/components/ShortcutHelp'

import { ContextMenuProvider } from './ContextMenu'
import { useContextMenu } from './menuContext'
import { getMe, studioKeys } from './studioApi'
import { ToastProvider } from './Toast'
import { btnSecondary } from './ui'
import { WhatsNew } from './WhatsNew'

const NAV_ITEM =
  'flex min-h-11 items-center rounded-2 border-(length:--bw-2) border-transparent px-3 text-sm font-bold text-ink hover:bg-paper-2 aria-[current=page]:border-ink aria-[current=page]:bg-ink aria-[current=page]:text-paper'

const NAV_LINKS = [
  ['quizzes', '/studio/quizzes'],
  ['competitions', '/studio/competitions'],
  ['themes', '/studio/themes'],
  ['media', '/studio/media'],
  ['account', '/studio/account'],
] as const

const NAV_KEYS: Record<string, string> = { KeyQ: '/studio/quizzes', KeyY: '/studio/competitions', KeyT: '/studio/themes', KeyH: '/studio/account' }
const NAV_SHORTCUT: Record<string, string> = { quizzes: 'Alt+Q', competitions: 'Alt+Y', themes: 'Alt+T', account: 'Alt+H' }

/** Kabuk (DESIGN §5.4): sol kenar menüsü (dar ekranda üstte, yapışkan) + ortalanmış içerik. */
export function StudioShell(props: { onLogout: () => void }): JSX.Element {
  return (
    <ToastProvider>
      <ContextMenuProvider>
        <Shell {...props} />
      </ContextMenuProvider>
    </ToastProvider>
  )
}

function Shell({ onLogout }: { onLogout: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const openMenu = useContextMenu()
  // Alt+Q / Alt+T / Alt+H: Quizler / Temalar / Hesap (DESIGN §5.5); alan odaktayken de çalışır.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return
      const to = NAV_KEYS[e.code]
      if (to === undefined) return
      e.preventDefault()
      void navigate(to)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [navigate])
  // Oturum kapanınca (kabuk sökülünce) stüdyo verisi önbellekte kalmaz.
  useEffect(
    () => () => {
      queryClient.removeQueries({ queryKey: ['studio'] })
    },
    [queryClient],
  )
  const me = useQuery({ queryKey: studioKeys.me(), queryFn: ({ signal }) => getMe(signal), retry: false, staleTime: 5 * 60_000 })

  return (
    <>
      <ShortcutHelp context="studio" />
      <WhatsNew />
      <div
        className="min-h-dvh bg-paper text-ink lg:flex"
        onContextMenu={(e) => {
          // Bağlantı ve görselde tarayıcının menüsü daha işe yarar (yeni sekmede aç, kaydet).
          if (e.target instanceof Element && e.target.closest('a, img, button') !== null) return
          openMenu(e, t('menu.label'), [
            { label: t('quizzes.create'), onSelect: () => void navigate('/studio/quizzes/new') },
            { label: t('competitions.create'), onSelect: () => void navigate('/studio/competitions/new') },
            {
              label: t('menu.shortcuts'),
              onSelect: () => {
                document.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }))
              },
            },
          ])
        }}
      >
        <a
          href="#studio-main"
          className="sr-only z-(--z-overlay) rounded-2 bg-ink px-3 py-2 text-sm font-semibold text-paper focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
        >
          {t('skip_to_main')}
        </a>
        <aside className="z-(--z-sticky) flex shrink-0 flex-col gap-3 border-b-2 border-ink bg-paper-2 p-3 lg:sticky lg:top-0 lg:h-dvh lg:w-60 lg:gap-5 lg:overflow-y-auto lg:border-r-2 lg:border-b-0 lg:p-4 print:hidden">
          <p className="flex items-center gap-2">
            <Wordmark className="text-2xl" />
            <span className="font-mono text-sm font-bold whitespace-nowrap">{t('section_name')}</span>
            <BetaBadge />
          </p>
          <nav aria-label={t('nav.label')} className="flex flex-wrap gap-1 lg:flex-1 lg:flex-col">
            {NAV_LINKS.map(([key, to]) => (
              <NavLink key={key} to={to} className={NAV_ITEM} {...(NAV_SHORTCUT[key] !== undefined ? { 'aria-keyshortcuts': NAV_SHORTCUT[key] } : {})}>
                {t(`nav.${key}`)}
              </NavLink>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-3 lg:flex-col lg:items-stretch">
            {me.data && (
              <p className="min-w-0 truncate text-sm text-ink-muted" aria-label={t('topbar.signed_in_as')}>
                {me.data.name !== '' ? me.data.name : me.data.email}
              </p>
            )}
            <button type="button" className={btnSecondary} onClick={onLogout}>
              {t('topbar.logout')}
            </button>
            <Signature className="hidden text-xs lg:inline" withSource />
            <VersionLine className="hidden text-xs lg:inline" />
            <p className="hidden text-xs text-ink-muted lg:block">
              <kbd className="rounded-1 border-(length:--bw-2) border-ink px-1 font-mono">?</kbd> {t('nav.shortcuts_hint')}
            </p>
          </div>
        </aside>
        <main id="studio-main" tabIndex={-1} className="min-w-0 flex-1 p-5 focus:outline-none lg:p-8">
          <div className="mx-auto w-full max-w-7xl">
            {/* Menü yerinde kalır, yalnız içerik geçiş yapar. */}
            <ViewTransition key={pathname} default="none" enter="page" exit="page">
              <Outlet />
            </ViewTransition>
            <footer className="mt-10 lg:hidden">
              <Signature className="text-xs" withSource />
              <VersionLine className="block text-xs" />
            </footer>
          </div>
        </main>
      </div>
    </>
  )
}
