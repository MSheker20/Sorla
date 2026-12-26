import { useLayoutEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayState } from '@/api/types'
import { Wordmark } from '@/components/Wordmark'
import { themeLogoUrl } from '@/lib/theme'

import { formatNumber } from './format'

/**
 * Soru geçişi kartı (P-M2): şerit süpürür, kart yerinde durarak şeridin arkasından silinerek açılır, numara
 * damgalanır; ikinci şerit kartı aynı yönde silerek soruyu açar. Dekoratiftir. Zamanlama display.css d-wipe-*.
 */
export function QuestionIntro({ state }: { state: DisplayState }): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const ordinal = state.question?.ordinal ?? state.session?.ordinal ?? 0
  const total = state.question?.total ?? state.session?.total_questions ?? 0
  const logo = themeLogoUrl(state.theme)
  const root = useRef<HTMLDivElement>(null)
  // Sorunun kendi teması varsa stil tören ortasında (kart ekranı örtünce) değişir ve CSS animasyonları baştan başlardı:
  // perde açılıp yeniden kapanmasın diye yeni stilin animasyonları törenin o anına sarılır (gözlemci çizimden önce çalışır).
  useLayoutEffect(() => {
    const start = performance.now()
    const observer = new MutationObserver(() => {
      for (const animation of root.current?.getAnimations({ subtree: true }) ?? []) animation.currentTime = performance.now() - start
    })
    observer.observe(document.documentElement, { attributeFilter: ['data-style'] })
    return () => {
      observer.disconnect()
    }
  }, [])
  return (
    <div ref={root} aria-hidden="true" data-testid="question-intro" className="fixed inset-0 z-(--z-overlay) overflow-hidden">
      {/* Maske kapları şeridin ortasıyla birlikte kayar, içleri ters kayar: kart yerinde durur, kenarı şeride kilitli silinir. */}
      <div className="d-wipe-in absolute inset-y-0 left-[-200vw] w-[300vw] overflow-hidden">
        <div className="d-wipe-in-inner absolute inset-y-0 left-[200vw] w-screen">
          <div className="d-wipe-out absolute inset-y-0 left-0 w-[300vw] overflow-hidden">
            <div className="d-wipe-out-inner absolute inset-y-0 left-0 flex w-screen flex-col items-center justify-center gap-6 bg-paper text-ink">
              {/* Okul logosu varsa o, yoksa Sorla (DESIGN §9.3). */}
              {logo === null ? (
                <Wordmark className="text-[7rem]" />
              ) : (
                <img src={logo} alt="" className="h-[9rem] max-w-[40rem] object-contain" />
              )}
              <p className="mt-6 font-mono text-d-title leading-none font-semibold tracking-[0.1em] text-ink-muted uppercase">
                {t('intro.question')}
              </p>
              <span className="d-intro-num relative font-mono text-[20rem] leading-[0.85] font-semibold tabular-nums">
                {formatNumber(ordinal, i18n.language)}
              </span>
              <p className="font-mono text-d-title leading-none font-semibold text-ink-muted tabular-nums">
                {t('intro.of', { total: formatNumber(total, i18n.language) })}
              </p>
            </div>
          </div>
        </div>
      </div>
      <span className="d-intro-band absolute inset-y-0 left-0 w-[60vw] bg-accent" />
      <span className="d-intro-band d-intro-band-out absolute inset-y-0 left-0 w-[60vw] bg-accent" />
    </div>
  )
}
