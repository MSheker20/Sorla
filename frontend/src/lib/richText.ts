/**
 * Soru metnindeki hafif vurgu: `**kalın**`, `*italik*`, `***ikisi***` (PC §3.8). HTML yok; metin düz dize olarak saklanır.
 * İşaret harfe/rakama bitişik olamaz ("2*3*4" düz metindir). Sonuç dosyası için aynı kural sunucuda `stripEmphasis`.
 */
export interface Segment {
  text: string
  bold: boolean
  italic: boolean
  /** Segment metninin kaynak dizedeki başlangıcı. */
  at: number
}

export type Emphasis = 'bold' | 'italic'

const MARK = /(?<![\p{L}\p{N}*])(\*{1,3})([^\s*](?:[^*\n]*[^\s*])?)\1(?![\p{L}\p{N}*])/gu

export function parseRich(source: string): Segment[] {
  const out: Segment[] = []
  let last = 0
  for (const m of source.matchAll(MARK)) {
    const marks = (m[1] ?? '').length
    if (m.index > last) out.push({ text: source.slice(last, m.index), bold: false, italic: false, at: last })
    out.push({ text: m[2] ?? '', bold: marks >= 2, italic: marks !== 2, at: m.index + marks })
    last = m.index + m[0].length
  }
  if (last < source.length) out.push({ text: source.slice(last), bold: false, italic: false, at: last })
  return out
}

/** İşaretsiz metin: uzunluk kademesi, liste, duyuru ve ekran okuyucu için. */
export function plainText(source: string): string {
  return source.includes('*') ? parseRich(source).map((s) => s.text).join('') : source
}

interface Char {
  ch: string
  at: number
  bold: boolean
  italic: boolean
}

/** Seçime değen kelimelerde vurguyu açar/kapatır; dönen seçim aynı kelimeleri kapsar. Yıldız içeren kelime atlanır. */
export function toggleEmphasis(source: string, start: number, end: number, kind: Emphasis): { value: string; start: number; end: number } {
  const chars: Char[] = parseRich(source).flatMap((s) => s.text.split('').map((ch, i) => ({ ch, at: s.at + i, bold: s.bold, italic: s.italic })))
  const from = chars.filter((c) => c.at < start).length
  const to = chars.filter((c) => c.at < end).length
  const words = [...chars.map((c) => c.ch).join('').matchAll(/\S+/g)]
    .map((m) => ({ a: m.index, b: m.index + m[0].length, text: m[0] }))
    .filter((w) => !w.text.includes('*') && (from === to ? w.a <= from && w.b >= from : w.a < to && w.b > from))
  const first = words[0]
  const lastWord = words.at(-1)
  if (first === undefined || lastWord === undefined) return { value: source, start, end }
  const picked = words.flatMap((w) => chars.slice(w.a, w.b))
  const on = !picked.every((c) => c[kind])
  for (const c of picked) c[kind] = on
  // Boşluk, iki yanındaki vurgu aynıysa onu alır: bitişik kelimeler tek işaret çiftinde toplanır.
  chars.forEach((c, i) => {
    if (!/\s/.test(c.ch)) return
    const prev = chars[i - 1]
    const next = chars.slice(i).find((x) => !/\s/.test(x.ch))
    const same = c.ch !== '\n' && prev?.bold === next?.bold && prev?.italic === next?.italic
    c.bold = same && next?.bold === true
    c.italic = same && next?.italic === true
  })
  const marksOf = (c: Char | undefined): string => (c === undefined ? '' : '*'.repeat((c.bold ? 2 : 0) + (c.italic ? 1 : 0)))
  let value = ''
  let selStart = 0
  let selEnd = 0
  chars.forEach((c, i) => {
    const marks = marksOf(c)
    if (marks !== marksOf(chars[i - 1])) value += marks
    if (i === first.a) selStart = value.length
    value += c.ch
    if (i === lastWord.b - 1) selEnd = value.length
    if (marks !== marksOf(chars[i + 1])) value += marks
  })
  return { value, start: selStart, end: selEnd }
}
