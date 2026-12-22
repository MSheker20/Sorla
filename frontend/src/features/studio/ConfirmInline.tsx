import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon, type IconName } from '@/components/Icon'

import { btnDanger, btnIcon, btnPrimary, btnSecondary, helpCls } from './ui'

interface ConfirmInlineProps {
  /** Tetikleyici düğme metni. */
  label: string
  /** Aynı metinli düğmeler ayrışsın diye erişilebilir ad. */
  ariaLabel?: string
  /** Onay sorusu (ne olacağı, geri alınıp alınamadığı). */
  message: ReactNode
  confirmLabel: string
  onConfirm: () => void
  pending?: boolean
  disabled?: boolean
  variant?: 'danger' | 'primary' | 'secondary'
  /** Verilirse tetikleyici yalnız simgedir; `label` erişilebilir ad olur. */
  icon?: IconName
}

/**
 * Yıkıcı işlemler için satır içi onay (DESIGN §5.4: açık onay). Açılınca odak güvenli seçenek
 * olan "Vazgeç"e gider; Esc kapatır ve odak tetikleyiciye döner (CODING_RULES 7.7).
 */
export function ConfirmInline({
  label,
  ariaLabel,
  message,
  confirmLabel,
  onConfirm,
  pending = false,
  disabled = false,
  variant = 'danger',
  icon,
}: ConfirmInlineProps): JSX.Element {
  const { t } = useTranslation('studio')
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  // Açıkken tetikleyici düğüm sökülür; odak, kapandıktan sonra (düğüm yeniden bağlanınca) geri verilir.
  const restoreFocus = useRef(false)

  useEffect(() => {
    if (open) cancelRef.current?.focus()
    else if (restoreFocus.current) {
      restoreFocus.current = false
      triggerRef.current?.focus()
    }
  }, [open])

  const close = (): void => {
    restoreFocus.current = true
    setOpen(false)
  }

  const triggerCls = variant === 'danger' ? btnDanger : variant === 'primary' ? btnPrimary : btnSecondary

  if (!open) {
    return (
      <button
        ref={triggerRef}
        type="button"
        className={icon === undefined ? triggerCls : `${btnIcon} ${variant === 'danger' ? 'text-bad!' : ''}`}
        aria-label={ariaLabel ?? (icon === undefined ? undefined : label)}
        title={icon === undefined ? undefined : label}
        disabled={disabled || pending}
        onClick={() => {
          setOpen(true)
        }}
      >
        {icon === undefined ? label : <Icon name={icon} />}
      </button>
    )
  }

  return (
    <div
      role="group"
      aria-label={ariaLabel ?? label}
      className={`flex flex-col gap-3 rounded-1 border-(length:--bw-1) border-bad p-4 ${icon === undefined ? '' : 'basis-full'}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          close()
        }
      }}
    >
      <p className={helpCls}>{message}</p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={btnDanger}
          disabled={pending}
          onClick={() => {
            onConfirm()
            close()
          }}
        >
          {confirmLabel}
        </button>
        <button ref={cancelRef} type="button" className={btnSecondary} onClick={close}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}
