import { useEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { btnDanger, btnSecondary, helpCls } from './ui'
import { useUnsavedChanges } from './useUnsavedChanges'

interface PromptProps {
  open: boolean
  onLeave: () => void
  onStay: () => void
}

/** "Ayrıl / Kal" onayı (rota engeli ya da editörde öğe değişimi). Odak güvenli seçenek olan "Kal"a gider. */
export function UnsavedChangesPrompt({ open, onLeave, onStay }: PromptProps): JSX.Element | null {
  const { t } = useTranslation('studio')
  const stayRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (open) stayRef.current?.focus()
  }, [open])
  if (!open) return null
  return (
    <div
      role="alertdialog"
      aria-label={t('unsaved.title')}
      aria-describedby="unsaved-desc"
      className="flex flex-col gap-3 rounded-1 border-(length:--bw-1) border-warn p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onStay()
        }
      }}
    >
      <p className="font-semibold">{t('unsaved.title')}</p>
      <p id="unsaved-desc" className={helpCls}>
        {t('unsaved.body')}
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={btnDanger}
          onClick={onLeave}
        >
          {t('unsaved.leave')}
        </button>
        <button
          ref={stayRef}
          type="button"
          className={btnSecondary}
          onClick={onStay}
        >
          {t('unsaved.stay')}
        </button>
      </div>
    </div>
  )
}

/** Kısayol: kirli bayrağını verince hem engeli kurar hem uyarıyı çizer. */
export function UnsavedGuard({ dirty }: { dirty: boolean }): JSX.Element {
  const blocker = useUnsavedChanges(dirty)
  return <UnsavedChangesPrompt open={blocker.state === 'blocked'} onLeave={() => blocker.proceed?.()} onStay={() => blocker.reset?.()} />
}
