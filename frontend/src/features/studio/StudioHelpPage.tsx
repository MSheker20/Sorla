import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'

import { HelpTopics } from '@/components/HelpTopics'
import { topicFromHash } from '@/lib/helpTopics'

import { PageTitle } from './PageTitle'

/** Rota: /studio/help — herkese açık /help konularını stüdyodan çıkmadan gösterir. */
export default function StudioHelpPage(): JSX.Element {
  const { t } = useTranslation('studio')
  const topic = topicFromHash(useLocation().hash)
  return (
    <div className="flex flex-col gap-6">
      <PageTitle>{t('nav.help')}</PageTitle>
      <HelpTopics topic={topic} heading="h2" />
    </div>
  )
}
