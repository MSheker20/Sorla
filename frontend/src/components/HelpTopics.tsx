import { useEffect, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { HELP_GROUPS } from '@/lib/helpTopics'

/** Yardım konuları: içindekiler ve bölümler. Herkese açık /help ile stüdyodaki /studio/help aynı metni gösterir. */
export function HelpTopics(): JSX.Element {
  const { t, i18n } = useTranslation('help')
  const lang = i18n.language.startsWith('tr') ? 'tr' : 'en'

  // Sayfa lazy geldiği için tarayıcı ilk açılıştaki `#başlık` konumuna kendisi kaymaz.
  useEffect(() => {
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView()
  }, [])

  return (
    <>
      <nav aria-label={t('contents')} className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {HELP_GROUPS.map(([group, topics]) => (
          <div key={group}>
            <p className="font-bold">{t(`groups.${group}`)}</p>
            <ul>
              {topics.map((id) => (
                <li key={id}>
                  <a href={`#${id}`} className="inline-flex min-h-11 items-center underline underline-offset-4">
                    {t(`sections.${id}.title`)}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {HELP_GROUPS.map(([group, topics]) => (
        <section key={group} aria-labelledby={`${group}-title`} className="flex flex-col gap-10 border-t-(length:--bw-2) border-line pt-6">
          <h2 id={`${group}-title`} className="text-2xl font-bold">
            {t(`groups.${group}`)}
          </h2>
          {topics.map((id) => (
            <section key={id} id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-4 flex-col gap-4">
              <h3 id={`${id}-title`} className="text-xl font-bold">
                {t(`sections.${id}.title`)}
              </h3>
              <p>{t(`sections.${id}.lead`)}</p>
              {/* Kapak ekran görüntüsüdür; video yalnız oynatılınca iner. Kaynaklar: video/yardim. */}
              <video
                key={lang}
                src={`/yardim/${lang}/${id}.mp4`}
                poster={`/yardim/${lang}/${id}.webp`}
                aria-label={t('video', { title: t(`sections.${id}.title`) })}
                controls
                playsInline
                preload="none"
                className="aspect-video w-full rounded-1 border-(length:--bw-2) border-line"
              />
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
        </section>
      ))}
    </>
  )
}
