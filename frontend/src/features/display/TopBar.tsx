import type { JSX, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { FullscreenButton } from './FullscreenButton'

interface TopBarProps {
  logoUrl?: string
  /** "Soru 7 / 12" gibi orta başlık; yoksa boş kalır. */
  center?: string
  right?: ReactNode
}

/** Sabit üst şerit: logo levhası · konum · sağ bilgi (DESIGN §5.1). */
export function TopBar({ logoUrl, center, right }: TopBarProps): JSX.Element {
  const { t } = useTranslation('display')
  return (
    <header className="grid h-[4.5rem] shrink-0 grid-cols-[1fr_auto_1fr] grid-rows-1 items-center gap-6">
      <div className="flex h-full items-center justify-self-start">
        {logoUrl === undefined ? (
          <span className="rounded-2 border-[length:var(--bw-2)] border-ink px-5 font-extrabold text-d-meta leading-[1.6] [font-stretch:118%]">
            {t('app.name', { ns: 'common' })}
          </span>
        ) : (
          <img src={logoUrl} alt="" className="h-full max-w-[27rem] object-contain" />
        )}
      </div>
      <p className="font-mono text-d-meta font-semibold tracking-[0.04em] uppercase">{center}</p>
      <div className="flex items-center gap-6 justify-self-end">
        {right}
        <FullscreenButton />
      </div>
    </header>
  )
}
