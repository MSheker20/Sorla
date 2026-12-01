import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import type { Competition } from '@/api/types'

import { ConfirmInline } from './ConfirmInline'
import { errorText, studioText } from './errorText'
import { ReadinessList } from './ReadinessList'
import { cloneCompetition, getReadiness, lifecycleActionsFor, runLifecycle, studioKeys, type LifecycleAction } from './studioApi'
import { btnPrimary, btnSecondary, errorCls, headingCls, helpCls, panelCls } from './ui'

/** Yaşam döngüsü: durum, hazırlık raporu (PC §8.3), yalnız geçerli geçiş düğmeleri ve kopyalama. */
export function LifecyclePanel({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)

  const showReadiness = c.status === 'draft' || c.status === 'ready'
  const readiness = useQuery({
    queryKey: studioKeys.readiness(c.id),
    queryFn: () => getReadiness(c.id),
    enabled: showReadiness,
    retry: false,
  })
  const blocked = readiness.data !== undefined && !readiness.data.ready

  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: studioKeys.competition(c.id) }),
      queryClient.invalidateQueries({ queryKey: studioKeys.readiness(c.id) }),
      queryClient.invalidateQueries({ queryKey: studioKeys.competitionLists() }),
    ])
  }

  const transition = useMutation({
    mutationFn: (action: LifecycleAction) => runLifecycle(c.id, action),
    onSuccess: async (res) => {
      queryClient.setQueryData(studioKeys.competition(c.id), res)
      await refresh()
    },
    onError: async (err) => {
      setError(isApiError(err) ? err.code : 'unknown')
      // Sunucu durumu farklıysa (409 invalid_status, 422) ekran gerçeğe döner.
      await refresh()
    },
    onSettled: () => {
      busy.current = false
    },
  })

  const clone = useMutation({
    mutationFn: () => cloneCompetition(c.id),
    onSuccess: async (copy) => {
      await queryClient.invalidateQueries({ queryKey: studioKeys.competitionLists() })
      void navigate(`/studio/competitions/${copy.id}`)
    },
    onError: (err) => {
      setError(isApiError(err) ? err.code : 'unknown')
    },
    onSettled: () => {
      busy.current = false
    },
  })

  const run = (action: LifecycleAction): void => {
    if (busy.current) return
    busy.current = true
    setError(null)
    transition.mutate(action)
  }

  const actions = lifecycleActionsFor(c.status)
  const pending = transition.isPending || clone.isPending

  return (
    <section aria-labelledby="lifecycle-heading" className={`${panelCls} flex flex-col gap-4`}>
      <h2 id="lifecycle-heading" className={headingCls}>
        {t('lifecycle.title')}
      </h2>
      <p className={helpCls}>{studioText(i18n, `lifecycle.status_help.${c.status}`)}</p>

      {showReadiness && (
        <div className="flex flex-col gap-2" aria-busy={readiness.isFetching}>
          <h3 className="text-sm font-bold">{t('readiness.title')}</h3>
          {readiness.isPending && (
            <p role="status" className="text-sm text-ink-muted">
              {t('status.loading')}
            </p>
          )}
          {readiness.isError && (
            <p role="alert" className={errorCls}>
              {errorText(i18n, isApiError(readiness.error) ? readiness.error.code : 'unknown')}
            </p>
          )}
          {readiness.data && <ReadinessList id="readiness-report" problems={readiness.data.problems} warnings={readiness.data.warnings} />}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        {actions.map((action) =>
          action === 'finish' ? (
            <ConfirmInline
              key={action}
              label={t('lifecycle.action.finish')}
              message={t('lifecycle.confirm_finish')}
              confirmLabel={t('lifecycle.confirm_finish_yes')}
              pending={pending}
              onConfirm={() => {
                run('finish')
              }}
            />
          ) : (
            <button
              key={action}
              type="button"
              className={action === 'ready' ? btnPrimary : btnSecondary}
              disabled={pending || (action === 'ready' && blocked)}
              aria-describedby={action === 'ready' && blocked ? 'readiness-report' : undefined}
              onClick={() => {
                run(action)
              }}
            >
              {studioText(i18n, `lifecycle.action.${action}`)}
            </button>
          ),
        )}
        <button
          type="button"
          className={btnSecondary}
          disabled={pending}
          onClick={() => {
            if (busy.current) return
            busy.current = true
            setError(null)
            clone.mutate()
          }}
        >
          {t('lifecycle.clone')}
        </button>
      </div>
      <p className={helpCls}>{t('lifecycle.clone_help')}</p>

      <div aria-live="assertive">
        {error !== null && (
          <p role="alert" className={errorCls}>
            {errorText(i18n, error)}
          </p>
        )}
      </div>
    </section>
  )
}
