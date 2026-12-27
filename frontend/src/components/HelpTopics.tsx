import { useLayoutEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavigationType, useNavigationType } from 'react-router'

import { Icon } from '@/components/Icon'
import { HELP_GROUPS, HELP_TOPICS, type HelpTopic } from '@/lib/helpTopics'

/** Adres parçası yalnız değişir; yol aynı kaldığı için /help ve /studio/help aynı bağlantıları kullanır. */
const OVERVIEW = { hash: '' }

function useHelpLang(): 'tr' | 'en' {
  const { i18n } = useTranslation('help')
  return i18n.language.startsWith('tr') ? 'tr' : 'en'
}

/** Tırnak içindeki düğme adları kalın yazılır; metin aynı kalır. */
function UiText({ children }: { children: string }): JSX.Element {
  return (
    <>
      {children.split(/(“[^”]+”)/).map((part, i) => (i % 2 === 1 ? <b key={i}>{part}</b> : part))}
    </>
  )
}

/**
 * Yardım: konu seçilmemişse resimli konu kartları, seçilmişse tek konu. Herkese açık /help ile stüdyodaki
 * /studio/help aynı metni gösterir. Genişlik kapsayıcıdan ölçülür; stüdyoda yan menü yer kaplar.
 */
export function HelpTopics({ topic, heading }: { topic: HelpTopic | undefined; heading: 'h1' | 'h2' }): JSX.Element {
  const popped = useNavigationType() === NavigationType.Pop
  const root = useRef<HTMLDivElement>(null)
  const shown = useRef(topic)
  // Konu değişince başa dönülür ve odak yeni içeriğe geçer; geri/ileri gidişte konumu tarayıcı yönetir.
  useLayoutEffect(() => {
    if (shown.current === topic) return
    shown.current = topic
    root.current?.focus({ preventScroll: true })
    if (!popped) window.scrollTo(0, 0)
  }, [topic, popped])

  return (
    <div ref={root} tabIndex={-1} className="@container focus:outline-none">
      {topic === undefined ? <Overview /> : <Topic key={topic} id={topic} heading={heading} />}
    </div>
  )
}

