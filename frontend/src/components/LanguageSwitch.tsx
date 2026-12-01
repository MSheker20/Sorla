import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { currentLanguage, setLanguage, SUPPORTED_LANGUAGES } from '@/i18n'

export function LanguageSwitch(): JSX.Element {
  const { t, i18n } = useTranslation()
  const active = currentLanguage(i18n)

  return (
    <div role="group" aria-label={t('language.switch_label')} className="flex gap-2">
      {SUPPORTED_LANGUAGES.map((lng) => (
        <button
          key={lng}
          type="button"
          lang={lng}
          aria-pressed={active === lng}
          onClick={() => void setLanguage(i18n, lng)}
          className="min-h-[44px] rounded-1 border-(length:--bw-1) border-ink px-3 font-mono text-sm font-semibold text-ink transition-colors duration-(--dur-fast) ease-(--ease-out) hover:bg-paper-2 aria-pressed:bg-ink aria-pressed:text-paper"
        >
          {t(`language.name.${lng}`)}
        </button>
      ))}
    </div>
  )
}
