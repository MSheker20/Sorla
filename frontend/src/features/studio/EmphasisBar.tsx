import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { Emphasis } from '@/lib/richText'

import { applyEmphasis } from './emphasis'

const BTN =
  'inline-flex size-11 items-center justify-center rounded-1 border-(length:--bw-1) border-line bg-paper text-md text-ink hover:bg-paper-2 disabled:cursor-not-allowed disabled:opacity-40'

/** Kalın / italik düğmeleri; `fieldId` alanındaki seçime uygulanır (null = henüz alan seçilmedi). */
export function EmphasisBar({ fieldId, label, onChange }: { fieldId: string | null; label: string; onChange: (value: string) => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const run = (kind: Emphasis): void => {
    const el = fieldId === null ? null : document.getElementById(fieldId)
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) applyEmphasis(el, kind, onChange)
  }
  return (
    <div role="group" aria-label={t('emphasis.label', { field: label })} className="flex gap-1">
      {(['bold', 'italic'] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          className={BTN}
          disabled={fieldId === null}
          aria-label={t(`emphasis.${kind}`)}
          title={t(`emphasis.${kind}`)}
          aria-keyshortcuts={kind === 'bold' ? 'Control+B Meta+B' : 'Control+I Meta+I'}
          // Odak ve seçim metin alanında kalır.
          onMouseDown={(e) => {
            e.preventDefault()
          }}
          onClick={() => {
            run(kind)
          }}
        >
          <span aria-hidden="true" className={kind === 'bold' ? 'font-extrabold' : 'italic'}>
            {t(`emphasis.${kind}_letter`)}
          </span>
        </button>
      ))}
    </div>
  )
}
