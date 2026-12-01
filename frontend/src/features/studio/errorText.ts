import type { i18n as I18n } from 'i18next'

type LooseT = (key: string, opts?: Record<string, unknown>) => string

/** Sunucu hata kodunu `errors.<kod>` anahtarıyla çevirir; bilinmeyen kod `errors.unknown`'a düşer. */
export function errorText(i18n: I18n, code: string): string {
  // Anahtar çalışma anında gelir; tipli kaynak dizisi dinamik anahtarı kabul etmez.
  const t = i18n.t as unknown as LooseT
  return i18n.exists(code, { ns: 'errors' }) ? t(code, { ns: 'errors' }) : t('unknown', { ns: 'errors' })
}

/** Çalışma anında çağrılan studio anahtarı (tipli kaynak dinamik anahtarı kabul etmez). */
export function studioText(i18n: I18n, key: string, opts?: Record<string, unknown>): string {
  const t = i18n.t as unknown as LooseT
  return t(key, { ns: 'studio', ...opts })
}
