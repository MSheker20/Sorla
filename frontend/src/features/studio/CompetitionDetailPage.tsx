import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'

import { isApiError } from '@/api/client'

import { CompetitionForm } from './CompetitionForm'
import { DangerZone } from './DangerZone'
import { errorText } from './errorText'
import { HostPinPanel } from './HostPinPanel'
import { AccessPanel } from './AccessPanel'
import { LifecyclePanel } from './LifecyclePanel'
import { ResultsPanel } from './ResultsPanel'
import { SessionsPanel } from './SessionsPanel'
import { StatusBadge } from './StatusBadge'
import { getCompetition, patchCompetition, studioKeys } from './studioApi'
import { resolveText, toPayload, valuesFromCompetition } from './studioLogic'
import { btnSecondary, headingCls, linkCls, panelCls } from './ui'

const SECTIONS = ['stages', 'teams', 'questions'] as const

/** Rota: /studio/competitions/:competitionId — ayarlar, yaşam döngüsü, host PIN, tehlikeli işlemler. */
export default function CompetitionDetailPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { competitionId = '' } = useParams()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: studioKeys.competition(competitionId),
    queryFn: () => getCompetition(competitionId),
    retry: false,
  })

  if (query.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="font-semibold text-bad">{errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}</p>
        <div className="flex gap-3">
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              void query.refetch()
            }}
          >
            {t('status.retry')}
          </button>
          <Link to="/studio/competitions" className={btnSecondary}>
            {t('competitions.back')}
          </Link>
        </div>
      </div>
    )
  }

  const c = query.data
  const title = resolveText(c.title, [i18n.language, c.default_locale]) || t('competitions.untitled')
  const live = c.status === 'live'

  return (
    <div className="flex flex-col gap-6">
      <p>
        <Link to="/studio/competitions" className={linkCls}>
          {t('competitions.back')}
        </Link>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-extrabold">{title}</h1>
        <StatusBadge status={c.status} />
      </div>

      <nav aria-label={t('detail.content_nav')} className="flex flex-wrap gap-3">
        {SECTIONS.map((s) => (
          <Link key={s} to={`/studio/competitions/${c.id}/${s}`} className={btnSecondary}>
            {t(`detail.section.${s}`)}
          </Link>
        ))}
      </nav>

      <LifecyclePanel competition={c} />

      <section aria-labelledby="settings-heading" className={`${panelCls} flex max-w-2xl flex-col gap-4`}>
        <h2 id="settings-heading" className={headingCls}>
          {t('detail.settings')}
        </h2>
        {c.status === 'ready' && <p className="text-sm text-ink-muted">{t('detail.ready_drops')}</p>}
        <CompetitionForm
          key={c.id}
          initial={valuesFromCompetition(c)}
          lockStructure={live}
          submitLabel={t('detail.save')}
          successText={t('detail.saved')}
          onSubmit={async (values) => {
            const res = await patchCompetition(c.id, toPayload(values, { lockStructure: live, initialThemeId: c.theme_id ?? '' }))
            queryClient.setQueryData(studioKeys.competition(c.id), res)
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: studioKeys.readiness(c.id) }),
              queryClient.invalidateQueries({ queryKey: studioKeys.competitionLists() }),
            ])
          }}
        />
        {c.missing_default_count !== undefined && c.missing_default_count > 0 && (
          <p role="status" className="text-sm font-semibold text-warn">
            {t('detail.missing_default', { count: c.missing_default_count })}
          </p>
        )}
      </section>

      <ResultsPanel competition={c} />
      <SessionsPanel competition={c} />

      <AccessPanel competition={c} />

      <HostPinPanel competition={c} />
      <DangerZone competition={c} />
    </div>
  )
}
