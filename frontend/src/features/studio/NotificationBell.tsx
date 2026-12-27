import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import type { AccountNotification } from '@/api/types'
import { Icon } from '@/components/Icon'

import { formatRelative } from './formatDate'
import { LoadFailed } from './LoadFailed'
import { notificationText } from './notificationText'
import { listNotifications, readNotifications, studioKeys } from './studioApi'
import { btnSecondary, headingCls } from './ui'
import { usePanel } from './usePanel'

/** Bildirim zili: masaüstünde yan menüde, telefonda sayfa başlığının sağında (ikisi aynı sayıyı paylaşır). */
export function NotificationBell({ className, labelClassName = 'sr-only' }: { className: string; labelClassName?: string }): JSX.Element {
  const { t } = useTranslation('studio')
  const { open, toggle, close, box, trigger } = usePanel<HTMLDivElement>()
  const unread =
    useQuery({
      queryKey: studioKeys.unread(),
      queryFn: () => listNotifications({ limit: 1 }),
      select: (page) => page.unread,
      retry: false,
      staleTime: 60_000,
      refetchOnWindowFocus: true,
    }).data ?? 0
  return (
    <div ref={box} className="contents">
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-expanded={open}
        aria-label={unread > 0 ? t('notify.unread', { count: unread }) : t('notify.title')}
        title={t('notify.title')}
        onClick={toggle}
      >
        <span className="relative grid">
          <Icon name="bell" className="size-5.5" />
          {unread > 0 && (
            <span aria-hidden="true" className="absolute -top-2 left-2.5 min-w-4.5 rounded-pill bg-accent px-1 text-center text-[0.6875rem] leading-4.5 font-bold text-on-accent">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </span>
        <span className={labelClassName}>{t('notify.title')}</span>
      </button>
      {open && <NotificationPanel onClose={close} />}
    </div>
  )
}

function NotificationPanel({ onClose }: { onClose: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const qc = useQueryClient()
  const heading = useRef<HTMLHeadingElement>(null)
  // Her açılış listeyi yeniden okur; açıkken yenilenmez ki yeniler işaretli kalsın.
  const list = useInfiniteQuery({
    queryKey: studioKeys.notifications(),
    queryFn: ({ pageParam }) => listNotifications({ cursor: pageParam, limit: 20 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  })
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  // Okuma "şu kimliğe kadar" yapılır: okunmamışlar hep listenin başındadır, sonraki sayfalara da sayıyla taşınır.
  const fresh = list.data?.pages[0]?.unread ?? 0
  const newest = items[0]?.id

  useEffect(() => {
    heading.current?.focus()
  }, [])
  useEffect(() => {
    if (fresh === 0 || newest === undefined) return
    // Okundu yapılamazsa sayı zilde kalır; sonraki açılış yeniden dener.
    readNotifications(newest)
      .then(() => qc.invalidateQueries({ queryKey: studioKeys.unread() }))
      .catch(() => undefined)
  }, [fresh, newest, qc])

  return (
    <div
      role="group"
      aria-labelledby="notify-heading"
      className="fixed z-(--z-overlay) flex flex-col overflow-y-auto rounded-2 border-(length:--bw-2) border-edge bg-paper p-1 shadow-(--shadow-stamp) max-md:inset-x-2 max-md:top-18 max-md:max-h-[calc(100dvh-9.5rem-var(--safe-b))] md:bottom-17 md:left-3 md:max-h-[min(36rem,calc(100dvh-6rem))] md:w-96"
    >
      <h2 id="notify-heading" ref={heading} tabIndex={-1} className={`${headingCls} px-3 py-2.5 focus:outline-none`}>
        {t('notify.title')}
      </h2>
      {list.isPending && (
        <p role="status" className="px-3 pb-4 text-sm text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {list.isError && list.data === undefined && (
        <div className="px-3 pb-3">
          <LoadFailed error={list.error} retry={() => void list.refetch()} />
        </div>
      )}
      {list.isSuccess && items.length === 0 && <p className="px-3 pb-4 text-sm text-ink-muted">{t('notify.empty')}</p>}
      {items.length > 0 && (
        <ul aria-labelledby="notify-heading" className="flex flex-col">
          {items.map((n, i) => (
            <Item key={n.id} item={n} fresh={i < fresh} onClose={onClose} />
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <button type="button" className={`${btnSecondary} m-2 shrink-0`} disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {list.isFetchingNextPage ? t('status.loading') : t('notify.more')}
        </button>
      )}
    </div>
  )
}

function Item({ item, fresh, onClose }: { item: AccountNotification; fresh: boolean; onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { title, detail, to, team } = notificationText(i18n, item)
  const when = formatRelative(i18n.language, item.created_at)
  const row = 'flex gap-2.5 rounded-1 px-3 py-2.5 text-sm'
  const body = (
    <>
      <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${fresh ? 'bg-accent' : ''}`} />
      <span className="flex min-w-0 flex-col gap-0.5 wrap-anywhere">
        <span className={fresh ? 'font-bold' : ''}>
          {fresh && <span className="sr-only">{t('notify.new')}</span>}{' '}
          {title}
        </span>
        {detail !== '' && <span>{detail}</span>}
        <span className="text-ink-muted">{[team ? t('notify.team') : '', when ?? ''].filter((x) => x !== '').join(' · ')}</span>
      </span>
    </>
  )
  return (
    <li>
      {to === undefined ? (
        <div className={row}>{body}</div>
      ) : (
        <Link to={to} className={`${row} hover:bg-hover`} onClick={onClose}>
          {body}
        </Link>
      )}
    </li>
  )
}
