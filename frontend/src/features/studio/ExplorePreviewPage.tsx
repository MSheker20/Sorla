import { useQuery } from '@tanstack/react-query'
import { Fragment, useState, type CSSProperties, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { ExploreAnswer, ExploreQuestion, ExploreQuiz, ExploreSlide, ExploreVideo, LocalizedText } from '@/api/types'
import { Icon } from '@/components/Icon'
import { RichText } from '@/components/RichText'
import { formatDecimal } from '@/lib/decimal'
import { safeAssetUrl } from '@/lib/theme'

import { AudioPlayer } from './AudioPlayer'
import { CopyDialog } from './CopyDialog'
import { ErrorAlert } from './ErrorAlert'
import { localeNames } from './errorText'
import { exploreKeys, getExploreAnswers, useExploreQuiz } from './exploreApi'
import { ExploreClosed } from './ExplorePage'
import { LoadFailed } from './LoadFailed'
import { ModerationButtons, type ModeratedQuiz } from './Moderation'
import { PageHeader } from './PageHeader'
import { QuizCover } from './QuizCard'
import { ReportDialog } from './ReportDialog'
import { resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, headingCls, linkCls, panelCls } from './ui'
import { useMe } from './useMe'
import { useThemeLook } from './useThemeLook'

/** Rota: /studio/explore/:quizId — salt okunur önizleme; cevaplar yalnız istenince gelir (docs/EXPLORE.md, X7). */
export default function ExplorePreviewPage(): JSX.Element {
  const { t } = useTranslation('studio')
  const { quizId = '' } = useParams()
  const quiz = useExploreQuiz(quizId)
  const closed = useMe().data?.capabilities?.explore === false
  if (closed || (isApiError(quiz.error) && quiz.error.code === 'capability_disabled')) return <ExploreClosed />
  if (isApiError(quiz.error) && quiz.error.status === 404) {
    return (
      <div className="flex flex-col items-start gap-4">
        {/* İşlemden sonra açan düğme yok olur; odak başlıkta sürer. */}
        <h1 tabIndex={-1} ref={(el) => { el?.focus() }} className="text-xl font-extrabold">{t('explore.gone')}</h1>
        <Link to="/studio/explore" className={btnSecondary}>
          {t('explore.back')}
        </Link>
      </div>
    )
  }
  if (quiz.data !== undefined) return <Preview key={quiz.data.id} quiz={quiz.data} />
  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <PageHeader title={t('nav.explore')} back="/studio/explore" backLabel={t('explore.back')} />
      {quiz.isError ? (
        <LoadFailed error={quiz.error} retry={() => void quiz.refetch()} />
      ) : (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
    </div>
  )
}

function Preview({ quiz: q }: { quiz: ExploreQuiz }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const look = useThemeLook(q.theme_id)
  const [dialog, setDialog] = useState<'copy' | 'copy_selected' | 'report' | null>(null)
  const text = (v: LocalizedText): string => resolveText(v, [i18n.language, q.default_locale])
  const title = text(q.title) || t('quizzes.untitled')
  const description = text(q.description)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  // Seçim quizin sorularına göre okunur: önizleme tazelenince silinmiş soru gönderilmez.
  const chosen = q.questions.filter((x) => selected.has(x.id)).map((x) => x.id)
  const wide = 'max-sm:flex-auto max-sm:whitespace-nowrap'
  const rows: [string, string][] = [
    [t('explore.category_label'), t(`explore.category.${q.category}`)],
    [t('explore.audience_label'), t(`explore.audience.${q.audience}`)],
    [t('explore.theme'), look.name],
    [t('explore.added_by'), t('explore.accounts', { count: q.copy_count })],
  ]
  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <PageHeader
        title={title}
        back="/studio/explore"
        backLabel={t('explore.back')}
        morph={`explore-${q.id}`}
        stacked
        sub={
          <>
            {q.account_name} · {t('quizzes.questions', { count: q.question_count })} · {localeNames(i18n, q.content_locales)}
            {q.mine && <strong> · {t('explore.your_quiz')}</strong>}
          </>
        }
      >
        <Link to={`/studio/demo?${q.mine ? 'quiz' : 'explore'}=${q.id}`} className={`${btnSecondary} ${wide}`}>
          <Icon name="bulb" />
          {t('demo.try')}
        </Link>
        {q.mine ? (
          <Link to={`/studio/quizzes/${q.id}/settings`} className={`${btnSecondary} ${wide}`}>
            <Icon name="settings" />
            {t('explore.sharing_settings')}
          </Link>
        ) : (
          <button
            type="button"
            className={`${btnPrimary} ${wide}`}
            onClick={() => {
              setDialog('copy')
            }}
          >
            <Icon name="plus" />
            {t('explore.add')}
          </button>
        )}
      </PageHeader>

      <section aria-label={t('explore.info')} className={`${panelCls} grid items-start gap-6 max-sm:gap-4 sm:grid-cols-[minmax(0,17.5rem)_minmax(0,1fr)]`} style={{ '--tint': look.tint } as CSSProperties}>
        <div className="rounded-1">
          <QuizCover item={q} />
        </div>
        <div className="flex flex-col items-start gap-3">
          {description !== '' && <p className="wrap-anywhere whitespace-pre-line">{description}</p>}
          <dl className="grid grid-cols-[max-content_1fr] gap-x-8 gap-y-2 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-muted">{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          {!q.mine && (
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setDialog('report')
              }}
            >
              <Icon name="flag" />
              {t('explore.report.button')}
            </button>
          )}
        </div>
      </section>

      <StaffActions quiz={{ id: q.id, title, account_name: q.account_name, confirm_title: resolveText(q.title, [q.default_locale]) }} />

      <Questions quiz={q} selected={selected} onSelect={setSelected} />

      {chosen.length > 0 && (
        <div className="sticky bottom-5 z-(--z-sticky) flex items-center gap-2 self-center rounded-pill border-(length:--bw-2) border-edge bg-paper py-1.5 pr-1.5 pl-5 whitespace-nowrap shadow-(--shadow-stamp) max-md:bottom-[calc(--spacing(19)+var(--safe-b))] max-sm:justify-between max-sm:self-stretch max-sm:pl-4">
          <span role="status" className="text-sm font-bold">
            {t('explore.selected', { count: chosen.length })}
          </span>
          <button
            type="button"
            className={`${btnSecondary} border-transparent max-sm:px-2`}
            onClick={() => {
              setSelected(new Set())
              document.getElementById('explore-select-all')?.focus()
            }}
          >
            {t('explore.unselect')}
          </button>
          <button
            type="button"
            className={btnPrimary}
            onClick={() => {
              setDialog('copy_selected')
            }}
          >
            {t('explore.add')}
          </button>
        </div>
      )}
      {(dialog === 'copy' || dialog === 'copy_selected') && (
        <CopyDialog
          quiz={q}
          title={title}
          {...(dialog === 'copy_selected' && { questionIds: chosen })}
          onClose={() => {
            setDialog(null)
          }}
        />
      )}
      {dialog === 'report' && (
        <ReportDialog
          quizId={q.id}
          onClose={() => {
            setDialog(null)
          }}
        />
      )}
    </div>
  )
}

