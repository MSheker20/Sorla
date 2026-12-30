import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'

import { HelpTopics } from '@/components/HelpTopics'
import { topicFromHash } from '@/lib/helpTopics'

import { useShellActions } from './joinContext'
import { PageTitle } from './PageTitle'
import { btnSecondary, headingCls, panelCls } from './ui'

/** Rota: /studio/help — herkese açık /help konularını stüdyodan çıkmadan gösterir. */
export default function StudioHelpPage(): JSX.Element {
  const { t } = useTranslation('studio')
  const { openFeedback } = useShellActions()
  const topic = topicFromHash(useLocation().hash)
  return (
    <div className="flex flex-col gap-6">
      <PageTitle>{t('nav.help')}</PageTitle>
      <HelpTopics topic={topic} heading="h2" />
      <section aria-labelledby="help-feedback" className={`${panelCls} flex flex-wrap items-center justify-between gap-4`}>
        <div>
          <h2 id="help-feedback" className={headingCls}>
            {t('feedback.help.title')}
          </h2>
          <p>{t('feedback.help.text')}</p>
        </div>
        <button type="button" className={btnSecondary} onClick={openFeedback}>
          {t('feedback.help.button')}
        </button>
      </section>
    </div>
  )
}
