import { useEffect, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

/** Başlık sırası; kimlikler paylaşılan `/help#…` bağlantılarıdır, dile göre değişmez. */
const SECTIONS = ['quiz', 'start', 'join', 'host', 'final', 'competition'] as const

/** Yardım konuları: içindekiler ve bölümler. Herkese açık /help ile stüdyodaki /studio/help aynı metni gösterir. */
export function HelpTopics(): JSX.Element {
  const { t } = useTranslation('help')

  // Sayfa lazy geldiği için tarayıcı ilk açılıştaki `#başlık` konumuna kendisi kaymaz.
  useEffect(() => {
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView()
  }, [])

  return (
    <>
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
          <h2 id={`${id}-title`} className="text-xl font-bold">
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
    </>
  )
}
