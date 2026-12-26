import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { HostState } from '@/api/types'
import { competitionKeys, listAllCompetitions } from '@/features/studio/competitionApi'
import { errorText } from '@/features/studio/errorText'
import { useExploreQuiz } from '@/features/studio/exploreApi'
import { PageTitle } from '@/features/studio/PageTitle'
import { listAllQuizzes, studioKeys } from '@/features/studio/studioApi'
import { resolveText } from '@/features/studio/studioLogic'
import { btnPrimary, btnSecondary, errorCls, headingCls, helpCls, inputCls, labelCls } from '@/features/studio/ui'
import { useFitScale } from '@/hooks/useFitScale'
import { useHostState } from '@/hooks/useLiveState'
import { currentLanguage } from '@/i18n'

import { endDemo, startDemo, type DemoRun, type DemoSource } from './demoApi'
import { Phones } from './Phones'
import { useBots } from './useBots'

const frameCls = 'w-full rounded-2 border-(length:--bw-2) border-edge bg-paper'
/** Yarışma ekranı gerçek salon boyutunda çizilir, kutuya küçültülür. */
const W = 1920
const H = 1080

/** Rota: /studio/demo — canlı demo (PC S52): kumanda, yarışma ekranı ve sahte telefonlar tek sayfada. */
export default function DemoPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const [run, setRun] = useState<DemoRun | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // Demo sayfayla yaşar: bitirince, başka sayfaya geçince ya da sekme kapanınca silinir.
  useEffect(() => {
    if (run === null) return undefined
    const end = (): void => {
      endDemo(run.gameId)
    }
    window.addEventListener('pagehide', end)
    return () => {
      window.removeEventListener('pagehide', end)
      end()
    }
  }, [run])

  // Seçim adres çubuğundadır: kart menüsü ve "Oyna" penceresi buraya seçili gelir.
  const [params, setParams] = useSearchParams()
  const quizzes = useQuery({ queryKey: studioKeys.allQuizzes(), queryFn: listAllQuizzes, retry: false })
  const competitions = useQuery({ queryKey: competitionKeys.listAll(), queryFn: listAllCompetitions, retry: false })
  // Keşfet'ten gelindiyse o quiz de seçenektir; hesaba eklenmeden denenir (X10).
  const exploreParam = params.get('explore') ?? ''
  const explored = useExploreQuiz(exploreParam)
  const loading = quizzes.isPending || competitions.isPending || (exploreParam !== '' && explored.isPending)
  const listError = quizzes.error ?? competitions.error ?? explored.error
  const exploreId = explored.data?.id
  const quizId = quizzes.data?.find((q) => q.id === params.get('quiz'))?.id
  const competitionId = competitions.data?.find((c) => c.id === params.get('competition'))?.id
  const source: DemoSource = exploreId !== undefined ? { quiz_id: exploreId } : quizId !== undefined ? { quiz_id: quizId } : competitionId !== undefined ? { competition_id: competitionId } : null
  const title = (item: { title: Parameters<typeof resolveText>[0] }): string => resolveText(item.title, [i18n.language, 'tr', 'en'])

  const start = async (): Promise<void> => {
    setPending(true)
    setError(null)
    setClosed(false)
    try {
      const next = await startDemo(currentLanguage(i18n), source)
      if (alive.current) setRun(next)
      else endDemo(next.gameId)
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 max-md:basis-full">
          <PageTitle>{t('demo.title')}</PageTitle>
        </div>
        {run !== null && (
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              setRun(null)
            }}
          >
            {t('demo.end')}
          </button>
        )}
      </div>
      {run === null ? (
        <div className="flex max-w-[65ch] flex-col items-start gap-4">
          {closed && (
            <p role="status" className="font-semibold">
              {t('demo.closed')}
            </p>
          )}
          <p>{t('demo.intro')}</p>
          <p className={helpCls}>{t('demo.trace')}</p>
          <div className="flex w-full max-w-md flex-col gap-1">
            <label htmlFor="demo-source" className={labelCls}>
              {t('demo.source')}
            </label>
            <select
              id="demo-source"
              className={inputCls}
              disabled={loading || pending}
              value={exploreId !== undefined ? `explore=${exploreId}` : quizId !== undefined ? `quiz=${quizId}` : competitionId !== undefined ? `competition=${competitionId}` : ''}
              onChange={(e) => {
                setError(null)
                setParams(e.target.value, { replace: true })
              }}
            >
              <option value="">{loading ? t('status.loading') : t('demo.ready_made')}</option>
              {explored.data !== undefined && (
                <optgroup label={t('demo.explore_source')}>
                  <option value={`explore=${explored.data.id}`}>{title(explored.data) || t('quizzes.untitled')}</option>
                </optgroup>
              )}
              {quizzes.data !== undefined && quizzes.data.length > 0 && (
                <optgroup label={t('nav.quizzes')}>
                  {quizzes.data.map((q) => (
                    <option key={q.id} value={`quiz=${q.id}`}>
                      {title(q) || t('quizzes.untitled')}
                    </option>
                  ))}
                </optgroup>
              )}
              {competitions.data !== undefined && competitions.data.length > 0 && (
                <optgroup label={t('nav.competitions')}>
                  {competitions.data.map((c) => (
                    <option key={c.id} value={`competition=${c.id}`}>
                      {title(c) || t('competitions.untitled')}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {listError !== null && (
              <p role="alert" className={errorCls}>
                {errorText(i18n, isApiError(listError) ? listError.code : 'unknown')}
              </p>
            )}
            <p className={helpCls}>{t('demo.real_phone')}</p>
          </div>
          <button type="button" className={btnPrimary} disabled={loading || pending} onClick={() => void start()}>
            {pending ? t('demo.starting') : t('demo.start')}
          </button>
          {error !== null && (
            <div role="alert" className="flex flex-col items-start gap-2">
              <p className={errorCls}>{errorText(i18n, error)}</p>
              {source !== null && exploreId === undefined && (
                <Link to={quizId !== undefined ? `/studio/quizzes/${quizId}` : `/studio/competitions/${competitionId ?? ''}`} className={btnSecondary}>
                  {t(quizId !== undefined ? 'demo.edit_quiz' : 'demo.edit_competition')}
                </Link>
              )}
            </div>
          )}
        </div>
      ) : (
        <DemoStage
          key={run.gameId}
          run={run}
          onClosed={() => {
            setClosed(true)
            setRun(null)
          }}
        />
      )}
    </div>
  )
}

function DemoStage({ run, onClosed }: { run: DemoRun; onClosed: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const live = useHostState()
  // Önbellekte önceki demonun durumu kalmış olabilir.
  const state: HostState | undefined = live.data?.game.id === run.gameId ? live.data : undefined
  const [names] = useState(() => t<'demo.teams', { returnObjects: true }, string[]>('demo.teams', { returnObjects: true }))
  useBots(state, run.bots, names)
  const box = useRef<HTMLDivElement>(null)
  const scale = useFitScale(box, W)

  const { revoked } = live
  const closed = useRef(onClosed)
  useEffect(() => {
    closed.current = onClosed
  })
  useEffect(() => {
    if (revoked) closed.current()
  }, [revoked])

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section aria-labelledby="demo-host" className="flex min-w-0 flex-col gap-2 max-lg:order-2">
        <h2 id="demo-host" className={headingCls}>
          {t('demo.host')}
        </h2>
        <iframe src={`/host/${encodeURIComponent(run.gameId)}`} title={t('demo.host')} className={`${frameCls} h-130 lg:h-[max(32.5rem,calc(100dvh-10.5rem))]`} />
      </section>
      {/* Telefonda yarışma ekranı üstte sabit kalır, kumanda altında, telefonlar en sonda. */}
      <div className="flex min-w-0 flex-col gap-4 max-lg:contents">
        <section aria-labelledby="demo-display" className="flex min-w-0 flex-col gap-2 max-lg:sticky max-lg:top-0 max-lg:order-1 max-lg:bg-paper max-lg:pb-2">
          <h2 id="demo-display" className={headingCls}>
            {t('demo.display')}
          </h2>
          <div ref={box} className={`${frameCls} relative aspect-video overflow-hidden`}>
            <iframe
              src={run.displaySrc}
              title={t('demo.display')}
              allow="autoplay"
              className="absolute top-0 left-0 border-0"
              style={{ width: W, height: H, transform: `scale(${String(scale)})`, transformOrigin: '0 0' }}
            />
          </div>
        </section>
        <Phones state={state} />
      </div>
    </div>
  )
}
