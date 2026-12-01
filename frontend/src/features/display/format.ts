/** Sayılar aktif dile göre biçimlenir (PC §10.4): TR `1.250`, EN `1,250`. */
export function formatNumber(value: number, lang: string): string {
  try {
    return new Intl.NumberFormat(lang).format(value)
  } catch {
    return String(value)
  }
}

/** Puan farkı: pozitifte açık `+`. */
export function formatDelta(value: number, lang: string): string {
  return `${value > 0 ? '+' : ''}${formatNumber(value, lang)}`
}
