import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, ViewTransition, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'

import { Icon, type IconName } from '@/components/Icon'
import { LogoMark, Wordmark } from '@/components/Wordmark'
import { BetaBadge } from '@/components/ReleaseInfo'
import { ShortcutHelp } from '@/components/ShortcutHelp'
import { useFeedback } from '@/features/feedback/useFeedback'
import { optionTypes } from '@/lib/keyboard'

import { AccountMenu } from './AccountMenu'
import { ContextMenuProvider } from './ContextMenu'
import { guideSeenKey } from './guideSteps'
import type { ShellActions } from './joinContext'
import { setMenuCollapsed, useMenuCollapsed } from './look'
import { useContextMenu } from './menuContext'
import { NotificationBell } from './NotificationBell'
import { StudioGuide } from './StudioGuide'
import { ToastProvider } from './Toast'
import { useMe } from './useMe'
import { WhatsNew } from './WhatsNew'

const JoinGameDialog = lazy(() => import('./JoinGameDialog'))

const NAV_LINKS: readonly (readonly ['quizzes' | 'competitions' | 'explore' | 'themes' | 'media', string, IconName])[] = [
  ['quizzes', '/studio/quizzes', 'list-check'],
  ['competitions', '/studio/competitions', 'trophy'],
  ['explore', '/studio/explore', 'compass'],
  ['themes', '/studio/themes', 'palette'],
  ['media', '/studio/media', 'photo'],
]

/** Soru editörü geniş alan ister: menü orada küçük başlar, telefonda yerini alt araç çubuğuna bırakır. */
const EDITOR = /^\/studio\/quizzes\/(?!new$)[^/]+$/

const NAV_KEYS: Record<string, string> = { KeyQ: '/studio/quizzes', KeyY: '/studio/competitions', KeyT: '/studio/themes', KeyH: '/studio/account' }
const NAV_SHORTCUT: Record<string, string> = { quizzes: 'Alt+Q', competitions: 'Alt+Y', themes: 'Alt+T', account: 'Alt+H' }

