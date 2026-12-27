import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { NoticePage } from '@/components/NoticePage'
import { FALLBACK_POLL_MS } from '@/hooks/useLiveState'

interface StampProps {
  symbol: string
  /** Eğik (−4°) damga yalnız iptal/kapanış damgalarında kullanılır (DESIGN §5.1.4). */
  tilt?: boolean
}

/** 8 rem daire içinde simge: iptal/hata/oturum yok damgası. */
function Stamp({ symbol, tilt = true }: StampProps): JSX.Element {
  return (
    <div
      aria-hidden="true"
      className={`${tilt ? 'd-stamp-tilt' : 'd-stamp'} flex size-[8rem] items-center justify-center rounded-pill border-[length:var(--bw-3)] border-accent font-mono text-[4.5rem] leading-none font-semibold text-accent`}
    >
      {symbol}
    </div>
  )
}

interface FullNoticeProps {
  symbol: string
  title: string
  hint?: string
  tilt?: boolean
  children?: ReactNode
}

function FullNotice({ symbol, title, hint, tilt, children }: FullNoticeProps): JSX.Element {
  return (
    <main className="flex h-dvh w-screen flex-col items-center justify-center gap-6 bg-paper px-(--safe-x) py-(--safe-y) text-center text-ink">
      <Stamp symbol={symbol} tilt={tilt ?? true} />
      <h1 className="max-w-[90rem] text-d-title leading-[1.05] font-title font-extrabold [font-stretch:118%]">{title}</h1>
      {hint !== undefined && <p className="max-w-[80rem] text-d-meta text-ink-muted">{hint}</p>}
      {children}
    </main>
  )
}

/** Anahtar yok / geçersiz / iptal edilmiş (`revoked`): ekran kimlik doğrulayamaz (DESIGN §5.1.9). */
export function SessionLost(): JSX.Element {
  const { t } = useTranslation('display')
  return (
    <NoticePage title={t('lost.title')}>
      <p>{t('lost.hint')}</p>
    </NoticePage>
  )
}

/** Sunucu hatası: teknik ayrıntı gösterilmez (iç hata istemciye gitmez). */
export function ServerProblem(): JSX.Element {
  const { t } = useTranslation('display')
  return (
    <NoticePage title={t('problem.title')}>
      <p>{t('problem.hint')}</p>
    </NoticePage>
  )
}

/** Oturum iptal edildi (`aborted`): puan/sıralama gösterilmez. */
export function Aborted(): JSX.Element {
  const { t } = useTranslation('display')
  return <FullNotice symbol="✕" title={t('aborted.title')} hint={t('aborted.hint')} />
}

/** Yükleniyor: durağan pul iskeleti (kayan/parlayan yok). */
export function DisplayLoading(): JSX.Element {
  const { t } = useTranslation('display')
  return (
    <main
      aria-busy="true"
      className="flex h-dvh w-screen flex-col gap-6 bg-paper px-(--safe-x) py-(--safe-y) text-ink"
    >
      <h1 className="sr-only">{t('loading')}</h1>
      <div role="status" className="sr-only">
        {t('loading')}
      </div>
      <div aria-hidden="true" className="h-[4.5rem] w-[24rem] rounded-2 bg-paper-2" />
      <div aria-hidden="true" className="h-[20rem] w-full rounded-2 bg-paper-2" />
      <div aria-hidden="true" className="grid flex-1 grid-cols-2 gap-6">
        <div className="rounded-2 bg-paper-2" />
        <div className="rounded-2 bg-paper-2" />
        <div className="rounded-2 bg-paper-2" />
        <div className="rounded-2 bg-paper-2" />
      </div>
    </main>
  )
}

/** `useLiveState` kopukken durum ucunu bu aralıkla yoklar; deneme sayacı da aynı ritimde. */
const RETRY_INTERVAL_MS = FALLBACK_POLL_MS

/** Display'in kendi akışı koptu: solan içerik üstünde tam genişlik bant. Doğru cevap burada hiç yok. */
export function OfflineBanner(): JSX.Element {
  const { t } = useTranslation('display')
  // Bant yalnız kopukken bağlı kalır; sayaç her bağlanma denemesi aralığında artar (kendi içinde sayılır).
  const [attempt, setAttempt] = useState(1)
  useEffect(() => {
    const timer = setInterval(() => {
      setAttempt((n) => n + 1)
    }, RETRY_INTERVAL_MS)
    return () => {
      clearInterval(timer)
    }
  }, [])
  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-(--z-lock) flex h-[7rem] items-center justify-center bg-warn px-(--safe-x) font-mono text-[3rem] font-semibold text-on-status uppercase"
    >
      <span>{t('offline.banner')}</span>
      <span aria-hidden="true" className="ml-8 tabular-nums">
        {t('offline.attempt', { count: attempt })}
      </span>
    </div>
  )
}

/** `host_connected: false`: içeriği örtmeyen küçük gösterge; süre ve durum değişmez. Alt kenar payında durur, yer kaplamaz: çıkınca sahne küçülmez. */
export function HostWaitingChip(): JSX.Element {
  const { t } = useTranslation('display')
  return (
    <div
      role="status"
      className="absolute inset-x-0 bottom-0 flex h-(--safe-y) items-center justify-center"
    >
      <span className="d-chip h-[3.125rem] py-0!" data-tone="warn">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[2rem]" focusable="false">
          <rect x="6" y="4" width="4" height="16" fill="currentColor" />
          <rect x="14" y="4" width="4" height="16" fill="currentColor" />
        </svg>
        {t('host_waiting')}
      </span>
    </div>
  )
}

/** İptal edilen sorunun içeriği display'e gitmez; içeriksiz sayfa (PC §5.1). */
export function VoidedQuestion(): JSX.Element {
  const { t } = useTranslation('display')
  return (
    <div className="flex flex-1 items-center justify-center">
      <h1 className="d-stamp-tilt rounded-2 border-[length:var(--bw-3)] border-accent px-8 py-5 text-d-title leading-none font-title font-extrabold text-accent uppercase [font-stretch:118%]">
        {t('state.void')}
      </h1>
    </div>
  )
}
