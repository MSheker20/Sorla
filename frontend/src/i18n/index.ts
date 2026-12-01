import i18next, { type i18n as I18n } from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'

import enCommon from '@/locales/en/common.json'
import enDisplay from '@/locales/en/display.json'
import enErrors from '@/locales/en/errors.json'
import enHost from '@/locales/en/host.json'
import enPlay from '@/locales/en/play.json'
import type enStudio from '@/locales/en/studio.json'
import trCommon from '@/locales/tr/common.json'
import trDisplay from '@/locales/tr/display.json'
import trErrors from '@/locales/tr/errors.json'
import trHost from '@/locales/tr/host.json'
import trPlay from '@/locales/tr/play.json'

export const SUPPORTED_LANGUAGES = ['tr', 'en'] as const
export type Language = (typeof SUPPORTED_LANGUAGES)[number]
export const FALLBACK_LANGUAGE: Language = 'en'
/** Kullanıcının açık seçimi burada tutulur (PROJECT_CONTEXT §10.1). */
export const LANGUAGE_STORAGE_KEY = 'sorla.lang'
export const NAMESPACES = ['common', 'errors', 'display', 'host', 'play', 'studio'] as const

/** Ana pakete giren ad alanları; `studio` rota ile tembel yüklenir (`loadStudioNamespace`). */
export const resources = {
  tr: { common: trCommon, errors: trErrors, display: trDisplay, host: trHost, play: trPlay },
  en: { common: enCommon, errors: enErrors, display: enDisplay, host: enHost, play: enPlay },
} as const

export const EAGER_NAMESPACES = ['common', 'errors', 'display', 'host', 'play'] as const

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    resources: (typeof resources)['en'] & { studio: typeof enStudio }
  }
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
}

/** Etkin arayüz dili; desteklenmeyen bir değer kalırsa yedek dil döner. */
export function currentLanguage(instance: I18n): Language {
  const lng = instance.resolvedLanguage ?? instance.language
  return isLanguage(lng) ? lng : FALLBACK_LANGUAGE
}

function syncDocumentLanguage(instance: I18n): void {
  // CSS text-transform ve yazı tipi seçimi lang özniteliğine bağlıdır (DESIGN §3.2).
  document.documentElement.lang = currentLanguage(instance)
}

/**
 * Yeni ve başlatılmış bir i18next örneği üretir.
 * Sıra: localStorage `sorla.lang` → navigator.languages (tr/en ile başlayan ilk değer) → `en`.
 * Algılanan dil önbelleğe yazılmaz; yalnız kullanıcı seçimi `setLanguage` ile saklanır.
 */
export function createI18n(): I18n {
  const instance = i18next.createInstance()
  instance.use(LanguageDetector).use(initReactI18next)
  instance.on('languageChanged', () => {
    syncDocumentLanguage(instance)
  })
  void instance.init({
    resources,
    ns: EAGER_NAMESPACES,
    defaultNS: 'common',
    supportedLngs: SUPPORTED_LANGUAGES,
    nonExplicitSupportedLngs: true,
    load: 'languageOnly',
    fallbackLng: FALLBACK_LANGUAGE,
    initAsync: false,
    interpolation: { escapeValue: false },
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: LANGUAGE_STORAGE_KEY,
      caches: [],
      convertDetectedLanguage: (lng: string) => lng.split('-')[0]?.toLowerCase() ?? lng,
    },
  })
  return instance
}

/** Kullanıcının açık dil seçimi: saklanır ve uygulanır. */
export async function setLanguage(instance: I18n, lng: Language): Promise<void> {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lng)
  } catch {
    // Gizli pencere vb.: seçim yalnız bu oturumda geçerli kalır.
  }
  await instance.changeLanguage(lng)
}

/** Stüdyo ad alanını (iki dil) yükler; tekrar çağrılması zararsızdır. */
export async function loadStudioNamespace(instance: I18n = i18n): Promise<void> {
  if (instance.hasResourceBundle('en', 'studio')) return
  const { studioResources } = await import('./studio')
  for (const lng of SUPPORTED_LANGUAGES) {
    instance.addResourceBundle(lng, 'studio', studioResources[lng], true, true)
  }
}

const i18n = createI18n()

export default i18n
