import type { i18n as I18n } from 'i18next'

export { errorText } from '@/lib/errorText'

type LooseT = (key: string, opts?: Record<string, unknown>) => string

/** Çalışma anında çağrılan studio anahtarı (tipli kaynak dinamik anahtarı kabul etmez). */
export function studioText(i18n: I18n, key: string, opts?: Record<string, unknown>): string {
  const t = i18n.t as unknown as LooseT
  return t(key, { ns: 'studio', ...opts })
}

/** İçerik dillerinin adları: "Türkçe, İngilizce". */
export function localeNames(i18n: I18n, locales: readonly string[]): string {
  return locales.map((l) => studioText(i18n, `locale.${l}`, { defaultValue: l })).join(', ')
}
