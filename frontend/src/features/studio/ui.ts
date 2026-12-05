/** Stüdyo ortak sınıfları (DESIGN §5.4); yalnız token tabanlı Tailwind eşlemeleri (sabit renk yok). Hedef 44 px (DESIGN §8.3). */
// Köşe 10px: yarıçap tokenı 8–12 px aralığını henüz sağlamıyor (--r-1 2px, --r-2 6px); token eklenince değişir.
const RADIUS = 'rounded-2'
const BTN = `inline-flex min-h-11 min-w-11 items-center justify-center gap-2 ${RADIUS} border-(length:--bw-2) border-ink px-4 text-sm font-bold transition-[background-color,box-shadow,translate] duration-(--dur-fast) ease-(--ease-out) disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none`
const STAMP = 'shadow-(--shadow-stamp) hover:enabled:shadow-(--shadow-lift) active:enabled:translate-x-0.5 active:enabled:translate-y-0.5 active:enabled:shadow-(--shadow-press)'

export const btnPrimary = `${BTN} ${STAMP} bg-accent text-on-accent`
export const btnSecondary = `${BTN} bg-paper text-ink hover:bg-paper-2`
export const btnDanger = `${BTN} border-bad bg-paper text-bad hover:bg-paper-2`
export const inputCls = `min-h-11 w-full ${RADIUS} border-(length:--bw-2) border-ink bg-paper px-3 text-md text-ink placeholder:text-ink-muted aria-[invalid=true]:border-bad disabled:cursor-not-allowed disabled:opacity-60`
export const labelCls = 'text-sm font-bold'
export const helpCls = 'text-sm text-ink-muted'
export const errorCls = 'text-sm font-semibold text-bad'
export const panelCls = `${RADIUS} border-(length:--bw-2) border-ink bg-paper-2 p-5 shadow-(--shadow-stamp)`
export const headingCls = 'text-sm font-bold uppercase tracking-wide text-ink-muted'
export const linkCls = 'font-semibold text-accent underline underline-offset-4 rounded-1'
