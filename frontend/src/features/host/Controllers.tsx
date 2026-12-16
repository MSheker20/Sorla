import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { hostLogout, isApiError } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'
import { Dialog } from '@/components/Dialog'

import { errorText } from '@/lib/errorText'
import { hostKeys, listDisplaySessions, listHostSessions, revokeDisplaySession, revokeHostSession } from './hostApi'
import { btnDanger, btnSecondary } from './ui'

/** Onaylı çıkarma düğmesi: ilk tık onay sorar, odak "Vazgeç"e gider. */
export function ConfirmRemove({
  label,
  confirmLabel,
  message,
  onConfirm,
  disabled = false,
}: {
  label: string
  confirmLabel: string
  message: string
  onConfirm: () => void
  disabled?: boolean
}): JSX.Element {
  const { t } = useTranslation('host')
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <button
        type="button"
        className={`${btnDanger} px-2`}
        disabled={disabled}
        onClick={() => {
          setAsking(true)
        }}
      >
        {label}
      </button>
    )
  }
  return (
    <span role="group" aria-label={message} className="flex flex-wrap items-center gap-2">
      <span className="text-sm">{message}</span>
      <button
        type="button"
        className={btnSecondary}
        autoFocus
        onClick={() => {
          setAsking(false)
        }}
      >
        {t('confirm.cancel')}
      </button>
      <button
        type="button"
        className={btnDanger}
        disabled={disabled}
        onClick={() => {
          setAsking(false)
          onConfirm()
        }}
      >
        {confirmLabel}
      </button>
    </span>
  )
}

/** Bağlı kumandalar ve ekranlar (DESIGN §5.2 `ControllerList`): listele, çıkar, bu cihazdan çık. */
export function ControllerList({ onClose }: { onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const qc = useQueryClient()
  const hosts = useQuery({ queryKey: hostKeys.sessions(), queryFn: listHostSessions, retry: false })
  const displays = useQuery({ queryKey: hostKeys.displays(), queryFn: listDisplaySessions, retry: false })
  const refresh = (): void => {
    void qc.invalidateQueries({ queryKey: hostKeys.sessions() })
    void qc.invalidateQueries({ queryKey: hostKeys.displays() })
    void qc.invalidateQueries({ queryKey: liveKeys.host() })
  }
  const removeHost = useMutation({ mutationFn: revokeHostSession, onSettled: refresh })
  const removeDisplay = useMutation({ mutationFn: revokeDisplaySession, onSettled: refresh })
  const err = removeHost.error ?? removeDisplay.error ?? hosts.error ?? displays.error
  const row = 'flex flex-wrap items-center gap-3 rounded-1 border-(length:--bw-1) border-line px-3 py-2'

  return (
    <Dialog title={t('controllers.title')} onClose={onClose} className="max-w-xl">
      {err !== null && (
        <p role="alert" className="font-semibold text-bad">
          {errorText(i18n, isApiError(err) ? err.code : 'unknown')}
        </p>
      )}
      <section aria-label={t('controllers.hosts')} className="flex flex-col gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-ink-muted">{t('controllers.hosts')}</h3>
        <ul className="flex flex-col gap-2">
          {(hosts.data ?? []).map((h) => (
            <li key={h.id} className={row}>
              <span className="min-w-0 flex-1 truncate font-semibold">
                {h.label !== '' ? h.label : t('controllers.unnamed')}
                <span className="ml-2 font-mono text-xs text-ink-muted">{h.origin}</span>
              </span>
              <span className="font-mono text-sm">{h.connected ? t('controllers.connected') : t('controllers.offline')}</span>
              {h.is_self ? (
                <>
                  <span className="text-sm font-semibold">{t('controllers.self')}</span>
                  <button
                    type="button"
                    className={`${btnSecondary} px-2`}
                    onClick={() => {
                      void hostLogout()
                    }}
                  >
                    {t('logout')}
                  </button>
                </>
              ) : (
                <ConfirmRemove
                  label={t('controllers.remove')}
                  confirmLabel={t('controllers.remove_yes')}
                  message={t('controllers.remove_host_confirm')}
                  disabled={removeHost.isPending}
                  onConfirm={() => {
                    removeHost.mutate(h.id)
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      </section>
      <section aria-label={t('controllers.displays')} className="flex flex-col gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-ink-muted">{t('controllers.displays')}</h3>
        {displays.data?.length === 0 && <p className="text-sm text-ink-muted">{t('controllers.no_displays')}</p>}
        <ul className="flex flex-col gap-2">
          {(displays.data ?? []).map((d) => (
            <li key={d.id} className={row}>
              <span className="min-w-0 flex-1 truncate font-semibold">{d.label ?? t('controllers.unnamed_display')}</span>
              <span className="font-mono text-sm">{d.connected ? t('controllers.connected') : t('controllers.offline')}</span>
              <ConfirmRemove
                label={t('controllers.remove')}
                confirmLabel={t('controllers.remove_yes')}
                message={t('controllers.remove_display_confirm')}
                disabled={removeDisplay.isPending}
                onConfirm={() => {
                  removeDisplay.mutate(d.id)
                }}
              />
            </li>
          ))}
        </ul>
      </section>
      <button type="button" className={`${btnSecondary} self-end`} onClick={onClose}>
        {t('pair.close')}
      </button>
    </Dialog>
  )
}
