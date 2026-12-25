import { useEffect, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { LanguageSwitch } from '@/components/LanguageSwitch'
import { BetaBadge } from '@/components/ReleaseInfo'
import { Signature, Wordmark } from '@/components/Wordmark'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Başlık sırası; kimlikler paylaşılan `/help#…` bağlantılarıdır, dile göre değişmez. */
const SECTIONS = ['quiz', 'start', 'join', 'host', 'final', 'competition'] as const

/** Rota: /help — herkese açık kullanım anlatımı, girişsiz. */
export default function HelpPage(): JSX.Element {
  useScreenChrome('home', 'system')
  const { t } = useTranslation(['help', 'common'])

  // Sayfa lazy geldiği için tarayıcı ilk açılıştaki `#başlık` konumuna kendisi kaymaz.
  useEffect(() => {
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView()
  }, [])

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
        <nav aria-label={t('contents')}>
          <ol className="list-decimal ps-6">
            {SECTIONS.map((id) => (
              <li key={id}>
                <a href={`#${id}`} className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">
                  {t(`sections.${id}.title`)}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        {SECTIONS.map((id) => (
          <section key={id} id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-4 flex-col gap-4 border-t-(length:--bw-2) border-line pt-6">
            <h2 id={`${id}-title`} className="text-2xl font-bold">
              {t(`sections.${id}.title`)}
            </h2>
            <p>{t(`sections.${id}.lead`)}</p>
            <ol className="flex list-decimal flex-col gap-2 ps-6">
              {t(`sections.${id}.steps`, { returnObjects: true }).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <ul className="flex list-disc flex-col gap-2 ps-6 text-ink-muted">
              {t(`sections.${id}.notes`, { returnObjects: true }).map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </section>
        ))}
      </main>
      <footer className="flex flex-col items-center px-5 pb-3">
        <LanguageSwitch />
        <Signature className="text-sm" withSource />
      </footer>
    </div>
  )
}
