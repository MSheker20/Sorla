import type { Locale, LocalizedText, Text } from '@/api/types'

/** Sunucudaki `models.SupportedLocales` ile aynı sabit sıra; son geri dönüş bu sırayla yapılır. */
export const CONTENT_FALLBACK_ORDER: readonly Locale[] = ['tr', 'en']

function filled(v: string | undefined): v is string {
  return typeof v === 'string' && v.trim() !== ''
}

/**
 * Ham `LocalizedText`'i PC §3.1 okuma çözümlemesiyle çözer (backend `LocalizedText.Resolve` aynası):
 * istenen dil → varsayılan dil → sabit sırada (tr, en) ilk dolu dil. Dönen `locale` metnin
 * gerçekten alındığı dildir; hiç dolu değer yoksa `{text: '', locale: ''}`.
 */
export function resolveLocalized(text: LocalizedText | null | undefined, requested: Locale, defaultLocale: Locale): Text {
  if (!text) return { text: '', locale: '' }
  for (const l of [requested, defaultLocale, ...CONTENT_FALLBACK_ORDER]) {
    const v = text[l]
    if (filled(v)) return { text: v, locale: l }
  }
  return { text: '', locale: '' }
}

/**
 * Play'in içerik dili (PC §10.3): arayüz dili yarışmanın içerik dilleri arasındaysa o, değilse
 * oturum dili. Oturum yokken ilk içerik dili; o da yoksa arayüz dili. Sunucu aynı kuralı uygular
 * (izinsiz `?lang=` yok sayılır); bu fonksiyon istemcinin "çeviri yok" kararına esas olur.
 */
export function playContentLang(ui: Locale, available: readonly Locale[], sessionLocale: Locale | undefined): Locale {
  if (available.includes(ui)) return ui
  return sessionLocale ?? available[0] ?? ui
}

/** Sunucu metni istenen dilde bulamayıp başka dile düştüyse true ("çeviri yok" rozeti). */
export function isTranslationMissing(text: Text | undefined, requested: Locale): boolean {
  if (text === undefined || text.text === '' || text.locale === '') return false
  return text.locale !== requested
}

/** Host dil seçicisinin seçenekleri: oturumun `content_locales` listesi; yoksa çıkarılan liste. */
export function hostContentLocales(session: { content_locales?: readonly Locale[] }, inferred: readonly Locale[]): Locale[] {
  const list = session.content_locales
  return list !== undefined && list.length > 0 ? [...list] : [...inferred]
}
