import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'

import { studioText } from './errorText'
import { linkCls } from './ui'

/** Etap/Grup/Soru düzenleme 2f'dir: bu rota yalnız yer tutucudur. */
export default function SectionPlaceholderPage({ section }: { section: 'stages' | 'teams' | 'questions' }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { competitionId = '' } = useParams()
  return (
    <div className="flex flex-col gap-4">
      <p>
        <Link to={`/studio/competitions/${competitionId}`} className={linkCls}>
          {t('detail.back')}
        </Link>
      </p>
      <h1 className="text-2xl font-extrabold">{studioText(i18n, `detail.section.${section}`)}</h1>
      <p role="status" className="text-ink-muted">
        {t('detail.coming_soon')}
      </p>
    </div>
  )
}
