/** Metnin verilen punto ile genişliği. */
export type Measure = (text: string, size: number) => number

export interface FittedText {
  size: number
  lines: string[]
}

/**
 * Metni `width` genişliğe ve en çok `maxLines` satıra sığdırır: `sizes` büyükten küçüğe denenir. En küçükte de
 * sığmazsa uzun sözcük bölünür ve son satır "…" ile kısalır. Saf fonksiyon (ölçüm dışarıdan gelir).
 */
export function fitText(measure: Measure, text: string, width: number, maxLines: number, sizes: readonly number[]): FittedText {
  const words = text.trim().split(/\s+/)
  const smallest = sizes[sizes.length - 1] ?? 16
  for (const size of sizes) {
    const lines = wrap(words, (t) => measure(t, size) <= width)
    if (lines.length <= maxLines && lines.every((l) => measure(l, size) <= width)) return { size, lines }
  }
  const fits = (t: string): boolean => measure(t, smallest) <= width
  const lines = wrap(
    words.flatMap((w) => splitWord(w, fits)),
    fits,
  )
  if (lines.length <= maxLines) return { size: smallest, lines }
  const kept = lines.slice(0, maxLines)
  let last = Array.from(lines.slice(maxLines - 1).join(' '))
  while (last.length > 0 && !fits(`${last.join('').trimEnd()}…`)) last = last.slice(0, -1)
  kept[maxLines - 1] = `${last.join('').trimEnd()}…`
  return { size: smallest, lines: kept }
}

function wrap(words: readonly string[], fits: (t: string) => boolean): string[] {
  const lines: string[] = []
  for (const w of words) {
    const prev = lines[lines.length - 1]
    if (prev !== undefined && fits(`${prev} ${w}`)) lines[lines.length - 1] = `${prev} ${w}`
    else lines.push(w)
  }
  return lines
}

function splitWord(word: string, fits: (t: string) => boolean): string[] {
  const parts: string[] = []
  let part = ''
  for (const ch of Array.from(word)) {
    if (part !== '' && !fits(part + ch)) {
      parts.push(part)
      part = ''
    }
    part += ch
  }
  return [...parts, part]
}
