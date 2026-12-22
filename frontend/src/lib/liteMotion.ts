const LOW_MEMORY_GB = 2

/**
 * Hafif mod: az bellekli cihazda `<html data-motion="lite">` açılır, süs hareketleri kapanır (display.css).
 * Kare süresi ölçülmez: boştaki sayfada yavaş cihazı değil ekranın yenileme hızını (30 Hz projeksiyon, arkada kalan pencere) gösterir.
 */
export function detectLiteMotion(): void {
  if ('deviceMemory' in navigator && typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= LOW_MEMORY_GB) {
    document.documentElement.dataset.motion = 'lite'
  }
}
