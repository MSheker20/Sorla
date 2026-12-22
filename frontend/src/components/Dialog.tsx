import { useEffect, useId, useRef, type JSX, type KeyboardEvent, type ReactNode } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'

interface DialogProps {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
  /** Görünen başlığın yerine geçen, kenardan kenara üst bölüm; `title` erişilebilir ad olarak kalır. */
  hero?: ReactNode
}

/**
 * Ortak kipli diyalog: odak diyaloğa girer ve içinde döner (Tab tuzağı), Esc kapatır,
 * kapanınca odak açan öğeye döner (CODING_RULES 7.7). `data-autofocus` taşıyan öğe varsa odak ona gider.
 */
export function Dialog({ title, onClose, children, className = 'max-w-lg', hero }: DialogProps): JSX.Element {
  const uid = useId()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current
    first?.focus()
    return () => {
      opener?.focus()
    }
  }, [])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    // Diyaloğu açan tuş hâlâ basılıysa, odak alan onay düğmesi tuş tekrarıyla tetiklenmesin.
    if (e.repeat && (e.key === ' ' || e.key === 'Enter') && e.target instanceof HTMLButtonElement) {
      e.preventDefault()
      return
    }
    if (e.key !== 'Tab' || ref.current === null) return
    const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    const first = items[0]
    const last = items[items.length - 1]
    if (first === undefined || last === undefined) {
      e.preventDefault()
      return
    }
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === ref.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <div className="fixed inset-0 z-(--z-overlay) grid place-items-center overflow-y-auto bg-veil p-4">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        {...(hero === undefined ? { 'aria-labelledby': `${uid}-h` } : { 'aria-label': title })}
        tabIndex={-1}
        className={`flex max-h-full w-full flex-col gap-4 overflow-y-auto rounded-2 border-(length:--bw-2) border-edge bg-paper text-ink shadow-(--shadow-stamp) focus:outline-none ${hero === undefined ? 'p-6' : ''} ${className}`}
        onKeyDown={onKeyDown}
      >
        {hero ?? (
          <h2 id={`${uid}-h`} className="text-xl font-extrabold">
            {title}
          </h2>
        )}
        {children}
      </div>
    </div>
  )
}
