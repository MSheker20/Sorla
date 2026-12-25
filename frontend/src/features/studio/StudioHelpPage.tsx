import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { HelpTopics } from '@/components/HelpTopics'

import { PageTitle } from './PageTitle'

/** Rota: /studio/help — herkese açık /help konularını stüdyodan çıkmadan gösterir. */
export default function StudioHelpPage(): JSX.Element {
  const { t } = useTranslation('studio')
  return (
    <div className="flex max-w-[72ch] flex-col gap-6">
      <PageTitle>{t('nav.help')}</PageTitle>
      <HelpTopics />
    </div>
  )
}
