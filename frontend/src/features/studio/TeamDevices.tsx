import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'

import { ConfirmInline } from './ConfirmInline'
import { ErrorAlert } from './ErrorAlert'
import { errorText } from './errorText'
import { formatDateTime } from './formatDate'
import { listTeamDevices, revokeTeamDevice, studioKeys } from './studioApi'
import { useToast } from './toastContext'
import { btnSecondary, errorCls, helpCls } from './ui'

/** Grubun bağlı cihazları ve tek tek iptali (PC §8.4). Yalnız açıkken yüklenir. */
export function TeamDevices({ teamId, competitionId }: { teamId: string; competitionId: string }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const notify = useToast()
  const query = useQuery({ queryKey: studioKeys.devices(teamId), queryFn: () => listTeamDevices(teamId), retry: false })
  const revoke = useMutation({
    mutationFn: (id: string) => revokeTeamDevice(teamId, id),
    onSuccess: async () => {
      notify(t('device.revoked'))
      await Promise.all([
        qc.invalidateQueries({ queryKey: studioKeys.devices(teamId) }),
        qc.invalidateQueries({ queryKey: studioKeys.teams(competitionId) }),
      ])
    },
    onError: async () => {
      await qc.invalidateQueries({ queryKey: studioKeys.devices(teamId) })
    },
  })

  return (
    <div className="flex flex-col gap-2" aria-labelledby={`${uid}-h`} role="group">
      <p id={`${uid}-h`} className="text-sm font-semibold">
        {t('device.title')}
      </p>
      <ErrorAlert error={revoke.error} />
      {query.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {query.isError && (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className={errorCls}>{errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}</p>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              void query.refetch()
            }}
          >
            {t('status.retry')}
          </button>
        </div>
      )}
      {query.isSuccess && query.data.length === 0 && <p className={helpCls}>{t('device.empty')}</p>}
      {query.isSuccess && query.data.length > 0 && (
        <ul className="flex flex-col gap-2">
          {query.data.map((d, i) => {
            const name = d.label !== null && d.label !== '' ? d.label : t('device.unlabeled', { n: i + 1 })
            return (
              <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-1 border-(length:--bw-1) border-line bg-paper px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{name}</p>
                  <p className={helpCls}>{t('device.last_seen', { at: formatDateTime(i18n.language, d.last_seen_at) })}</p>
                </div>
                <ConfirmInline
                  label={t('device.revoke_named', { name })}
                  message={t('device.revoke_confirm', { name })}
                  confirmLabel={t('device.revoke_yes')}
                  pending={revoke.isPending}
                  onConfirm={() => {
                    revoke.mutate(d.id)
                  }}
                />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
