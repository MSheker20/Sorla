import type { JSX } from 'react'

/** Yapımcı imzası; marka gibi çevrilmez (DESIGN §9.3). */
export const SIGNATURE = 'by MSheker'

/**
 * Sorla wordmark'ı (DESIGN §9.1, "D3 · Düğme"): kelimenin tamamı basılmaya hazır bir cevap düğmesi,
 * "o" tikli düğme. Boyut font-size ile verilir (className). Ekran okuyucu "Sorla" duyar.
 */
export function Wordmark({ className = '' }: { className?: string }): JSX.Element {
  return (
    <span
      className={`inline-flex items-baseline rounded-full bg-accent px-[0.43em] pt-[0.14em] pb-[0.24em] font-logo leading-none font-bold tracking-[-0.01em] text-on-accent shadow-[0_0.1em_0_var(--c-ink)] ${className}`}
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

/** "by MSheker" imza satırı: sessiz mono etiket. */
export function Signature({ className = '' }: { className?: string }): JSX.Element {
  return <span className={`font-mono text-ink-muted ${className}`}>{SIGNATURE}</span>
}
