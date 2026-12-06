/** Host ekranı ortak sınıfları; yalnız token tabanlı Tailwind eşlemeleri (sabit renk yok).
 * Kontur, köşe ve pul gölgesi stüdyo ile aynı (THEME_AUDIT K-A2…K-A4); host yalnız daha sıkı. */
const BTN =
  'inline-flex min-h-[2.75rem] min-w-[2.75rem] items-center justify-center gap-2 rounded-1 border-(length:--bw-2) px-4 text-sm font-semibold transition-[background-color,box-shadow,translate] duration-(--dur-fast) ease-(--ease-out) disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none'
const STAMP =
  'shadow-(--shadow-stamp) hover:enabled:shadow-(--shadow-lift) active:enabled:translate-x-0.5 active:enabled:translate-y-0.5 active:enabled:shadow-(--shadow-press)'

export const btnPrimary = `${BTN} ${STAMP} border-ink bg-accent text-on-accent`
export const btnSecondary = `${BTN} border-ink bg-transparent text-ink hover:bg-paper-2`
export const btnDanger = `${BTN} border-bad bg-transparent text-bad hover:bg-paper-2`
export const inputCls =
  'min-h-[2.75rem] w-full rounded-1 border-(length:--bw-2) border-ink bg-paper px-3 text-md text-ink placeholder:text-ink-muted'
export const panelCls = 'rounded-2 border-(length:--bw-2) border-ink bg-paper-2 p-4 shadow-(--shadow-stamp)'
export const headingCls = 'text-sm font-bold uppercase tracking-wide text-ink-muted'
