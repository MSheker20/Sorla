/** Sunucu sınırıyla aynı (PC §8.5): dosya en çok 1 MiB. */
export const IMPORT_MAX_BYTES = 1024 * 1024

export type FileProblem = 'ext' | 'size' | 'empty'

/** İstemci ön kontrolü; yalnızca .xlsx/.csv uzantısı ve boyut. Sunucu yine doğrular. */
export function checkImportFile(file: { name: string; size: number }): FileProblem | null {
  if (!/\.(xlsx|csv)$/i.test(file.name)) return 'ext'
  if (file.size === 0) return 'empty'
  if (file.size > IMPORT_MAX_BYTES) return 'size'
  return null
}
