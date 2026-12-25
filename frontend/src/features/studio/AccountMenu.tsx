import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'

import { Icon, type IconName } from '@/components/Icon'
import { Signature } from '@/components/Wordmark'
import { CURRENT, releaseName } from '@/lib/changelog'

import { LOOKS, setLook, useLook } from './look'

const ROW = 'flex min-h-11 w-full items-center gap-3 rounded-1 px-3 text-left text-sm font-semibold hover:bg-hover'

/** Menünün altındaki hesap düğmesi ve paneli: görünüm, hesap, yönetim (yalnız site sahibi), rehber, kısayollar, yenilikler, çıkış. */
export function AccountMenu({ name, owner, className, labelClassName, onGuide, onLogout }: { name: string; owner: boolean; className: string; labelClassName: string; onGuide: () => void; onLogout: () => void }): JSX.Element {
  const { t } = useTranslation(['studio', 'common'])
  const look = useLook()
  const { pathname } = useLocation()
  const [openAt, setOpenAt] = useState<string | null>(null)
  // Panel açıldığı sayfaya bağlıdır: bağlantıyla başka sayfaya geçince kendiliğinden kapanır.
  const open = openAt === pathname
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return undefined
    const outside = (e: Event): void => {
      if (!(e.target instanceof Node) || box.current?.contains(e.target) !== true) setOpenAt(null)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      setOpenAt(null)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const row = (icon: IconName, text: string): JSX.Element => (
    <>
      <Icon name={icon} />
      {text}
    </>
  )
  return (
    <div ref={box} className="contents">
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-expanded={open}
        aria-current={/^\/studio\/(account|admin)/.test(pathname) ? 'page' : undefined}
        title={name}
        onClick={() => {
          setOpenAt(open ? null : pathname)
        }}
      >
        <Icon name="user-circle" className="size-5.5" />
        <span className={labelClassName}>{t('nav.account')}</span>
      </button>
      {open && (
        <div
          role="group"
          aria-label={t('nav.account')}
          className="fixed right-2 bottom-18 z-(--z-overlay) flex w-80 flex-col rounded-2 border-(length:--bw-2) border-edge bg-paper p-1 shadow-(--shadow-stamp) md:right-auto md:bottom-17 md:left-3"
        >
          <p className="truncate px-3 pt-2 text-sm text-ink-muted" aria-label={t('topbar.signed_in_as')}>
            {name}
          </p>
          <div role="group" aria-label={t('look.label')} className="m-2 flex gap-1 rounded-pill bg-paper-2 p-1">
            {LOOKS.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={look === v}
                className="min-h-10 flex-1 rounded-pill px-3 text-sm whitespace-nowrap font-semibold hover:bg-hover aria-pressed:bg-paper aria-pressed:shadow-[0_0_0_1px_var(--c-line)]"
                onClick={() => {
                  setLook(v)
                }}
              >
                {t(`look.${v}`)}
              </button>
            ))}
          </div>
          <Link to="/studio/account" className={ROW}>
            {row('settings', t('nav.account_settings'))}
          </Link>
          {owner && (
            <Link to="/studio/admin" className={ROW}>
              {row('users', t('admin.title'))}
            </Link>
          )}
          <button
            type="button"
            className={ROW}
            onClick={() => {
              setOpenAt(null)
              trigger.current?.focus()
              onGuide()
            }}
          >
            {row('bulb', t('guide.title'))}
          </button>
          <button
            type="button"
            className={ROW}
            onClick={() => {
              setOpenAt(null)
              trigger.current?.focus()
              document.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }))
            }}
          >
            {row('keyboard', t('menu.shortcuts'))}
          </button>
          <Link to="/studio/help" className={`${ROW} md:hidden`}>
            {row('book', t('nav.help'))}
          </Link>
          <Link to="/changelog" className={ROW}>
            {row('sparkles', t('common:release.whats_new'))}
            <span className="ml-auto text-xs font-medium text-ink-muted">{releaseName(CURRENT)}</span>
          </Link>
          <button type="button" className={ROW} onClick={onLogout}>
            {row('logout', t('topbar.logout'))}
          </button>
          <Signature className="px-3 py-2 text-xs" withSource />
        </div>
      )}
    </div>
  )
}
