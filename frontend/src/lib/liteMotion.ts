/** Ölçülen kare sayısı (60 Hz'de ~1,5 sn). */
const FRAMES = 90
/** Ortanca kare bundan uzunsa cihaz 60 fps tutmuyordur (45 fps altı). */
const SLOW_FRAME_MS = 22
const LOW_MEMORY_GB = 2

/** Ortanca kare süresine bakar: açılıştaki tek tük uzun kare cihazı yavaş göstermez. */
export function isSlow(frames: readonly number[]): boolean {
  const sorted = [...frames].sort((a, b) => a - b)
  return (sorted[Math.floor(sorted.length / 2)] ?? 0) > SLOW_FRAME_MS
}

function enableLite(): void {
  document.documentElement.dataset.motion = 'lite'
}

/**
 * Hafif mod: az bellekli ya da 60 fps tutmayan cihazda `<html data-motion="lite">` açılır, süs hareketleri kapanır
 * (display.css). Sayfa yüklendikten sonra bir kez ölçülür. Sekme gizlenirse kare gelmez; ölçüm geçersiz sayılır.
 */
export function detectLiteMotion(): void {
  if ('deviceMemory' in navigator && typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= LOW_MEMORY_GB) {
    enableLite()
    return
  }
  const measure = (): void => {
    const frames: number[] = []
    let last: number | null = null
    const tick = (now: number): void => {
      if (document.hidden) return
      if (last !== null) frames.push(now - last)
      last = now
      if (frames.length < FRAMES) requestAnimationFrame(tick)
      else if (isSlow(frames)) enableLite()
    }
    requestAnimationFrame(tick)
  }
  if (document.readyState === 'complete') measure()
  else window.addEventListener('load', measure, { once: true })
}
