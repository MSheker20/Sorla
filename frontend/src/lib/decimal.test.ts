import { describe, expect, it } from 'vitest'

import { formatDecimal, parseDecimal } from './decimal'

describe('parseDecimal', () => {
  it('virgül ve noktayı kabul eder, geçersizi reddeder', () => {
    expect(parseDecimal('3,5')).toBe(3.5)
    expect(parseDecimal(' -12.25 ')).toBe(-12.25)
    expect(parseDecimal('42')).toBe(42)
    expect(parseDecimal('')).toBeNull()
    expect(parseDecimal('1e3')).toBeNull()
    expect(parseDecimal('1,2,3')).toBeNull()
    expect(parseDecimal('9999999999999999')).toBeNull()
  })
  it('dile göre biçimler', () => {
    expect(formatDecimal(1234.5, 'tr')).toBe('1.234,5')
    expect(formatDecimal(1234.5, 'en')).toBe('1,234.5')
  })
})