/** Moderatör ve site sahibinin işlemleri; bildirim olmadan da kaldırabilirler (X25). */
function StaffActions({ quiz }: { quiz: ModeratedQuiz }): JSX.Element | null {
  const { t } = useTranslation('studio')
  const me = useMe().data
  const owner = me?.is_platform_owner === true
  if (!owner && me?.duty !== 'moderator') return null
  return (
    <section aria-labelledby="explore-staff" className={`${panelCls} flex flex-wrap items-center gap-3`}>
      <h2 id="explore-staff" className={`${headingCls} flex-1 max-sm:basis-full`}>
        {t(owner ? 'moderation.owner_actions' : 'moderation.moderator_actions')}
      </h2>
      <ModerationButtons quiz={quiz} actions={owner ? ['remove', 'delete'] : ['remove']} />
    </section>
  )
}

/** Sorular ve ara slaytlar; kişinin kendi quizinde seçim kutusu çizilmez. */
function Questions({ quiz: q, selected, onSelect }: { quiz: ExploreQuiz; selected: ReadonlySet<string>; onSelect: (ids: ReadonlySet<string>) => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const [shown, setShown] = useState(false)
  const answers = useQuery({ queryKey: exploreKeys.answers(q.id), queryFn: () => getExploreAnswers(q.id), retry: false, enabled: shown })
  const all = q.questions.length > 0 && q.questions.every((x) => selected.has(x.id))
  return (
    <section aria-labelledby="explore-questions" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="explore-questions" className="text-lg font-bold">
          {t('explore.questions')}
        </h2>
        <button
          type="button"
          className={`${btnSecondary} aria-pressed:border-transparent aria-pressed:bg-ink aria-pressed:text-paper`}
          aria-pressed={shown}
          onClick={() => {
            setShown(!shown)
          }}
        >
          <Icon name="eye" />
          {t('explore.show_answers')}
        </button>
      </div>
      <ErrorAlert error={shown ? answers.error : null} />
      {!q.mine && (
        <label className="flex min-h-11 items-center gap-3 self-start text-sm font-bold">
          <input
            id="explore-select-all"
            type="checkbox"
            className="size-5 accent-accent"
            checked={all}
            onChange={() => {
              onSelect(new Set(all ? [] : q.questions.map((x) => x.id)))
            }}
          />
          {t('explore.select_all')}
        </label>
      )}
      <QuestionList
        quiz={q}
        answers={shown ? answers.data : undefined}
        select={
          q.mine
            ? undefined
            : (x, n) => (
                <input
                  type="checkbox"
                  aria-label={t('explore.select_question', { n })}
                  className="mt-0.5 size-5 shrink-0 accent-accent"
                  checked={selected.has(x.id)}
                  onChange={() => {
                    const next = new Set(selected)
                    if (!next.delete(x.id)) next.add(x.id)
                    onSelect(next)
                  }}
                />
              )
        }
      />
    </section>
  )
}

type Content = Pick<ExploreQuiz, 'questions' | 'slides' | 'default_locale'>

/** Salt okunur soru listesi; ara slaytlar yerlerinde görünür. Kaldırılmış quizin incelemesi de bunu kullanır. */
export function QuestionList({ quiz: q, answers, select }: { quiz: Content; answers: readonly ExploreAnswer[] | undefined; select?: ((question: ExploreQuestion, n: number) => ReactNode) | undefined }): JSX.Element {
  const { i18n } = useTranslation('studio')
  const text = (v: LocalizedText): string => resolveText(v, [i18n.language, q.default_locale])
  const slides = (after: string | null): JSX.Element[] =>
    q.slides.filter((s) => s.after_question_id === after).map((s) => <SlideRow key={s.id} slide={s} title={text(s.title)} />)
  return (
    <ol className="flex flex-col divide-y divide-line border-t-(length:--bw-1) border-line">
      {slides(null)}
      {q.questions.map((x, i) => (
        <Fragment key={x.id}>
          <li className="flex gap-3.5 py-4.5">
            {select?.(x, i + 1)}
            <QuestionBody question={x} n={i + 1} answer={answers?.find((a) => a.question_id === x.id)} text={text} />
          </li>
          {slides(x.id)}
        </Fragment>
      ))}
    </ol>
  )
}

function QuestionBody({ question: x, n, answer, text }: { question: ExploreQuestion; n: number; answer: ExploreAnswer | undefined; text: (v: LocalizedText) => string }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const passage = text(x.passage)
  const explanation = answer === undefined ? '' : text(answer.explanation)
  const meta = [t('explore.seconds', { n: x.time_limit_sec }), t('explore.points', { count: x.points })]
  if (x.type === 'numeric') meta.unshift(t('question.types.numeric'))
  if (x.type === 'versus') meta.splice(0, 2, t('question.types.versus'))
  const tile = 'flex min-h-11 flex-wrap items-center gap-2.5 rounded-1 border-(length:--bw-2) bg-paper py-1.5 pr-3 pl-2 text-sm'
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 wrap-anywhere">
      <div>
        <h3 className="font-bold">
          {n}. <RichText text={text(x.text)} />
        </h3>
        <p className="text-sm text-ink-muted">{meta.join(' · ')}</p>
      </div>
      {passage !== '' && (
        <p className="border-l-(length:--bw-2) border-edge pl-3 text-sm whitespace-pre-line">
          <RichText text={passage} />
        </p>
      )}
      <Media image={x.image_url} video={x.video} />
      {x.audio_url !== null && <AudioPlayer url={x.audio_url} label={t('explore.question_audio', { n })} />}
      {x.options.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {x.options.map((o, i) => {
            const letter = 'ABCDEF'[i] ?? ''
            const correct = answer?.correct_option_ids.includes(o.id) === true
            return (
              <li key={o.id} className={`${tile} ${correct ? 'border-ok' : 'border-edge'}`}>
                <span data-opt={i} aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-1 bg-(--opt-color) font-bold text-(--opt-on)">
                  {letter}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="sr-only">{letter}: </span>
                  <RichText text={text(o.text)} />
                </span>
                {correct && (
                  <strong className="flex items-center gap-1 text-ok">
                    <Icon name="check" className="size-4.5" />
                    {t('explore.correct')}
                  </strong>
                )}
                {o.audio_url !== null && <AudioPlayer url={o.audio_url} label={t('explore.option_audio', { letter })} className="w-full" />}
              </li>
            )
          })}
        </ul>
      )}
      {x.entries !== undefined && x.entries.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {x.entries.map((entry) => {
            const image = safeAssetUrl(entry.image_url)
            return (
              <li key={entry.id} className={`${tile} border-edge`}>
                {image !== null && <img src={image} alt="" loading="lazy" className="h-9 w-14 rounded-1 object-cover" />}
                {text(entry.text)}
              </li>
            )
          })}
        </ul>
      )}
      {answer?.correct_value != null && <p className="text-sm font-bold text-ok">{t('explore.answer', { value: formatDecimal(answer.correct_value, i18n.language) })}</p>}
      {explanation !== '' && <p className="text-sm">{t('explore.explanation', { text: explanation })}</p>}
    </div>
  )
}

function SlideRow({ slide, title }: { slide: ExploreSlide; title: string }): JSX.Element {
  const { t } = useTranslation('studio')
  return (
    <li className="flex flex-col gap-2 py-4.5 wrap-anywhere">
      <p className={headingCls}>
        <span className="text-ink-muted">{t('slide.label')}</span> {title}
      </p>
      <Media image={slide.image_url} video={slide.video} />
    </li>
  )
}

/** Video gömülmez, YouTube'da açılır: önizlemede onlarca oynatıcı yüklenmesin. */
function Media({ image, video }: { image: string | null; video: ExploreVideo | null }): JSX.Element | null {
  const { t } = useTranslation('studio')
  const src = safeAssetUrl(image)
  if (src === null && video === null) return null
  return (
    <div className="flex flex-col items-start gap-2">
      {src !== null && <img src={src} alt={t('question.image')} loading="lazy" className="max-h-56 max-w-full rounded-1 object-contain" />}
      {video !== null && (
        <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}&t=${String(video.start_sec ?? 0)}s`} target="_blank" rel="noreferrer" className={`${linkCls} text-sm`}>
          {t('explore.video')}
        </a>
      )}
    </div>
  )
}
