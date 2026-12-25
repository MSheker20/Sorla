import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import type { Question } from '@/api/types'
import { Dialog } from '@/components/Dialog'
import { Icon } from '@/components/Icon'

import { errorText } from './errorText'
import { OpenGameChoice } from './OpenGameChoice'
import { ReadinessList } from './ReadinessList'
import { finishGame, getQuiz, getReadiness, handOffToHost, listQuestions, listThemes, openGame, studioKeys } from './studioApi'
import { quizMinutes, resolveText } from './studioLogic'
import { themeLook, themeSegment } from './themeCatalog'
import { btnIcon, btnPrimary, btnSecondary, errorCls } from './ui'

/** Hızlı oyun (DESIGN §5.4): hazırlık sorunlarını gösterir, başarıda host paneline geçer. */
export function PlayDialog({ quizId, onClose }: { quizId: string; onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const navigate = useNavigate()
  const qc = useQueryClient()
  const requestId = useRef(crypto.randomUUID())
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{ code: string; gameId: string | null } | null>(null)
  const submitting = useRef(false)

  const readyQ = useQuery({
    queryKey: studioKeys.readiness(quizId),
    queryFn: () => getReadiness(quizId),
    retry: false,
  })

  const canStart = readyQ.isSuccess && readyQ.data.ready && readyQ.data.problems.length === 0 && !pending

  const quizQ = useQuery({ queryKey: studioKeys.quiz(quizId), queryFn: () => getQuiz(quizId), retry: false })
  const questionsQ = useQuery({ queryKey: studioKeys.questions(quizId), queryFn: () => listQuestions(quizId), retry: false })
  const themesQ = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })
  const quiz = quizQ.data
  const questions = questionsQ.data ?? []
  const looks = questions.map((q) => {
    const id = q.theme_id ?? quiz?.theme_id ?? null
    return { id, ...themeLook(i18n, themesQ.data?.find((th) => th.id === id)) }
  })
  const themes = [...new Map(looks.map((l) => [l.id, l])).values()]
  const quizLook = themeLook(i18n, themesQ.data?.find((th) => th.id === quiz?.theme_id))
  const tint = themes[0]?.tint ?? quizLook.tint

  // Soru ya da şık eksikleri tek satırda toplanır; kalan sorunlar (soru yok, quiz adı eksik) olduğu gibi listelenir.
  const indexOf = (id: string): number => questions.findIndex((q: Question) => q.id === id || q.options.some((o) => o.id === id))
  const problems = readyQ.data?.problems ?? []
  const incomplete = [...new Set(problems.map((p) => indexOf(p.ref_id)).filter((i) => i >= 0))].sort((x, y) => x - y)
  const firstBad = incomplete[0]
  const others = problems.filter((p) => indexOf(p.ref_id) < 0)
  const warnings = readyQ.data?.warnings ?? []

  const enter = async (gameId: string, token: string | null): Promise<void> => {
    const path = await handOffToHost(gameId, token)
    await qc.invalidateQueries({ queryKey: studioKeys.quizzes() })
    void navigate(path)
  }

  const submit = async (e?: SyntheticEvent): Promise<void> => {
    e?.preventDefault()
    if (!canStart || submitting.current) return
    submitting.current = true
    setPending(true)
    setError(null)
    try {
      const res = await openGame(quizId, { request_id: requestId.current })
      await enter(res.game.id, res.host_token)
    } catch (err) {
      if (isApiError(err)) {
        const gid = err.details?.game_id
        setError({ code: err.code, gameId: typeof gid === 'string' ? gid : null })
      } else setError({ code: 'unknown', gameId: null })
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  // Açık oyunu (oturumu dahil) bitirip yeni oyunu aynı tıklamada açar.
  const closeAndStart = async (gameId: string): Promise<void> => {
    setPending(true)
    try {
      await finishGame(gameId)
    } catch (err) {
      setError({ code: isApiError(err) ? err.code : 'unknown', gameId: null })
      setPending(false)
      return
    }
    requestId.current = crypto.randomUUID()
    setPending(false)
    await submit()
  }

  const goOpen = async (gameId: string): Promise<void> => {
    setPending(true)
    try {
      await enter(gameId, null)
    } catch (err) {
      setError({ code: isApiError(err) ? err.code : 'unknown', gameId: null })
      setPending(false)
    }
  }

  return (
    <Dialog
      title={t('play.title')}
      onClose={onClose}
      className="max-w-140"
      hero={
        <div
          className="relative shrink-0 px-6 pt-6 pb-5"
          style={{
            background: `radial-gradient(90% 130% at 12% 0, color-mix(in oklab, ${tint} 46%, var(--c-paper)), transparent), radial-gradient(70% 110% at 100% 0, color-mix(in oklab, ${themes[1]?.tint ?? tint} 34%, var(--c-paper)), transparent)`,
          }}
        >
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm">{t('play.title')}</p>
              <h2 className="text-2xl leading-tight font-extrabold wrap-anywhere">
                {quiz === undefined ? ' ' : resolveText(quiz.title, [i18n.language, quiz.default_locale]) || t('quizzes.untitled')}
              </h2>
            </div>
            <button type="button" className={`${btnIcon} shrink-0 bg-paper`} aria-label={t('common.close')} onClick={onClose}>
              <Icon name="x" />
            </button>
          </div>
          {looks.length > 0 && (
            <div role="img" aria-label={`${t('nav.themes')}: ${themes.map((l) => l.name).join(', ')}`} className="mt-4 flex gap-1 overflow-hidden">
              {looks.map((l, i) => (
                <span
                  key={i}
                  className="h-6.5 min-w-1.5 flex-1 rounded-[7px] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-ink)_16%,transparent)]"
                  style={{ background: themeSegment(l.colors) }}
                />
              ))}
            </div>
          )}
        </div>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-3 px-6 pb-6"
        onSubmit={(e) => {
          void submit(e)
        }}
      >
        {questions.length > 0 && (
          <dl className="mb-2 grid grid-cols-3 gap-2">
            {[
              [String(questions.length), t('play.fact_questions', { count: questions.length })],
              [t('play.minutes', { n: quizMinutes(questions) }), t('play.fact_duration')],
              [String(themes.length), t('play.fact_themes', { count: themes.length })],
            ].map(([value, label]) => (
              <div key={label} className="flex flex-col-reverse justify-end rounded-1 bg-field px-3 py-3">
                <dt className="text-sm text-ink-muted">{label}</dt>
                <dd className="text-xl leading-tight font-extrabold whitespace-nowrap">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {readyQ.isPending && <p role="status">{t('status.loading')}</p>}
        {readyQ.isError && (
          <p role="alert" className={errorCls}>
            {errorText(i18n, isApiError(readyQ.error) ? readyQ.error.code : 'unknown')}
          </p>
        )}
        {firstBad !== undefined && (
          <p className="flex min-h-11 items-center gap-2.5 font-semibold text-warn">
            <Icon name="alert-triangle" />
            <span className="flex-1">{t('play.incomplete', { count: incomplete.length, n: firstBad + 1 })}</span>
            <Link to={`/studio/quizzes/${quizId}`} state={{ question: questions[firstBad]?.id }} className={btnSecondary} onClick={onClose}>
              {t('play.go_question')}
            </Link>
          </p>
        )}
        {readyQ.isSuccess && problems.length === 0 && (
          <p className="flex min-h-11 items-center gap-2.5 font-semibold text-ok">
            <Icon name="circle-check" />
            {t('play.all_ready')}
          </p>
        )}
        {others.length > 0 && <ReadinessList problems={others} warnings={[]} />}
        {warnings.length > 0 && (
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-warn">{t('readiness.warnings_title', { count: warnings.length })}</summary>
            <ReadinessList problems={[]} warnings={warnings} />
          </details>
        )}
        {quiz?.players_enabled === true && (
          <p className="flex min-h-11 items-center gap-2.5 text-ink-muted">
            <Icon name="users" />
            {t('play.join_note')}
          </p>
        )}
          <div aria-live="assertive">
            {error !== null && (
              <div role="alert" className="flex flex-col items-start gap-2">
                <p className={errorCls}>{errorText(i18n, error.code)}</p>
                {error.code === 'game_open' && error.gameId !== null && (
                  <OpenGameChoice
                    pending={pending}
                    onGo={() => {
                      if (error.gameId !== null) void goOpen(error.gameId)
                    }}
                    onCloseAndStart={() => {
                      if (error.gameId !== null) void closeAndStart(error.gameId)
                    }}
                  />
                )}
              </div>
            )}
          </div>

        <button type="submit" className={`${btnPrimary} mt-2 min-h-14 w-full text-lg`} disabled={!canStart}>
          <Icon name="player-play" className="size-5.5" />
          {pending ? t('play.starting') : t('play.start')}
        </button>
        <Link to={`/studio/demo?quiz=${quizId}`} className={`${btnSecondary} w-full`} onClick={onClose}>
          {t('demo.try')}
        </Link>
      </form>
    </Dialog>
  )
}
