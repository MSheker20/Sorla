/** Değer tahmini sayısının mutlak üst sınırı (sunucudaki maxNumericAnswer ile aynı). */
const MAX_ABS = 1e15

/** Ondalık sayıyı çözer ("3,5" ve "3.5" ikisi de olur); geçersizse null. */
export function parseDecimal(raw: string): number | null {
  const s = raw.trim().replace(',', '.')
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  return Math.abs(n) <= MAX_ABS ? n : null
}

/** Sayıyı arayüz dilinde gösterir (birim yok). */
export function formatDecimal(n: number, lang: string): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 10 }).format(n)
}
