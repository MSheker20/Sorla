const MIN_LEN = 10
const MAX_LEN = 128
const MAX_BYTES = 72

/** Sunucu kuralının aynası (PC §8.2): 10–128 karakter, en çok 72 bayt. Bayt sınırı ayrı kodla, yalnız aşılınca söylenir. */
export function passwordProblem(pw: string): 'weak_password' | 'password_too_heavy' | null {
  const length = Array.from(pw).length
  if (length < MIN_LEN || length > MAX_LEN) return 'weak_password'
  return new TextEncoder().encode(pw).length > MAX_BYTES ? 'password_too_heavy' : null
}
