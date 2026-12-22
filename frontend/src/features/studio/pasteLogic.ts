import { MAX_OPTION, MAX_OPTIONS, MAX_QUESTION, MIN_OPTIONS } from './contentLogic'
import { runeCount } from './studioLogic'

/** Düz metinden ayrılan soru; `correct` şık sırası, bilinmiyorsa null. */
export interface PastedQuestion {
  number: number
  text: string
  options: string[]
  correct: number | null
}

const CHAT = /^\s*\[[^\]]*\d:\d\d[^\]]*\]\s*[^:]{1,40}:\s*/ // WhatsApp dökümü: "[12.03.2026 14:05] Ad: "
const ANSWER = /^(?:doğru\s+)?(?:cevap|yanıt|answer)\s*[:=-]?\s*([a-f])\s*[.)]?$/i
const KEY_TITLE = /^(?:cevap\s+anahtarı|cevaplar|yanıtlar|answers?(?:\s+key)?)\s*:?\s*/i
const PAIR = /(\d+)\s*[-.):=]?\s*([a-f])(?![\p{L}\d])/giu
const NEXT_OPTION = /\s+(?=[*✓✔]?\s*[b-f]\s*[.)]\s*\S)/i
const OPTION = /^([*✓✔+]?)\s*([a-f])\s*[.)\-:]\s*(.+)$/i
const MARK_END = /\s*(?:\*|✓|✔|\((?:doğru|correct|d)\))\s*$/i
const NUMBERED = /^(?:(?:soru|question)\s*)?(\d{1,3})\s*[.)\-:]\s*(.*)$/i

const indexOfLetter = (letter: string | undefined): number => 'ABCDEF'.indexOf((letter ?? '').toUpperCase())

/**
 * Düz metni sorulara ayırır (kurallı, yapay zekâ yok): numaralı ya da boş satırla ayrılmış sorular, "A)" şıklar
 * (aynı satırda da olabilir), "Cevap: B", * ya da ✓ işareti ve sondaki "1-C 2-A" anahtarı.
 */
export function parseQuestions(source: string): PastedQuestion[] {
  const out: PastedQuestion[] = []
  let q: PastedQuestion | undefined
  let gap = true
  for (const raw of source.replace(/\r/g, '').split('\n')) {
    const line = raw.replace(/[\u200e\u200f]/g, '').replace(CHAT, '').trim()
    if (line === '') {
      gap = true
      continue
    }
    const answer = ANSWER.exec(line)
    if (answer !== null) {
      if (q !== undefined) q.correct = indexOfLetter(answer[1])
      continue
    }
    const key = line.replace(KEY_TITLE, '')
    if (key === '' && out.length > 0) continue
    const pairs = [...key.matchAll(PAIR)]
    if (out.length > 0 && pairs.length > 0 && key.replace(PAIR, '').replace(/[\s,;|/.]/g, '') === '') {
      for (const [, n, letter] of pairs) {
        const target = out.find((x) => x.number === Number(n)) ?? out[Number(n) - 1]
        if (target !== undefined) target.correct = indexOfLetter(letter)
      }
      continue
    }
    const cells = line.split(NEXT_OPTION)
    if (q !== undefined && OPTION.test(cells[0] ?? '')) {
      for (const cell of cells) {
        const [, mark = '', , text = cell] = OPTION.exec(cell) ?? []
        if (q.options.length >= MAX_OPTIONS) break
        if (mark !== '' || MARK_END.test(text)) q.correct = q.options.length
        q.options.push(text.replace(MARK_END, '').trim())
      }
      gap = false
      continue
    }
    const numbered = NUMBERED.exec(line.replace(/^\*(.*)\*$/, '$1'))
    if (numbered !== null || q === undefined || (gap && q.options.length > 0)) {
      q = { number: numbered === null ? out.length + 1 : Number(numbered[1]), text: (numbered?.[2] ?? line).trim(), options: [], correct: null }
      out.push(q)
    } else if (q.options.length > 0) q.options.push(`${q.options.pop() ?? ''} ${line}`)
    else q.text = `${q.text} ${line}`.trim()
    gap = false
  }
  return out
}

export type PasteProblem = 'text' | 'options' | 'too_long' | 'correct'

/** Sorunun eklenmesini engelleyen ilk eksik; tamsa null. */
export function pasteProblem(q: PastedQuestion): PasteProblem | null {
  if (q.text === '') return 'text'
  if (q.options.length < MIN_OPTIONS || q.options.includes('')) return 'options'
  if (runeCount(q.text) > MAX_QUESTION || q.options.some((o) => runeCount(o) > MAX_OPTION)) return 'too_long'
  return q.correct === null || q.correct >= q.options.length ? 'correct' : null
}

/** Eklenmeyen (eksik) soruların metni; pencerede kalır, yeniden ayrılabilir. */
export const questionsText = (list: readonly PastedQuestion[]): string =>
  list.map((q, i) => [`${String(i + 1)}. ${q.text}`, ...q.options.map((o, j) => `${'ABCDEF'.charAt(j)}) ${o}`)].join('\n')).join('\n\n')

const cell = (s: string): string => `"${s.replaceAll('"', '""')}"`

/** Excel/CSV içe aktarma ucunun okuduğu dosya: hepsi tek işlemde yazılır. */
export function questionsCsvFile(list: readonly PastedQuestion[], locale: string): File {
  const columns = Array.from({ length: MAX_OPTIONS }, (_, i) => i)
  const head = [`text_${locale}`, ...columns.map((i) => `option${String(i + 1)}_${locale}`), 'correct'].join(',')
  const rows = list.map((q) => [cell(q.text), ...columns.map((i) => cell(q.options[i] ?? '')), 'ABCDEF'.charAt(q.correct ?? 0)].join(','))
  return new File([[head, ...rows].join('\n')], 'metin.csv', { type: 'text/csv' })
}