function Overview(): JSX.Element {
  const { t } = useTranslation('help')
  const lang = useHelpLang()
  return (
    <nav aria-label={t('contents')} className="grid gap-x-4.5 gap-y-6 @4xl:grid-cols-4">
      {HELP_GROUPS.map(([group, topics]) => (
        <section
          key={group}
          aria-labelledby={`${group}-title`}
          className={`flex flex-col gap-3 ${topics.length > 2 ? '@4xl:col-span-4' : '@4xl:col-span-2'}`}
        >
          <h2 id={`${group}-title`} className="text-xl font-bold">
            {t(`groups.${group}`)}
          </h2>
          <ul className={`grid flex-1 gap-4.5 @lg:grid-cols-2 ${topics.length > 2 ? '@4xl:grid-cols-4' : ''}`}>
            {topics.map((id) => (
              <li key={id}>
                <Link
                  to={{ hash: id }}
                  aria-labelledby={`${id}-card`}
                  className="flex h-full overflow-hidden rounded-2 border-(length:--bw-2) border-edge card-fade transition-colors duration-(--dur-fast) hover:border-field-edge @max-lg:items-center @lg:flex-col"
                >
                  <img
                    src={`/yardim/${lang}/${id}.webp`}
                    alt=""
                    loading="lazy"
                    className="aspect-video object-cover object-top @max-lg:ms-3 @max-lg:w-28 @max-lg:shrink-0 @max-lg:rounded-1 @lg:w-full @lg:border-b-(length:--bw-2) @lg:border-edge"
                  />
                  <span className="flex min-w-0 flex-col gap-1 p-3 @lg:p-4">
                    <span id={`${id}-card`} className="font-bold">
                      {t(`sections.${id}.title`)}
                    </span>
                    <span className="line-clamp-2 text-sm text-ink-muted">{t(`sections.${id}.lead`)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  )
}

function Topic({ id, heading: Heading }: { id: HelpTopic; heading: 'h1' | 'h2' }): JSX.Element {
  const { t } = useTranslation('help')
  const lang = useHelpLang()
  const Sub = Heading === 'h1' ? 'h2' : 'h3'
  const index = HELP_TOPICS.indexOf(id)
  const title = t(`sections.${id}.title`)

  return (
    <div className="grid gap-x-7 gap-y-3 @4xl:grid-cols-[15rem_minmax(0,46rem)]">
      <div className="@4xl:sticky @4xl:top-5 @4xl:max-h-[calc(100dvh-2.5rem)] @4xl:self-start @4xl:overflow-y-auto">
        <Link to={OVERVIEW} className="inline-flex min-h-11 items-center gap-2 rounded-pill pe-3 font-semibold text-ink-muted hover:text-ink">
          <Icon name="arrow-left" />
          {t('all')}
        </Link>
        <nav aria-label={t('contents')} className="mt-2 flex flex-col gap-4 @max-4xl:hidden">
          {HELP_GROUPS.map(([group, topics]) => (
            <div key={group}>
              <p className="px-3 pb-1 text-sm font-bold text-ink-muted">{t(`groups.${group}`)}</p>
              <ul>
                {topics.map((topic) => (
                  <li key={topic}>
                    <Link
                      to={{ hash: topic }}
                      aria-current={topic === id ? 'page' : undefined}
                      className="flex min-h-[2.25rem] items-center rounded-1 px-3 py-1.5 text-sm font-semibold hover:bg-hover aria-[current=page]:nav-fade"
                    >
                      {t(`sections.${topic}.title`)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <article id={id} aria-labelledby={`${id}-title`} className="page-step flex min-w-0 flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Heading id={`${id}-title`} className="text-2xl font-extrabold text-balance">
            {title}
          </Heading>
          <p className="text-lg text-ink-muted">
            <UiText>{t(`sections.${id}.lead`)}</UiText>
          </p>
        </div>
        {/* Kapak ekran görüntüsüdür; video yalnız oynatılınca iner. Kaynaklar: video/yardim. */}
        <video
          key={lang}
          src={`/yardim/${lang}/${id}.mp4`}
          poster={`/yardim/${lang}/${id}.webp`}
          aria-label={t('video', { title })}
          controls
          playsInline
          preload="none"
          className="aspect-video w-full rounded-2 border-(length:--bw-2) border-edge"
        />
        <ol className="flex flex-col gap-4">
          {t(`sections.${id}.steps`, { returnObjects: true }).map((step, i) => (
            <li key={step} className="flex gap-3">
              <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-pill bg-accent text-sm font-bold text-on-accent">
                {i + 1}
              </span>
              <p className="min-w-0 pt-1">
                <UiText>{step}</UiText>
              </p>
            </li>
          ))}
        </ol>
        <section aria-labelledby={`${id}-notes`} className="flex flex-col gap-3 rounded-2 border-(length:--bw-2) border-edge card-fade p-5">
          <Sub id={`${id}-notes`} className="flex items-center gap-2 font-bold">
            <Icon name="bulb" />
            {t('notes')}
          </Sub>
          <ul className="flex list-disc flex-col gap-2 ps-5">
            {t(`sections.${id}.notes`, { returnObjects: true }).map((note) => (
              <li key={note}>
                <UiText>{note}</UiText>
              </li>
            ))}
          </ul>
        </section>
        <nav aria-label={t('neighbours')} className="grid gap-3 @lg:grid-cols-2">
          <Neighbour id={HELP_TOPICS[index - 1]} label={t('previous')} className="@max-lg:order-2" />
          <Neighbour id={HELP_TOPICS[index + 1]} label={t('next')} className="@lg:col-start-2 @lg:text-end" />
        </nav>
      </article>
    </div>
  )
}

function Neighbour({ id, label, className }: { id: HelpTopic | undefined; label: string; className: string }): JSX.Element | null {
  const { t } = useTranslation('help')
  if (id === undefined) return null
  return (
    <Link
      to={{ hash: id }}
      className={`flex flex-col rounded-2 border-(length:--bw-2) border-edge px-4 py-3 transition-colors duration-(--dur-fast) hover:bg-hover ${className}`}
    >
      <span className="text-sm text-ink-muted">{label}</span>
      <span className="font-bold">{t(`sections.${id}.title`)}</span>
    </Link>
  )
}
