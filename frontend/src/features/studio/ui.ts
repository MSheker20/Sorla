/** Stüdyo ortak sınıfları (DESIGN §5.4); yalnız token tabanlı Tailwind eşlemeleri (sabit renk yok). Hedef 44 px (DESIGN §8.3). */
const BTN = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-pill border-(length:--bw-2) px-4 text-sm font-bold transition-[background-color,filter,scale] duration-(--dur-fast) ease-(--ease-out) active:enabled:scale-97 disabled:cursor-not-allowed disabled:opacity-50'

export const btnPrimary = `${BTN} border-transparent bg-accent text-on-accent hover:brightness-110`
export const btnSecondary = `${BTN} border-edge text-ink hover:bg-hover`
export const btnDanger = `${BTN} border-bad text-bad hover:bg-hover`
/** Yalnız simge taşıyan yuvarlak düğme; `aria-label` zorunludur. */
export const btnIcon = `${btnSecondary} size-11 px-0`
export const inputCls = 'min-h-11 w-full rounded-1 border-(length:--bw-2) border-field-edge bg-field px-3 text-md text-ink placeholder:text-ink-muted aria-[invalid=true]:border-bad disabled:cursor-not-allowed disabled:opacity-60'
export const labelCls = 'text-sm font-bold'
export const helpCls = 'text-sm text-ink-muted'
export const errorCls = 'text-sm font-semibold text-bad'
export const panelCls = 'rounded-2 border-(length:--bw-2) border-edge card-fade p-5'
export const headingCls = 'text-md font-bold'
/** Quiz ve yarışma kartlarının ızgarası. */
export const libraryGrid = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,15.625rem),1fr))] gap-4.5'
export const linkCls = 'font-semibold text-accent underline underline-offset-4 rounded-1'
