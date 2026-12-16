import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { errorText } from '@/lib/errorText'
import type { Blocked } from './useOpenDisplay'
import { clockText, useSecondsLeft } from './useSecondsLeft'
import { btnSecondary } from './ui'

/** Engellenen pencere ya da hata için yerinde not: bağlantıyı aç / kopyala (başka cihazdaki display için de bu yol). */
export function DisplayFallback({
  blocked,
  error,
  onDismiss,
}: {
  blocked: Blocked | null
  error: string | null
  onDismiss: () => void
}): JSX.Element | null {
  const { t, i18n } = useTranslation('host')
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const left = useSecondsLeft(blocked?.expiresAt ?? null)
  if (blocked === null && error === null) return null
  if (blocked === null) {
    return (
      <p role="alert" className="basis-full font-semibold text-bad">
        {errorText(i18n, error ?? 'unknown')}
      </p>
    )
  }
  const expired = left === 0
  const copy = (): void => {
    navigator.clipboard.writeText(blocked.url).then(
      () => {
        setCopied('yes')
      },
      () => {
        setCopied('no')
      },
    )
  }
  return (
    <div role="status" className="flex basis-full flex-wrap items-center gap-3 rounded-1 border-(length:--bw-2) border-warn p-3">
      <span className="min-w-0 flex-1 text-sm font-semibold">{t('display.blocked')}</span>
      {left !== null && (
        <span className="font-mono text-sm" aria-label={t('display.expires_label')}>
          {expired ? t('display.expired') : clockText(left)}
        </span>
      )}
      <a className={btnSecondary} href={blocked.url} target="_blank" rel="noopener noreferrer" aria-disabled={expired}>
        {t('display.open_link')}
      </a>
      <button type="button" className={btnSecondary} onClick={copy}>
        {t('display.copy_link')}
      </button>
      <button type="button" className={btnSecondary} onClick={onDismiss}>
        {t('notice.dismiss')}
      </button>
      {copied !== null && <span className="text-sm">{copied === 'yes' ? t('display.copied') : t('display.copy_failed')}</span>}
    </div>
  )
}
