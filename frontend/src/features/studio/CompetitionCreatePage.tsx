import { useQueryClient } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'

import { CompetitionForm } from './CompetitionForm'
import { createCompetition, studioKeys } from './studioApi'
import { emptyFormValues, toPayload } from './studioLogic'
import { linkCls } from './ui'

/** Rota: /studio/competitions/new */
export default function CompetitionCreatePage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <p>
        <Link to="/studio/competitions" className={linkCls}>
          {t('competitions.back')}
        </Link>
      </p>
      <h1 className="text-2xl font-extrabold">{t('create.title')}</h1>
      <CompetitionForm
        initial={emptyFormValues(i18n.language)}
        lockStructure={false}
        submitLabel={t('create.submit')}
        onSubmit={async (values) => {
          const body = toPayload(values, { lockStructure: false })
          const created = await createCompetition({
            title: body.title,
            description: body.description,
            content_locales: body.content_locales ?? values.contentLocales,
            default_locale: body.default_locale ?? values.defaultLocale,
            answer_mode: values.answerMode,
            players_enabled: body.players_enabled,
            ...(body.theme_id !== undefined ? { theme_id: body.theme_id } : {}),
          })
          await queryClient.invalidateQueries({ queryKey: studioKeys.competitions() })
          void navigate(`/studio/competitions/${created.id}`)
        }}
      />
    </div>
  )
}