/** Kabuk (DESIGN §5.4): küçülebilen sol menü (telefonda altta sekme çubuğu) + ortalanmış içerik. */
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
  const inEditor = EDITOR.test(pathname)
  const small = useMenuCollapsed() ?? inEditor
  const [joining, setJoining] = useState(false)
  const openJoin = useCallback(() => {
    setJoining(true)
  }, [])
  const { openFeedback, popup: feedback } = useFeedback('admin')
  const actions = useMemo<ShellActions>(() => ({ openJoin, openFeedback }), [openJoin, openFeedback])
  // Alt+Q / Alt+Y / Alt+T / Alt+H: Quizler / Yarışmalar / Temalar / Hesap, Alt+K: Oyuna katıl (DESIGN §5.5); alan odaktayken de çalışır (Mac'te yazı alanı hariç).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || optionTypes(e)) return
      if (e.code === 'KeyK') {
        e.preventDefault()
        // Açık bir pencerenin üstüne ikincisi açılmaz; geri bildirim penceresi kipli değildir, engellemez.
        if (document.querySelector('[role="dialog"]:not([data-feedback]), [role="alertdialog"]') === null) openJoin()
        return
      }
      const to = NAV_KEYS[e.code]
      if (to === undefined) return
      e.preventDefault()
      void navigate(to)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [navigate, openJoin])
  // Oturum kapanınca (kabuk sökülünce) stüdyo verisi önbellekte kalmaz.
  useEffect(
    () => () => {
      queryClient.removeQueries({ queryKey: ['studio'] })
    },
    [queryClient],
  )
  const me = useMe()
  const userId = me.data?.id
  // `auto`: hesap rehberi görmediyse kendiliğinden açılır; otomasyon tarayıcısında (Playwright) açılmaz.
  const [guide, setGuide] = useState<'auto' | 'open' | 'closed'>('auto')
  const guideOpen = guide === 'open' || (guide === 'auto' && userId !== undefined && !navigator.webdriver && localStorage.getItem(guideSeenKey(userId)) === null)

  const label = small ? 'max-md:text-[0.6875rem] md:sr-only' : 'max-md:text-[0.6875rem]'
  const item = `flex items-center rounded-pill font-semibold max-md:min-w-0 max-md:flex-1 max-md:flex-col max-md:justify-center max-md:gap-0.5 max-md:rounded-1 md:min-h-11.5 md:shrink-0 md:gap-3 hover:bg-hover aria-[current=page]:nav-fade aria-[current=page]:[&>span]:text-fade ${small ? 'md:justify-center' : 'md:px-3.5'}`

  return (
    <>
      <ShortcutHelp context="studio" />
      <WhatsNew>
        {guideOpen && (
          <StudioGuide
            onClose={() => {
              if (userId !== undefined) localStorage.setItem(guideSeenKey(userId), '1')
              setGuide('closed')
            }}
          />
        )}
      </WhatsNew>
      {feedback}
      {joining && (
        <Suspense fallback={null}>
          <JoinGameDialog
            onClose={() => {
              setJoining(false)
            }}
          />
        </Suspense>
      )}
      <div
        // `--side`: menünün kapladığı genişlik; editörün alt araç çubuğu buna göre ortalanır.
        className={`min-h-dvh bg-paper text-ink [--side:0px] print:min-h-0 md:flex ${small ? 'md:[--side:4.5rem]' : 'md:[--side:14.25rem]'}`}
        onContextMenu={(e) => {
          // Bağlantı ve görselde tarayıcının menüsü daha işe yarar (yeni sekmede aç, kaydet).
          if (e.target instanceof Element && e.target.closest('a, img, button') !== null) return
          openMenu(e, t('menu.label'), [
            { icon: 'plus', tone: 'main', label: t('quizzes.create'), onSelect: () => void navigate('/studio/quizzes/new') },
            { icon: 'trophy', label: t('competitions.create'), onSelect: () => void navigate('/studio/competitions/new') },
            { icon: 'door-enter', label: t('join.title'), onSelect: openJoin },
            {
              icon: 'keyboard',
              group: true,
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
        <aside
          className={`z-(--z-sticky) flex shrink-0 bg-paper max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:h-[calc(--spacing(16)+var(--safe-b))] max-md:gap-1 max-md:border-t-(length:--bw-2) max-md:p-1 max-md:pb-[calc(--spacing(1)+var(--safe-b))] md:sticky md:top-0 md:h-dvh md:flex-col md:gap-1 md:overflow-y-auto md:border-r-(length:--bw-2) md:p-3 md:transition-[width] md:duration-(--dur-fast) border-edge print:hidden ${small ? 'md:w-18' : 'md:w-57'} ${inEditor ? 'max-md:hidden' : ''}`}
        >
          <div className={`mb-3 flex h-14 shrink-0 items-center gap-3 max-md:hidden ${small ? 'justify-center' : 'px-1'}`}>
            <Link to="/studio" title={t('home.title')} className="shrink-0 rounded-pill">
              {small ? <LogoMark className="h-11 w-12" /> : <Wordmark className="text-[2.5rem]" />}
              <span className="sr-only">{t('home.title')}</span>
            </Link>
            {!small && (
              <span className="flex flex-col items-start gap-1 text-sm leading-none text-ink-muted">
                {t('section_name')}
                <BetaBadge />
              </span>
            )}
          </div>
          <nav aria-label={t('nav.label')} className="contents">
            {NAV_LINKS.filter(([key]) => key !== 'explore' || me.data?.capabilities?.explore !== false).map(([key, to, icon]) => (
              <NavLink
                key={key}
                to={to}
                className={item}
                title={small ? t(`nav.${key}`) : undefined}
                {...(NAV_SHORTCUT[key] !== undefined ? { 'aria-keyshortcuts': NAV_SHORTCUT[key] } : {})}
              >
                <Icon name={icon} className="size-5.5" />
                <span className={label}>{t(`nav.${key}`)}</span>
              </NavLink>
            ))}
            {/* Telefonda sekme çubuğu dolu; orada yardım hesap panelindedir. */}
            <NavLink to="/studio/help" className={`${item} max-md:hidden`} title={small ? t('nav.help') : undefined}>
              <Icon name="book" className="size-5.5" />
              <span className={label}>{t('nav.help')}</span>
            </NavLink>
            <button type="button" className={`${item} max-md:hidden`} title={small ? t('nav.feedback') : undefined} onClick={openFeedback}>
              <Icon name="message" className="size-5.5" />
              <span className={label}>{t('nav.feedback')}</span>
            </button>
          </nav>
          <span className="flex-1 max-md:hidden" />
          {/* Telefonda anasayfada ve hesap panelindedir. */}
          <button
            type="button"
            className={`${item} mb-1.5 border-(length:--bw-2) border-(color:--c-nav-edge) max-md:hidden`}
            title={small ? t('join.title') : undefined}
            aria-keyshortcuts="Alt+K"
            onClick={openJoin}
          >
            <Icon name="door-enter" className="size-5.5" />
            <span className={label}>{t('join.title')}</span>
          </button>
          <button
            type="button"
            className={`${item} max-md:hidden`}
            aria-expanded={!small}
            title={small ? t('nav.expand') : undefined}
            onClick={() => {
              setMenuCollapsed(!small)
            }}
          >
            <Icon name={small ? 'layout-sidebar-left-expand' : 'layout-sidebar-left-collapse'} className="size-5.5" />
            <span className={label}>{small ? t('nav.expand') : t('nav.collapse')}</span>
          </button>
          <NotificationBell className={`${item} max-md:hidden`} labelClassName={label} />
          <AccountMenu name={me.data === undefined ? '' : me.data.name !== '' ? me.data.name : me.data.email} staff={me.data?.is_platform_owner === true || me.data?.duty === 'moderator'} className={item} labelClassName={label} onJoin={openJoin} onFeedback={openFeedback} onGuide={() => { setGuide('open') }} onLogout={onLogout} />
        </aside>
        <main id="studio-main" tabIndex={-1} className="min-w-0 flex-1 p-5 focus:outline-none max-md:pb-[calc(--spacing(28)+var(--safe-b))] lg:p-8 print:p-0">
          <div className="mx-auto w-full max-w-375">
            {/* Menü yerinde kalır, yalnız içerik geçiş yapar. */}
            <ViewTransition key={pathname} default="none" enter="page" exit="page">
              <Outlet context={actions} />
            </ViewTransition>
          </div>
        </main>
      </div>
    </>
  )
}
