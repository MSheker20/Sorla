import type { i18n as I18n } from 'i18next'

/** `errors.<kod>` çevirisi; yoksa `errors.unknown`. */
export function translateError(i18n: I18n, code: string): string {
  const key = `errors:${code}`
  return i18n.exists(key) ? i18n.t(key, { defaultValue: '' }) : i18n.t('errors:unknown')
}
