import { useQuery } from '@tanstack/react-query'
import type { JSX, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { Competition } from '@/api/types'

import { errorText, studioText } from './errorText'
import { getCompetition, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { btnSecondary, linkCls } from './ui'

interface SectionFrameProps {
  section: 'stages' | 'teams' | 'questions'
  children: (competition: Competition) => ReactNode
}

/** İçerik bölümlerinin ortak çerçevesi: yarışmayı yükler, geri bağlantısı ve başlığı verir, yükleme/hata durumunu yönetir. */
export function SectionFrame({ section, children }: SectionFrameProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { competitionId = '' } = useParams()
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
  const name = resolveText(c.title, [i18n.language, c.default_locale]) || t('competitions.untitled')
  return (
    <div className="flex flex-col gap-6">
      <p>
        <Link to={`/studio/competitions/${c.id}`} className={linkCls}>
          {t('detail.back')}
        </Link>
      </p>
      <div>
        <h1 className="text-2xl font-extrabold">{studioText(i18n, `detail.section.${section}`)}</h1>
        <p className="text-sm text-ink-muted">{name}</p>
      </div>
      {c.status === 'ready' && <p className="text-sm text-ink-muted">{t('content.ready_drops')}</p>}
      {children(c)}
    </div>
  )
}
