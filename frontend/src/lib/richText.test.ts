import { describe, expect, it } from 'vitest'

import { parseRich, plainText, toggleEmphasis } from './richText'

const toggle = (s: string, word: string, kind: 'bold' | 'italic'): string => {
  const at = s.indexOf(word)
  return toggleEmphasis(s, at, at + word.length, kind).value
}

describe('hafif vurgu', () => {
  it('işaretleri çözer; çarpma ve kapanmamış yıldız düz metin kalır', () => {
    expect(parseRich('Hangisi **değildir**?').map((s) => [s.text, s.bold, s.italic])).toEqual([
      ['Hangisi ', false, false],
      ['değildir', true, false],
      ['?', false, false],
    ])
    expect(plainText('**a** *b* ***c***')).toBe('a b c')
    for (const s of ['2*3*4', '5 * 6 * 7', '**açık kalan', '***', '**']) expect(plainText(s)).toBe(s)
  })

  it('kelimeyi açar, kapatır; kısmi seçim tüm kelimeyi alır', () => {
    expect(toggle('Hangisi değildir?', 'ğil', 'bold')).toBe('Hangisi **değildir?**')
    expect(toggle('Hangisi **değildir?**', 'ğil', 'bold')).toBe('Hangisi değildir?')
  })

  it('kalın ve italik üst üste biner; bitişik kelimeler tek çiftte toplanır', () => {
    expect(toggle('**a b c**', 'b', 'italic')).toBe('**a** ***b*** **c**')
    expect(toggle('**a** b', 'b', 'bold')).toBe('**a b**')
    expect(plainText(toggle('**a b c**', 'b', 'italic'))).toBe('a b c')
  })

  it('satır sonu işareti böler; yıldızlı kelime atlanır; seçim kelimede kalır', () => {
    expect(toggleEmphasis('a\nb', 0, 3, 'bold').value).toBe('**a**\n**b**')
    expect(toggleEmphasis('2*3 eder', 0, 8, 'bold').value).toBe('2*3 **eder**')
    const r = toggleEmphasis('bir iki', 5, 5, 'italic')
    expect(r.value.slice(r.start, r.end)).toBe('iki')
  })
})
