import { useCallback, useEffect, useSyncExternalStore } from 'react'

function subscribe(onChange: () => void): () => void {
  document.addEventListener('fullscreenchange', onChange)
  return () => {
    document.removeEventListener('fullscreenchange', onChange)
  }
}

function isActive(): boolean {
  return Boolean(document.fullscreenElement)
}

/** Fullscreen API yoksa (ya da iframe izni kapalıysa) düğme hiç çizilmez. */
export function isFullscreenSupported(): boolean {
  // Eski/kısıtlı ortamlarda alan hiç tanımlı olmayabilir (tip bildirimi boolean der).
  const doc: { fullscreenEnabled?: boolean } = document
  return doc.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === 'function'
}

/** Yazı alanında "f" yazılırken kısayol çalışmasın. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/**
 * Tam ekran durumu (`fullscreenchange` ile senkron) ve geçiş işlevi. `F` tuşu da geçiş yapar.
 * Tarayıcı isteği reddederse (kullanıcı etkinliği yok, izin yok) sessizce yok sayılır; durum olaydan okunur.
 */
export function useFullscreen(): { supported: boolean; active: boolean; toggle: () => void } {
  const active = useSyncExternalStore(subscribe, isActive, () => false)
  const supported = isFullscreenSupported()

  const toggle = useCallback((): void => {
    if (!isFullscreenSupported()) return
    const request = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen()
    request.catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!supported) return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (event.key.toLowerCase() !== 'f' || event.repeat) return
      // IME bileşimi sürerken ya da başka bir işleyici tuşu zaten kullandıysa kısayol çalışmaz.
      if (event.isComposing || event.defaultPrevented) return
      if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [supported, toggle])

  return { supported, active, toggle }
}
