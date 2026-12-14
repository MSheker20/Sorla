/**
 * Deploy sonrası eski sayfa artık sunucuda olmayan (ya da bağlantısı kopan) bir parça dosyasını
 * yükleyemezse sayfayı bir kez yeniler. Yeni index.html yeni dosya adlarını getirir.
 * Döngüye girmemek için son yenilemeden bu yana RELOAD_GUARD_MS geçmemişse hata olduğu gibi kalır.
 */
const KEY = 'sorla.chunkReloadAt'
export const RELOAD_GUARD_MS = 10_000

export function handlePreloadError(event: Event, now: number = Date.now(), reload: () => void = () => {
  window.location.reload()
}): void {
  let last: number
  try {
    last = Number(sessionStorage.getItem(KEY) ?? 0)
  } catch {
    return // depolama yoksa koruma kurulamaz; yenileme döngüsü riskine girme
  }
  if (now - last < RELOAD_GUARD_MS) return
  try {
    sessionStorage.setItem(KEY, String(now))
  } catch {
    return
  }
  event.preventDefault() // Vite hatayı fırlatmasın; sayfa zaten yenileniyor
  reload()
}

export function installChunkReload(): void {
  window.addEventListener('vite:preloadError', (e) => {
    handlePreloadError(e)
  })
}
