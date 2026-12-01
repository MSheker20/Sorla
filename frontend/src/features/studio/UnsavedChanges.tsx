import { useEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Blocker } from 'react-router'

import { btnDanger, btnSecondary, helpCls } from './ui'
import { useUnsavedChanges } from './useUnsavedChanges'

/** Engel açıkken "Ayrıl / Kal" onayı. Odak güvenli seçenek olan "Kal"a gider. */
export function UnsavedChangesPrompt({ blocker }: { blocker: Blocker }): JSX.Element | null {
  const { t } = useTranslation('studio')
  const stayRef = useRef<HTMLButtonElement>(null)
  const blocked = blocker.state === 'blocked'
  useEffect(() => {
    if (blocked) stayRef.current?.focus()
  }, [blocked])
  if (blocker.state !== 'blocked') return null
  return (
    <div
      role="alertdialog"
      aria-label={t('unsaved.title')}
      aria-describedby="unsaved-desc"
      className="flex flex-col gap-3 rounded-1 border-(length:--bw-1) border-warn p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          blocker.reset()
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
          onClick={() => {
            blocker.proceed()
          }}
        >
          {t('unsaved.leave')}
        </button>
        <button
          ref={stayRef}
          type="button"
          className={btnSecondary}
          onClick={() => {
            blocker.reset()
          }}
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
  return <UnsavedChangesPrompt blocker={blocker} />
}
