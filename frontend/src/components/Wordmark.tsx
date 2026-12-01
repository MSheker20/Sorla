import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

/** Sorla wordmark'ı: damga halkası işareti + ad (DESIGN §9.1). Halka-"o" çizimi sonraki fazda. */
export function Wordmark(): JSX.Element {
  const { t } = useTranslation()

  return (
    <h1 className="flex items-center gap-4 text-[clamp(3rem,12vw,7rem)] leading-[1.02] font-[850] tracking-[-0.01em] text-ink [font-stretch:125%]">
      <svg
        viewBox="0 0 64 64"
        aria-hidden="true"
        focusable="false"
        className="size-[0.9em] shrink-0 text-accent"
      >
        <circle cx="32" cy="32" r="22" fill="none" stroke="currentColor" strokeWidth="8" />
        <path
          d="M0 26 q6-6 12 0 t12 0 t12 0 t12 0 t12 0 M0 38 q6-6 12 0 t12 0 t12 0 t12 0 t12 0"
          fill="none"
          stroke="currentColor"
          strokeWidth="4"
        />
      </svg>
      <span>{t('app.name')}</span>
    </h1>
  )
}
