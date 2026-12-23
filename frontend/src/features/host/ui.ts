/** Host ekranı ortak sınıfları: düğme ve alanlar stüdyonunkidir (DESIGN §5.4); host yalnız daha sıkıdır. */
export { btnDanger, btnPrimary, btnSecondary, inputCls } from '@/features/studio/ui'
export const panelCls = 'rounded-2 border-(length:--bw-2) border-edge card-fade p-4'
export const headingCls = 'text-sm font-bold text-ink-muted'
export const kbdCls = 'rounded-1 border-(length:--bw-1) border-current px-1 font-mono text-xs font-semibold'
/** Kısa seçim düğmeleri (puan farkı, doğru şık, süzgeç): `aria-pressed` dolu görünür. */
export const toggleCls =
  'inline-flex min-h-11 items-center justify-center rounded-pill border-(length:--bw-2) border-edge px-3 text-sm font-bold whitespace-nowrap text-ink aria-pressed:bg-ink aria-pressed:text-paper disabled:cursor-not-allowed disabled:opacity-50'
/** Çerçevesiz bölüm başlığı (Düzelt paneli, etap özeti). */
export const sectionHeadCls = 'text-md font-bold'
