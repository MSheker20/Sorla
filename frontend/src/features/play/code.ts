/** Grup kodu (Crockford base32, PC §9.4): `ABCD-EFGH`. Normalleştirme sunucuda da yapılır; burası yalnız girişi biçimler. */
export const CODE_LENGTH = 8

const CONFUSABLE: Record<string, string> = { O: '0', I: '1', L: '1' }

/** Tire/boşluk atılır, büyük harfe çevrilir, `O→0`, `I→1`, `L→1`; en çok 8 karakter. */
export function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/[OIL]/g, (c) => CONFUSABLE[c] ?? c)
    .slice(0, CODE_LENGTH)
}

/** `ABCD-EFGH` görünümü; 4 karakterden sonra tire eklenir. */
export function formatCode(normalized: string): string {
  return normalized.length > 4 ? `${normalized.slice(0, 4)}-${normalized.slice(4)}` : normalized
}
