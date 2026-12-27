import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorAlert } from './ErrorAlert'
import { formatDateTime } from './formatDate'
import { LoadFailed } from './LoadFailed'
import { listDevices, revokeDevice, studioKeys } from './studioApi'
import { useToast } from './toastContext'
import { btnSecondary, chipCls, helpCls } from './ui'

/** Oturumu açık tutulan cihazlar (PC §3.2e). Bu cihazın satırında düğme yoktur: o menüdeki "Çıkış" ile kapanır. */
export function AccountDevices(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const toast = useToast()
  const devices = useQuery({ queryKey: studioKeys.devices(), queryFn: ({ signal }) => listDevices(signal) })
  const revoke = useMutation({
    mutationFn: revokeDevice,
    onSuccess: () => {
      toast(t('account.device_closed'))
    },
    onSettled: () => qc.invalidateQueries({ queryKey: studioKeys.devices() }),
  })

  return (
    <div className="flex flex-col gap-2">
      <h3 id="devices-heading" className="text-sm font-bold">
        {t('account.devices_title')}
      </h3>
      {devices.isError && <LoadFailed error={devices.error} retry={() => void devices.refetch()} />}
      {devices.data?.length === 0 && <p className={helpCls}>{t('account.devices_none')}</p>}
      {devices.data !== undefined && devices.data.length > 0 && (
        <ul aria-labelledby="devices-heading" className="flex flex-col gap-2">
          {devices.data.map((d) => {
            const name = d.label === '' ? t('account.device_unknown') : d.label
            return (
              <li key={d.id} className="flex min-h-11 flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {name}
                    {d.current && <span className={chipCls}>{t('account.device_current')}</span>}
                  </p>
                  <p className={helpCls}>{t('account.device_used', { date: formatDateTime(i18n.language, d.last_used_at) })}</p>
                </div>
                {!d.current && (
                  <button
                    type="button"
                    className={btnSecondary}
                    aria-label={t('account.device_close_of', { device: name })}
                    disabled={revoke.isPending}
                    onClick={() => {
                      revoke.mutate(d.id)
                    }}
                  >
                    {t('account.device_close')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {revoke.isError && <ErrorAlert error={revoke.error} />}
    </div>
  )
}
