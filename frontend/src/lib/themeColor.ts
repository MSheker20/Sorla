/**
 * Tarayıcının ve ana ekrandan açılan uygulamanın durum çubuğu, sayfanın zeminiyle aynı renkte kalır.
 * Zemin ekrana, açık/koyu tercihe ve oyunun temasına göre değiştiğinden hesaplanmış renk `theme-color`'a yazılır.
 * index.html'deki iki etiket yalnız betik yüklenene kadarki ilk kare içindir.
 */
export function syncThemeColor(): void {
  const color = getComputedStyle(document.body).backgroundColor
  if (color === '') return
  const [meta, ...rest] = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta === undefined) return
  for (const extra of rest) extra.remove()
  meta.removeAttribute('media')
  if (meta.content !== color) meta.content = color
}

export function installThemeColor(): void {
  const observer = new MutationObserver(syncThemeColor)
  // Ekran, tema ve stil <html> özniteliklerindedir; özel tema renkleri <head>'e <style> olarak yazılır (lib/theme.ts).
  observer.observe(document.documentElement, { attributes: true })
  observer.observe(document.head, { childList: true, subtree: true })
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeColor)
  syncThemeColor()
}
