import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { HostState } from '@/api/types'
import { errorText } from '@/features/studio/errorText'
import { PageTitle } from '@/features/studio/PageTitle'
import { btnPrimary, btnSecondary, errorCls, headingCls, helpCls } from '@/features/studio/ui'
import { useFitScale } from '@/hooks/useFitScale'
import { useHostState } from '@/hooks/useLiveState'
import { currentLanguage } from '@/i18n'

import { endDemo, startDemo, type DemoRun } from './demoApi'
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

  const start = async (): Promise<void> => {
    setPending(true)
    setError(null)
    setClosed(false)
    try {
      const next = await startDemo(currentLanguage(i18n))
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
        <div className="flex-1">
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
          <button type="button" className={btnPrimary} disabled={pending} onClick={() => void start()}>
            {pending ? t('demo.starting') : t('demo.start')}
          </button>
          {error !== null && (
            <p role="alert" className={errorCls}>
              {errorText(i18n, error)}
            </p>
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
  useBots(state, names)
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
