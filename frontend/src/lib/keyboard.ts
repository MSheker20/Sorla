/** Değiştiricisiz kısayol bastırılmalı mı: metin alanı, seçim kutusu, düzenlenebilir öğe ya da açık diyalog. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target.closest('input, textarea, select, [role="dialog"], [role="alertdialog"]') !== null
}

/** Açık seçim listesinde Esc yalnız listeyi kapatır; arkasındaki diyalog ya da panel bu tuşu görmez. */
export function installSelectEscape(): void {
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && e.target instanceof HTMLOptionElement) e.stopPropagation()
    },
    true,
  )
}

const TEXT_FIELD = 'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"])'

/** Mac'te Option karakter yazar (Türkçe Q'da Option+Q = "@"); yazı alanında Alt'lı harf ve rakam kısayolu çalışmaz. */
export function optionTypes(e: { altKey: boolean; code: string; target: EventTarget | null }): boolean {
  return e.altKey && /^(Key|Digit)/.test(e.code) && /Mac/.test(navigator.userAgent) && e.target instanceof Element && e.target.closest(TEXT_FIELD) !== null
}
