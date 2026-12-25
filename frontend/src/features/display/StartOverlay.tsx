import { useEffect, useRef, type JSX, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isEmbedded } from '@/lib/embedded'

import { audioEngine } from './audioEngine'

/**
 * Display "Başlat" katmanı (DESIGN §7.2): tek tıkla `AudioContext` açılır, mümkünse tam ekrana geçilir.
 * Katman opaktır; tıklanınca ses açılmasa da kapanır (`onStart`), display sessiz sürer. Odak düğmede kalır.
 */
export function StartOverlay({ onStart }: { onStart: () => void }): JSX.Element {
  const { t } = useTranslation('display')
  const button = useRef<HTMLButtonElement>(null)
  // Demoda tam ekran kumandayı örterdi; küçültülmüş çerçevede ise düğme küçüktür, bütün yüzey tıklanır.
  const embedded = isEmbedded()

  useEffect(() => {
    button.current?.focus()
  }, [])

  const begin = (): void => {
    // Tam ekran isteği başarısız olabilir; katman yine de kapanır.
    const root: { requestFullscreen?: () => Promise<void> } = document.documentElement
    if (!embedded && typeof root.requestFullscreen === 'function') void root.requestFullscreen().catch(() => undefined)
    void audioEngine.start()
    onStart()
  }

  // Katmandayken odak arka plana kaçmasın.
  const keep = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Tab') {
      event.preventDefault()
      button.current?.focus()
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('start.label')}
      onKeyDown={keep}
      className="fixed inset-0 z-(--z-lock) flex flex-col items-center justify-center gap-6 bg-paper px-(--safe-x) py-(--safe-y) text-center text-ink"
    >
      <button
        ref={button}
        type="button"
        onClick={begin}
        className={`${embedded ? 'after:absolute after:inset-0 ' : ''}cursor-pointer rounded-1 border-[length:var(--bw-3)] border-ink bg-paper shadow-(--shadow-stamp) px-12 py-6 font-mono text-[3rem] leading-none font-semibold tracking-wide text-ink uppercase focus-visible:outline-[length:var(--bw-2)] focus-visible:outline-offset-4 focus-visible:outline-focus`}
      >
        {t('start.button')}
      </button>
      <p className="max-w-[60rem] text-d-meta text-ink-muted">{t(embedded ? 'start.hint_sound' : 'start.hint')}</p>
    </div>
  )
}
