import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { LanguageSwitch } from '@/components/LanguageSwitch'
import { BetaBadge } from '@/components/ReleaseInfo'
import { Signature, Wordmark } from '@/components/Wordmark'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useScreenChrome } from '@/hooks/useScreenChrome'
import { RELEASES, releaseName } from '@/lib/changelog'

/** Rota: /changelog — herkese açık sürüm notları, en yeni üstte. */
export default function ChangelogPage(): JSX.Element {
  useScreenChrome('home', 'system')
  const { t, i18n } = useTranslation()
  usePageTitle(t('release.title'))
  const lang = i18n.resolvedLanguage === 'tr' ? 'tr' : 'en'
  const dateFmt = new Intl.DateTimeFormat(lang, { dateStyle: 'long' })

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <main className="mx-auto flex w-full max-w-[72ch] flex-1 flex-col gap-6 px-5 py-9">
        <p className="flex items-center gap-3">
          <Link to="/" aria-label={t('actions.go_home')}>
            <Wordmark className="text-3xl" />
          </Link>
          <BetaBadge />
        </p>
        <h1 className="text-3xl font-extrabold">{t('release.title')}</h1>
        {RELEASES.map((r) => (
          <section key={r.version} aria-labelledby={`rel-${r.version}`} className="flex flex-col gap-2">
            <h2 id={`rel-${r.version}`} className="text-xl font-bold">
              {releaseName(r)}
            </h2>
            <p className="font-mono text-sm text-ink-muted">
              <time dateTime={r.date}>{dateFmt.format(new Date(`${r.date}T12:00:00`))}</time>
            </p>
            <ul className="list-disc ps-6">
              {r.items[lang].map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
      </main>
      <footer className="flex flex-col items-center px-5 pb-[max(--spacing(3),var(--safe-b))]">
        <LanguageSwitch />
        <Signature className="text-sm" withSource />
      </footer>
    </div>
  )
}
