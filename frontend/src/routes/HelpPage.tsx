import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { HelpTopics } from '@/components/HelpTopics'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { BetaBadge } from '@/components/ReleaseInfo'
import { Signature, Wordmark } from '@/components/Wordmark'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Rota: /help — herkese açık kullanım anlatımı, girişsiz. */
export default function HelpPage(): JSX.Element {
  useScreenChrome('home', 'system')
  const { t } = useTranslation(['help', 'common'])

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <main className="mx-auto flex w-full max-w-[72ch] flex-1 flex-col gap-6 px-5 py-9">
        <p className="flex items-center gap-3">
          <Link to="/" aria-label={t('common:actions.go_home')}>
            <Wordmark className="text-3xl" />
          </Link>
          <BetaBadge />
        </p>
        <h1 className="text-3xl font-extrabold">{t('title')}</h1>
        <p className="text-lg">{t('intro')}</p>
        <p>{t('account')}</p>
        <HelpTopics />
      </main>
      <footer className="flex flex-col items-center px-5 pb-[max(--spacing(3),var(--safe-b))]">
        <LanguageSwitch />
        <Signature className="text-sm" withSource />
      </footer>
    </div>
  )
}
