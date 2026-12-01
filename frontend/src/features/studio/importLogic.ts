/** Sunucu sınırıyla aynı (PC §8.5): dosya en çok 1 MiB. */
export const IMPORT_MAX_BYTES = 1024 * 1024

export type FileProblem = 'ext' | 'size' | 'empty'

/** İstemci ön kontrolü; yalnızca .csv uzantısı ve boyut. Sunucu yine doğrular. */
export function checkImportFile(file: { name: string; size: number }): FileProblem | null {
  if (!/\.csv$/i.test(file.name)) return 'ext'
  if (file.size === 0) return 'empty'
  if (file.size > IMPORT_MAX_BYTES) return 'size'
  return null
}

/** Parola sınırları (PC §8.2): 10–128 karakter ve en çok 72 bayt (bcrypt). */
export type PasswordProblem = 'short' | 'long' | 'bytes' | null

export function checkPassword(pw: string): PasswordProblem {
  const chars = Array.from(pw).length
  if (chars < 10) return 'short'
  if (chars > 128) return 'long'
  if (new TextEncoder().encode(pw).length > 72) return 'bytes'
  return null
}
