import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { LanguageSwitch } from '@/components/LanguageSwitch'
import { Wordmark } from '@/components/Wordmark'

export default function LandingPage(): JSX.Element {
  const { t } = useTranslation()

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <header className="flex justify-end px-5 py-4">
        <LanguageSwitch />
      </header>
      <main className="mx-auto flex w-full max-w-[72ch] flex-1 flex-col justify-center gap-5 px-5 pb-9">
        <Wordmark />
        <p className="text-xl font-bold">{t('landing.tagline')}</p>
        <p className="text-lg text-ink-muted">{t('landing.description')}</p>
      </main>
    </div>
  )
}
