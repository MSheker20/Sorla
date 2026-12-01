/** Stüdyo ortak sınıfları; yalnız token tabanlı Tailwind eşlemeleri (sabit renk yok). Hedef ≥ 40×40 (DESIGN §8.3). */
const BTN =
  'inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-1 border-(length:--bw-1) px-4 text-sm font-semibold transition-colors duration-(--dur-fast) ease-(--ease-out) disabled:cursor-not-allowed disabled:opacity-50'

export const btnPrimary = `${BTN} border-accent bg-accent text-on-accent hover:brightness-110`
export const btnSecondary = `${BTN} border-ink bg-transparent text-ink hover:bg-paper-2`
export const btnDanger = `${BTN} border-bad bg-transparent text-bad hover:bg-paper-2`
export const inputCls =
  'min-h-10 w-full rounded-1 border-(length:--bw-1) border-line bg-paper px-3 text-md text-ink placeholder:text-ink-muted aria-[invalid=true]:border-bad disabled:cursor-not-allowed disabled:opacity-60'
export const labelCls = 'text-sm font-semibold'
export const helpCls = 'text-sm text-ink-muted'
export const errorCls = 'text-sm font-semibold text-bad'
export const panelCls = 'rounded-2 border-(length:--bw-1) border-line bg-paper-2 p-5'
export const headingCls = 'text-sm font-bold uppercase tracking-wide text-ink-muted'
export const linkCls = 'font-semibold text-accent underline underline-offset-4'
