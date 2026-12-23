import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

/** Yapımcı imzası; marka gibi çevrilmez (DESIGN §9.3). */
export const SIGNATURE = 'by MSheker'

/** Açık kaynak deposu (AGPL-3.0). */
export const REPO_URL = 'https://github.com/MSheker20/Sorla'

/**
 * Sorla wordmark'ı (DESIGN §9.1, "D3 · Düğme"): kelimenin tamamı basılmaya hazır bir cevap düğmesi,
 * "o" tikli düğme. Boyut font-size ile verilir (className). Ekran okuyucu "Sorla" duyar.
 */
export function Wordmark({ className = '' }: { className?: string }): JSX.Element {
  return (
    <span
      data-logo=""
      className={`inline-flex shrink-0 items-baseline whitespace-nowrap rounded-full bg-accent px-[0.43em] pt-[0.14em] pb-[0.24em] font-logo leading-none font-bold tracking-[-0.01em] text-on-accent shadow-[0_0.1em_0_var(--c-ink)] ${className}`}
    >
      <span className="sr-only">Sorla</span>
      <span aria-hidden="true" className="inline-flex items-baseline">
        s
        <svg viewBox="0 0 64 64" focusable="false" className="mx-[0.03em] size-[0.53em]">
          <circle cx="32" cy="32" r="30" fill="currentColor" />
          <path
            d="M19 33 L28 42 L46 22"
            fill="none"
            stroke="var(--c-accent)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        rla
      </span>
    </span>
  )
}

/** Site simgesi (favicon.svg ile aynı çizim): dar yerde wordmark'ın yerini tutar. */
export function LogoMark({ className = '' }: { className?: string }): JSX.Element {
  return (
    <svg data-logo="" viewBox="0 0 64 62" role="img" aria-label="Sorla" className={`shrink-0 ${className}`}>
      <rect x="2" y="9" width="60" height="51" rx="25.5" fill="var(--c-ink)" />
      <rect x="2" y="4" width="60" height="50" rx="25" fill="var(--c-accent)" />
      <path d="M20 29 L28 37 L44 20" fill="none" stroke="var(--c-on-accent)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** "by MSheker" imza satırı ve istenirse kaynak kodu bağlantısı: sessiz mono etiket. */
export function Signature({ className = '', withSource = false }: { className?: string; withSource?: boolean }): JSX.Element {
  const { t } = useTranslation()
  return (
    <span className={`font-mono text-ink-muted ${className}`}>
      {SIGNATURE}
      {withSource && (
        <>
          {' · '}
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">
            {t('source_code', { ns: 'common' })}
            <span aria-hidden="true"> ↗</span>
          </a>
        </>
      )}
    </span>
  )
}
