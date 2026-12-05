/** Yerel dilde kısa tarih-saat; geçersiz değer tire olur. */
export function formatDateTime(lang: string, iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') return '–'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '–'
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(d)
}

/** Göreli tarih ("3 gün önce"); geçersiz değer null döner. */
export function formatRelative(lang: string, iso: string, now: number = Date.now()): string | null {
  const ms = new Date(iso).getTime()
  if (Number.isNaN(ms)) return null
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  const sec = Math.round((ms - now) / 1000)
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['day', 86_400],
    ['hour', 3600],
    ['minute', 60],
  ]
  for (const [unit, size] of steps) if (Math.abs(sec) >= size) return rtf.format(Math.round(sec / size), unit)
  return rtf.format(sec, 'second')
}
