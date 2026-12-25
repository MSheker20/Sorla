const MIN_LEN = 10
const MAX_LEN = 128
const MAX_BYTES = 72

/** Sunucu kuralının aynası (PC §8.2): 10–128 karakter, en çok 72 bayt. */
export function weakPassword(pw: string): boolean {
  return Array.from(pw).length < MIN_LEN || Array.from(pw).length > MAX_LEN || new TextEncoder().encode(pw).length > MAX_BYTES
}
