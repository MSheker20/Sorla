/** Yerel dilde kısa tarih-saat; geçersiz değer tire olur. */
export function formatDateTime(lang: string, iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') return '–'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '–'
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(d)
}
