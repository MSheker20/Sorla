import { useEffect, useRef, useState, type JSX, type KeyboardEvent } from 'react'

interface HoldButtonProps {
  label: string
  hint: string
  className: string
  disabled?: boolean
  title?: string
  holdMs?: number
  onComplete: () => void
}

/**
 * Basılı tutarak onaylanan düğme (DESIGN §5.2: yalnız "Cevabı aç", 0.6 sn). Fare/dokunma ve
 * klavye (Boşluk/Enter basılı tutma) çalışır; erken bırakma iptal eder.
 */
export function HoldButton({ label, hint, className, disabled, title, holdMs = 600, onComplete }: HoldButtonProps): JSX.Element {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [holding, setHolding] = useState(false)

  const cancel = (): void => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    setHolding(false)
  }
  const start = (): void => {
    if (disabled === true || timer.current !== null) return
    setHolding(true)
    timer.current = setTimeout(() => {
      timer.current = null
      setHolding(false)
      onComplete()
    }, holdMs)
  }
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault()
      start()
    }
  }
  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === ' ' || e.key === 'Enter') cancel()
  }

  return (
    <>
    <button
      type="button"
      disabled={disabled}
      title={title}
      aria-describedby="hold-hint"
      data-holding={holding}
      className={`${className} relative overflow-hidden`}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={cancel}
      onClick={(e) => {
        e.preventDefault()
      }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 bg-ink/20"
        style={{ width: holding ? '100%' : '0%', transition: holding ? `width ${String(holdMs)}ms linear` : 'none' }}
      />
      <span className="relative">{label}</span>
    </button>
    <span id="hold-hint" className="sr-only">
      {hint}
    </span>
    </>
  )
}
