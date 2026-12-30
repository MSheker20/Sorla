import i18next, { type i18n as I18n, type Resource, type ResourceKey } from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'

import enCommon from '@/locales/en/common.json'
import type enDisplay from '@/locales/en/display.json'
import enErrors from '@/locales/en/errors.json'
import type enHelp from '@/locales/en/help.json'
import type enHost from '@/locales/en/host.json'
import type enFeedback from '@/locales/en/feedback.json'
import enPlay from '@/locales/en/play.json'
import type enStudio from '@/locales/en/studio.json'
import trCommon from '@/locales/tr/common.json'
import trErrors from '@/locales/tr/errors.json'
import trPlay from '@/locales/tr/play.json'

export const SUPPORTED_LANGUAGES = ['tr', 'en'] as const
export type Language = (typeof SUPPORTED_LANGUAGES)[number]
export const FALLBACK_LANGUAGE: Language = 'en'
/** Kullanıcının açık seçimi burada tutulur (PROJECT_CONTEXT §10.1). */
export const LANGUAGE_STORAGE_KEY = 'sorla.lang'
export const NAMESPACES = ['common', 'errors', 'display', 'host', 'play', 'studio', 'help', 'feedback'] as const

/** Ana pakete giren ad alanları (telefon yalnız bunları indirir); diğerleri rota ile `loadNamespaces`. */
export const resources = {
  tr: { common: trCommon, errors: trErrors, play: trPlay },
  en: { common: enCommon, errors: enErrors, play: enPlay },
} as const

export const EAGER_NAMESPACES = ['common', 'errors', 'play'] as const

const LAZY: Record<'studio' | 'host' | 'display' | 'help' | 'feedback', () => Promise<Bundles>> = {
  studio: async () => (await import('./studio')).studioResources,
  host: async () => (await import('./host')).hostResources,
  display: async () => (await import('./display')).displayResources,
  help: async () => (await import('./help')).helpResources,
  feedback: async () => (await import('./feedback')).feedbackResources,
}
export type LazyNamespace = keyof typeof LAZY
type Bundles = Record<Language, ResourceKey>
/** Yüklenmiş tembel ad alanları; sonradan açılan örnekler (`createI18n`) de bunları alır. */
const loaded: Partial<Record<LazyNamespace, Bundles>> = {}

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    resources: (typeof resources)['en'] & { studio: typeof enStudio; host: typeof enHost; display: typeof enDisplay; help: typeof enHelp; feedback: typeof enFeedback }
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
  const initial: Resource = { tr: { ...resources.tr }, en: { ...resources.en } }
  for (const [ns, bundles] of Object.entries(loaded)) {
    for (const lng of SUPPORTED_LANGUAGES) (initial[lng] ??= {})[ns] = bundles[lng]
  }
  void instance.init({
    resources: initial,
    ns: [...EAGER_NAMESPACES, ...Object.keys(loaded)],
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

/** Tembel ad alanlarını (iki dil) yükler; tekrar çağrılması zararsızdır. */
export async function loadNamespaces(names: readonly LazyNamespace[], instance: I18n = i18n): Promise<void> {
  await Promise.all(
    names.map(async (ns) => {
      loaded[ns] ??= await LAZY[ns]()
      const bundles = loaded[ns]
      for (const lng of SUPPORTED_LANGUAGES) {
        if (!instance.hasResourceBundle(lng, ns)) instance.addResourceBundle(lng, ns, bundles[lng], true, true)
      }
    }),
  )
}

/** Stüdyo rotasının ad alanları: kendi metinleri, önizlemedeki display, kartlardaki host ve geri bildirim metinleri. */
export function loadStudioNamespace(instance: I18n = i18n): Promise<void> {
  return loadNamespaces(['studio', 'host', 'display', 'feedback'], instance)
}

const i18n = createI18n()

export default i18n
