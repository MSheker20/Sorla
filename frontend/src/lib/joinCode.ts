/** Katılım kodunu `ABCD-EFGH` biçiminde gösterir (PC §9.4); 8 karakter değilse yalnız büyütülür. Loglanmaz. */
export function formatJoinCode(raw: string): string {
  const c = raw.replace(/[^0-9A-Za-z]/g, '').toUpperCase()
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c
}
