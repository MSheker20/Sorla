import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'
import type { DisplayTicket } from '@/api/types'
import { Dialog } from '@/components/Dialog'
import { QrCode } from '@/features/display/QrCode'
import { useIsWide } from '@/hooks/useIsWide'
import { errorText } from '@/lib/errorText'

import { createDisplayTicket, hostKeys, listDisplaySessions, revokeDisplaySession } from './hostApi'
import { openDisplayHere } from './openDisplay'
import { btnPrimary, btnSecondary, inputCls } from './ui'
import { clockText, useSecondsLeft } from './useSecondsLeft'

const POLL_MS = 2000

interface DisplayLink {
  ticket: DisplayTicket
  /** Bu cihazda açılmak istendi ama tarayıcı pencereyi engelledi. */
  blocked: boolean
  /** Bağlantı üretildiğinde bilinen ekranlar; bunların dışında biri bağlanınca bağlantı kullanılmıştır. */
  known: ReadonlySet<string>
}

/** "Yansıtma ekranı": bu cihazda aç, başka cihaz için tek kullanımlık bağlantı üret, bağlı ekranları kapat (DESIGN §5.2). */
export function DisplayDialog({ onClose, onConnected }: { onClose: () => void; onConnected: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const qc = useQueryClient()
  const wide = useIsWide()
  const [link, setLink] = useState<DisplayLink | null>(null)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const main = useRef<HTMLButtonElement>(null)
  const linkInput = useRef<HTMLInputElement>(null)
  const left = useSecondsLeft(link?.ticket.expires_at ?? null)

  const displays = useQuery({ queryKey: hostKeys.displays(), queryFn: listDisplaySessions, retry: false, refetchInterval: POLL_MS })
  const connected = (displays.data ?? []).filter((d) => d.connected)
  const used = link !== null && connected.some((d) => !link.known.has(d.id))
  useEffect(() => {
    if (used) onConnected()
  }, [used, onConnected])

  const showLink = (ticket: DisplayTicket, blocked: boolean): void => {
    setCopied(null)
    setLink({ ticket, blocked, known: new Set(connected.map((d) => d.id)) })
  }
  const here = useMutation({
    mutationFn: () => openDisplayHere(t(wide ? 'display.label_pc' : 'display.label_phone')),
    onSuccess: (ticket) => {
      if (ticket === null) onClose()
      else showLink(ticket, true)
    },
  })
  const create = useMutation({
    mutationFn: () => createDisplayTicket(t('display.label_remote')),
    onSuccess: (ticket) => {
      showLink(ticket, false)
    },
  })
  const revoke = useMutation({
    mutationFn: revokeDisplaySession,
    onSettled: async () => {
      void qc.invalidateQueries({ queryKey: liveKeys.host() })
      await qc.invalidateQueries({ queryKey: hostKeys.displays() })
      // Kapatılan satırla birlikte düğmesi de gider; odak diyalogda kalsın.
      main.current?.focus()
    },
  })
  const linkUrl = link?.ticket.display_url
  useEffect(() => {
    if (linkUrl !== undefined) main.current?.focus()
  }, [linkUrl])

  const busy = here.isPending || create.isPending
  const err = here.error ?? create.error ?? revoke.error
  const expired = left === 0
  const copy = (): void => {
    const done = (ok: boolean): void => {
      setCopied(ok ? 'yes' : 'no')
      if (!ok) linkInput.current?.select()
    }
    // Pano yalnız güvenli bağlamda (https/localhost) vardır.
    const clipboard = navigator.clipboard as Clipboard | undefined
    if (clipboard === undefined || linkUrl === undefined) {
      done(false)
      return
    }
    clipboard.writeText(linkUrl).then(
      () => {
        done(true)
      },
      () => {
        done(false)
      },
    )
  }

  return (
    <Dialog title={t('display.title')} onClose={onClose} className="max-w-md">
      {err !== null && (
        <p role="alert" className="font-semibold text-bad">
          {errorText(i18n, isApiError(err) ? err.code : 'unknown')}
        </p>
      )}
      {link === null ? (
        <>
          {connected.length > 0 && (
            <ul className="flex flex-col gap-2">
              {connected.map((d) => {
                const name = d.label ?? t('controllers.unnamed_display')
                return (
                  <li key={d.id} className="flex min-h-11 items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <strong className="text-ok">{t('display.connected')}</strong> {name}
                    </span>
                    <button
                      type="button"
                      className={btnSecondary}
                      aria-label={t('display.close_named', { name })}
                      disabled={revoke.isPending}
                      onClick={() => {
                        revoke.mutate(d.id)
                      }}
                    >
                      {t('display.close')}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <button
            ref={main}
            type="button"
            data-autofocus
            className={`${connected.length > 0 ? btnSecondary : btnPrimary} min-h-14`}
            aria-disabled={busy}
            onClick={() => {
              if (!busy) here.mutate()
            }}
          >
            {t(wide ? 'display.here_pc' : 'display.here_phone')}
          </button>
          <button
            type="button"
            className={`${btnSecondary} min-h-13`}
            aria-disabled={busy}
            onClick={() => {
              if (!busy) create.mutate()
            }}
          >
            {t('display.other')}
          </button>
        </>
      ) : (
        <>
          <p className={link.blocked ? 'font-semibold text-warn' : 'text-ink-muted'}>{t(link.blocked ? 'display.blocked' : 'display.link_hint')}</p>
          <QrCode value={link.ticket.display_url} label={t('display.qr_label')} className={`size-50 shrink-0 self-center ${expired ? 'opacity-15' : ''}`} />
          {expired ? (
            <>
              <p role="status" className="font-semibold text-warn">
                {t('display.expired')}
              </p>
              <button
                ref={main}
                type="button"
                className={`${btnPrimary} min-h-13`}
                onClick={() => {
                  if (!busy) create.mutate()
                }}
              >
                {t('display.renew')}
              </button>
            </>
          ) : (
            <>
              <input
                ref={linkInput}
                readOnly
                aria-label={t('display.link_label')}
                className={`${inputCls} shrink-0`}
                value={link.ticket.display_url}
                onFocus={(e) => {
                  e.target.select()
                }}
              />
              <button ref={main} type="button" className={`${btnPrimary} min-h-13 shrink-0`} onClick={copy}>
                {t('display.copy_link')}
              </button>
              {link.blocked && (
                <a className={`${btnSecondary} min-h-13 shrink-0`} href={link.ticket.display_url} target="_blank" rel="noopener noreferrer">
                  {t('display.open_link')}
                </a>
              )}
              <p role="status" className="empty:hidden">
                {copied === 'yes' ? t('display.copied') : copied === 'no' ? t('display.copy_failed') : ''}
              </p>
              <p className="text-sm">
                {t('display.once')} {left !== null && <strong className="font-mono">{t('pair.expires_in', { time: clockText(left) })}</strong>}
              </p>
            </>
          )}
        </>
      )}
      <button type="button" className={`${btnSecondary} min-h-12 shrink-0`} onClick={onClose}>
        {t('pair.close')}
      </button>
    </Dialog>
  )
}
