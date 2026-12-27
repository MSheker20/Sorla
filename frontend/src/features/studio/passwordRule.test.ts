import { describe, expect, it } from 'vitest'

import { passwordProblem } from './passwordRule'

describe('passwordProblem', () => {
  it('uzunluk 10–128 karakterdir', () => {
    expect(passwordProblem('a'.repeat(9))).toBe('weak_password')
    expect(passwordProblem('a'.repeat(129))).toBe('weak_password')
    expect(passwordProblem('a'.repeat(72))).toBeNull()
  })

  it('72 baytı aşan şifre ayrı kodla söylenir', () => {
    expect(passwordProblem('a'.repeat(73))).toBe('password_too_heavy')
    expect(passwordProblem('ş'.repeat(37))).toBe('password_too_heavy')
    expect(passwordProblem('ş'.repeat(36))).toBeNull()
  })
})
