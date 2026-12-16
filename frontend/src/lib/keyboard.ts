/** Değiştiricisiz kısayol bastırılmalı mı: metin alanı, seçim kutusu, düzenlenebilir öğe ya da açık diyalog. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target.closest('input, textarea, select, [role="dialog"], [role="alertdialog"]') !== null
}
