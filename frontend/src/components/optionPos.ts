/** Şık konumundan renk/şekil dilimi (0–5; 6'dan sonra başa döner); `data-opt` tokenları bununla eşleşir (DESIGN §3.1.5). */
export const OPTION_KINDS = 6

export function optionPos(index: number): number {
  return index % OPTION_KINDS
}
