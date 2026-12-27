import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'

import { HelpTopics } from '@/components/HelpTopics'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { BetaBadge } from '@/components/ReleaseInfo'
import { Signature, Wordmark } from '@/components/Wordmark'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useScreenChrome } from '@/hooks/useScreenChrome'
import { topicFromHash } from '@/lib/helpTopics'

/** Rota: /help — herkese açık kullanım anlatımı, girişsiz. */
export default function HelpPage(): JSX.Element {
  useScreenChrome('home', 'system')
  const { t } = useTranslation(['help', 'common'])
  const topic = topicFromHash(useLocation().hash)
  usePageTitle(topic === undefined ? t('title') : t(`sections.${topic}.title`))

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-5 pt-5 pb-7">
        <p className="flex items-center gap-3">
          <Link to="/" aria-label={t('common:actions.go_home')}>
            <Wordmark className="text-3xl" />
          </Link>
          <BetaBadge />
        </p>
        {topic === undefined && (
          <header className="flex max-w-[64ch] flex-col gap-3 pb-3">
            <h1 className="text-3xl font-extrabold text-balance max-sm:text-2xl">{t('title')}</h1>
            <p className="text-lg max-sm:text-md">{t('intro')}</p>
            <p className="text-ink-muted max-sm:text-sm">{t('account')}</p>
          </header>
        )}
        <HelpTopics topic={topic} heading="h1" />
      </main>
      <footer className="flex flex-col items-center px-5 pb-[max(--spacing(3),var(--safe-b))]">
        <LanguageSwitch />
        <Signature className="text-sm" withSource />
      </footer>
    </div>
  )
}
